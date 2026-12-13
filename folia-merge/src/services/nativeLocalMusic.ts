import type { LocalSong } from '../types';
import { getLocalSongs, saveLocalSongs } from './db';
import { stageLocalCoverAsset } from './localCoverAssetService';
import { buildImportedMetadataSnapshot } from '../utils/localSongMetadata';
import { parseEmbeddedMetadataAsync } from '../utils/localMetadataWorkerClient';
import {
    getLocalAudioServerPort,
    scanNativeDeviceAudio,
    pickNativeAudioFiles,
    pickNativeAudioFolder,
    deleteNativeImportedAudio,
    requestNativeAllFilesAccess,
    copyNativeAudioToPrivate,
    type NativeAudioTrack,
} from '../platform/foliaNative';

// src/services/nativeLocalMusic.ts
// 安卓本地音乐。
//
// 网页那套「导入文件夹」用 File System Access API（showDirectoryPicker），安卓 WebView
// 不给 —— 本地曲库在 App 里会被判成不可用。这里改走原生壳：
//
// · 扫描设备音乐库（MediaStore）：系统已收录的音频整批读进来，ref 是 `m_<id>`。
// · 挑文件 / 挑文件夹（系统选择器）：原生把音频复制进 App 私有目录，ref 是 `f_<文件名>`。
//
// 两种 ref 都不能直接给 WebView 播：由壳里的回环服务（LocalAudioServer）以 http 喂回来，
// 而端口**每次启动都可能变** —— 所以歌里只存 ref，播放时现问端口拼地址，URL 绝不落库。

export const ANDROID_MEDIA_FOLDER_NAME = 'Android 本地音乐';
export const ANDROID_IMPORTED_FOLDER_NAME = 'Android 文件导入';

const titleFromFileName = (fileName: string): string => (
    String(fileName || 'Unknown Song').replace(/\.[^.]+$/, '')
);

let resolvedAudioServerPort = 0;

/** 取（并缓存）本机音频服务的端口；拿不到回 0，调用方据此判定原生不可用。 */
export const resolveNativeAudioServerPort = async (): Promise<number> => {
    if (resolvedAudioServerPort > 0) return resolvedAudioServerPort;
    const port = await getLocalAudioServerPort();
    if (port > 0) resolvedAudioServerPort = port;
    return port;
};

/** ref → 回环播放地址；端口拿不到（老包 / 服务没起）回 null。 */
export const nativeAudioUrlForRef = async (ref: string): Promise<string | null> => {
    if (!ref) return null;
    const port = await resolveNativeAudioServerPort();
    if (port <= 0) return null;
    return `http://127.0.0.1:${port}/media/${encodeURIComponent(ref)}`;
};

/**
 * 把 ref 指向的音频复制一份进 App 私有目录，回新 ref（失败回 null）。
 * MediaStore 那路是现读用户原文件：文件被搬走 / ROM 不给读时就播不出来，
 * 复制一份之后播放只认 App 自己的副本，与权限彻底脱钩。只在真播不出来时调一次。
 */
export const copyAndroidLocalAudio = async (ref: string): Promise<string | null> => (
    copyNativeAudioToPrivate(ref)
);

/**
 * 「同一份音频」的判别键：文件名 + 字节数。大小读不出来时回 null——
 * 那时候不敢按内容判，两个同名的不同文件不该被并成一首。
 */
const pickedContentKey = (fileName: string | undefined, fileSize: number | undefined): string | null => {
    const size = Number(fileSize) || 0;
    if (size <= 0) return null;
    return `${(fileName || '').toLowerCase()}|${size}`;
};

/**
 * 挑中的音频去重：ref 完全相同、或文件名与字节数都相同的只留一份。
 * 部分系统会把同一个文件给两遍（ClipData 与 getData 各一份），不去重就是两首一样的歌。
 */
export const dedupePickedTracks = (tracks: NativeAudioTrack[]): NativeAudioTrack[] => {
    const seenRefs = new Set<string>();
    const seenContent = new Set<string>();
    return tracks.filter(track => {
        if (track.id) {
            if (seenRefs.has(track.id)) return false;
            seenRefs.add(track.id);
        }
        const contentKey = pickedContentKey(track.fileName, track.fileSize);
        if (contentKey) {
            if (seenContent.has(contentKey)) return false;
            seenContent.add(contentKey);
        }
        return true;
    });
};

/** 一批原生已经拷好（或引用）的音频 → 本机曲库记录，并落库。挑文件与扫描共用。 */
const buildAndStoreTracks = async (
    tracks: NativeAudioTrack[],
    folderName: string,
    idPrefix: string,
    filePathPrefix: string,
): Promise<LocalSong[]> => {
    const now = Date.now();
    const songs: LocalSong[] = [];

    for (const track of tracks) {
        const fileName = track.fileName || `track-${track.id}`;
        const fallbackTitle = titleFromFileName(fileName);
        let metadata: Awaited<ReturnType<typeof parseEmbeddedMetadataAsync>> = null;
        try {
            // 挑文件那路的副本在私有目录里，字节过回环地址取（服务端带 ACAO，跨源可读）。
            // MediaStore 扫描的那路不 fetch（几 MB × 整库太重），直接用文件名和系统给的标签。
            const url = await nativeAudioUrlForRef(track.id);
            if (url && track.id.startsWith('f_')) {
                const blob = await (await fetch(url)).blob();
                metadata = await parseEmbeddedMetadataAsync(new File([blob], fileName, {
                    type: track.mimeType || 'audio/*',
                }), true);
            }
        } catch (error) {
            console.warn('[NativeLocalMusic] Failed to parse embedded metadata', fileName, error);
        }

        // 内嵌封面在这一刻就落盘：不写的话这首歌要等到播到它才有封面。
        if (metadata?.cover && metadata.coverAssetId) {
            stageLocalCoverAsset(metadata.coverAssetId, metadata.cover);
        }

        const title = (metadata as { title?: string } | null)?.title || fallbackTitle;
        songs.push({
            id: `${idPrefix}-${track.id}`,
            fileName,
            filePath: `${filePathPrefix}/${track.id}`,
            nativeAudioRef: track.id,
            duration: Number(metadata?.duration) || Number(track.duration) || 0,
            fileSize: Number(track.fileSize) || 0,
            fileLastModified: now,
            mimeType: track.mimeType || 'audio/*',
            addedAt: now,
            title,
            titleOrigin: 'import',
            importedMetadata: buildImportedMetadataSnapshot({
                fileName,
                embeddedTitle: metadata?.title,
                fallbackTitle,
                embeddedArtist: metadata?.artist,
                embeddedArtists: metadata?.artists,
                fallbackArtist: track.artist || '',
                embeddedAlbum: metadata?.album,
                fallbackAlbum: track.album || '',
            }),
            folderName,
            localCoverAssetId: metadata?.coverAssetId,
            localCoverSource: metadata?.cover ? 'embedded' : undefined,
            hasManualLyricSelection: false,
            noAutoMatch: false,
        });
    }

    // 库里已有的同一份音频不再加一条（ref 相同或文件名+大小相同都算）。
    const existingSongs = songs.length > 0 ? await getLocalSongs() : [];
    const existingRefs = new Set(existingSongs.map(song => song.nativeAudioRef).filter(Boolean));
    const existingContent = new Set(
        existingSongs
            .map(song => pickedContentKey(song.fileName, song.fileSize))
            .filter((key): key is string => key !== null),
    );
    const freshSongs = songs.filter(song => {
        if (song.nativeAudioRef && existingRefs.has(song.nativeAudioRef)) return false;
        const contentKey = pickedContentKey(song.fileName, song.fileSize);
        return !(contentKey && existingContent.has(contentKey));
    });

    if (freshSongs.length > 0) {
        await saveLocalSongs(freshSongs);
    }
    return freshSongs;
};

/**
 * 扫描设备音乐库（MediaStore）导入。
 *
 * 依赖 READ_MEDIA_AUDIO（壳自己申请）；媒体库一首都没有且没开「所有文件访问」时，
 * 原生会置 needsAllFilesAccess —— 用户拒绝就按空结果收场，不反复打扰。
 */
export const scanAndroidDeviceMusic = async (): Promise<LocalSong[]> => {
    let response = await scanNativeDeviceAudio();
    if (response.needsAllFilesAccess) {
        // ROM 收录不全 / 查询被拒：带用户去开「所有文件访问」，回来重扫一遍。
        // 用户拒绝就按空结果收场，不反复打扰。
        await requestNativeAllFilesAccess();
        response = await scanNativeDeviceAudio();
        if (response.needsAllFilesAccess) return [];
    }
    const tracks = dedupePickedTracks(response.tracks);
    if (tracks.length === 0) return [];
    // MediaStore 这路连文件字节都没读（没有内嵌封面可抽），扫完先见文件名。
    return await buildAndStoreTracks(tracks, ANDROID_MEDIA_FOLDER_NAME, 'android-media', 'Android/MediaStore');
};

/**
 * 用系统文件管理器挑整个文件夹（一次选一张专辑 / 一个目录），副本由原生拷进私有目录。
 * 取消回空数组，不动曲库。
 */
export const pickAndroidLocalFolder = async (): Promise<LocalSong[]> => {
    const tracks = dedupePickedTracks(await pickNativeAudioFolder());
    if (tracks.length === 0) return [];
    return await buildAndStoreTracks(tracks, ANDROID_IMPORTED_FOLDER_NAME, 'android-imported', 'Android/Imported');
};

/** 逐个挑文件的入口。取消回空数组，不动曲库。 */
export const pickAndroidAudioFiles = async (): Promise<LocalSong[]> => {
    const tracks = dedupePickedTracks(await pickNativeAudioFiles());
    if (tracks.length === 0) return [];
    return await buildAndStoreTracks(tracks, ANDROID_IMPORTED_FOLDER_NAME, 'android-imported', 'Android/Imported');
};

/**
 * 删除安卓导入时复制进 App 私有目录的音频副本（ref 以 `f_` 开头）。
 * 扫设备音乐库得到的是对用户原文件的引用，永远不走这个入口。
 */
export const deleteAndroidImportedAudio = async (ref: string | undefined): Promise<void> => {
    if (!ref || !ref.startsWith('f_')) return;
    await deleteNativeImportedAudio(ref);
};
