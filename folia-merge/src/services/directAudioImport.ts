import type { LocalSong } from '../types';
import { getLocalSongs, saveLocalSongs } from './db';
import { buildImportedMetadataSnapshot } from '../utils/localSongMetadata';
import { proxyNativeRemoteAudioUrl } from './nativeRemoteAudio';
import { isNativeHttpAvailable, nativeHttpRequest } from '../platform/foliaNative';

const AUDIO_EXT_RE = /\.(mp3|m4a|aac|flac|wav|ogg|opus)(?:$|[?#])/i;
const AUDIO_EXT_ANY_RE = /\.(mp3|m4a|aac|flac|wav|ogg|opus)/i;
const SUNO_SONG_RE = /suno\.(?:com|ai)\/(?:song|s)\/([A-Za-z0-9_-]{6,})/i;

export interface DirectAudioImportResult {
    song: LocalSong;
    /** 命中的远端音频地址（Suno 分享页会被解析成真实 CDN 地址）。 */
    audioUrl: string;
    duplicate: boolean;
}

function hashString(input: string): string {
    let hash = 2166136261;
    for (let i = 0; i < input.length; i++) {
        hash ^= input.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(36);
}

function extractUrlFromText(input: string): string | null {
    const trimmed = input.trim();
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    // 分享文案通常是「... 复制此链接，打开App https://...」。
    const match = trimmed.match(/https?:\/\/[^\s<>"']+/i);
    return match ? match[0] : null;
}

function decodeHtmlEntities(value: string): string {
    return value
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&nbsp;/g, ' ')
        .replace(/\\u002f/gi, '/')
        .replace(/\\u0026/gi, '&')
        .replace(/\\\//g, '/');
}

function extractMeta(html: string, property: string): string | undefined {
    if (!html) return undefined;
    const escaped = property.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const attrFirst = new RegExp(
        `<meta[^>]+(?:property|name)=["']${escaped}["'][^>]*content=["']([^"']+)["']`,
        'i',
    );
    const contentFirst = new RegExp(
        `<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']${escaped}["']`,
        'i',
    );
    const match = html.match(attrFirst) || html.match(contentFirst);
    return match ? decodeHtmlEntities(match[1]).trim() : undefined;
}

function extractPageTitle(html: string): string | undefined {
    const og = extractMeta(html, 'og:title');
    if (og) return og;
    const match = html.match(/<title[^>]*>([^<]+)<\/title>/i);
    return match ? decodeHtmlEntities(match[1]).trim() : undefined;
}

async function fetchText(url: string): Promise<string> {
    if (isNativeHttpAvailable()) {
        const response = await nativeHttpRequest({
            url,
            method: 'GET',
            headers: {
                accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
                'user-agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Mobile Safari/537.36',
            },
            timeoutMs: 12000,
        });
        if (response.status >= 400) throw new Error(`HTTP ${response.status}`);
        return response.text;
    }
    const response = await fetch(url, { headers: { accept: 'text/html,application/json,*/*' } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.text();
}

function guessExtension(url: string): string {
    const match = url.match(AUDIO_EXT_ANY_RE);
    return match ? match[1].toLowerCase() : 'mp3';
}

function guessMimeType(ext: string): string {
    switch (ext) {
        case 'm4a':
        case 'aac':
            return 'audio/aac';
        case 'flac':
            return 'audio/flac';
        case 'wav':
            return 'audio/wav';
        case 'ogg':
        case 'opus':
            return 'audio/ogg';
        default:
            return 'audio/mpeg';
    }
}

function fallbackTitleFromUrl(url: string): string {
    try {
        const parsed = new URL(url);
        const last = decodeURIComponent(parsed.pathname.split('/').filter(Boolean).pop() || '');
        const cleaned = last.replace(AUDIO_EXT_ANY_RE, '').replace(/[_-]+/g, ' ').trim();
        return cleaned || parsed.hostname;
    } catch {
        return '直链音频';
    }
}

/** 用 <audio> 只读元数据，拿真实时长；失败返回 0，不影响导入。 */
async function probeDurationMs(url: string): Promise<number> {
    let playableUrl = url;
    try {
        playableUrl = await proxyNativeRemoteAudioUrl(url, { allowAnyHost: true });
    } catch {
        // 浏览器环境直接用原地址即可。
    }
    return await new Promise<number>(resolve => {
        const audio = new Audio();
        let settled = false;
        const finish = (duration: number) => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timer);
            audio.removeAttribute('src');
            try { audio.load(); } catch { /* ignore */ }
            resolve(duration);
        };
        const timer = window.setTimeout(() => finish(0), 12000);
        audio.preload = 'metadata';
        audio.addEventListener('loadedmetadata', () => {
            const seconds = Number.isFinite(audio.duration) ? audio.duration : 0;
            finish(seconds > 0 ? Math.round(seconds * 1000) : 0);
        });
        audio.addEventListener('error', () => finish(0));
        audio.src = playableUrl;
    });
}

interface ResolvedDirectAudio {
    audioUrl: string;
    title: string;
    artist: string;
    album: string;
}

function resolveSunoId(url: string): string | null {
    const match = url.match(SUNO_SONG_RE);
    return match ? match[1] : null;
}

/**
 * 把用户粘贴的内容解析成可播放的远端音频。
 *
 * - Suno：`suno.com/song/<id>` / `suno.com/s/<id>` 直接映射到 `cdn1.suno.ai/<id>.mp3`，
 *   无需登录；分享页的 og:title 会作为歌名。
 * - 其它：必须是 http(s) 音频直链（或带音频扩展名的地址）。
 *
 * 汽水的分享链接不从这里进：它走登录后的在线音乐 provider（扫码登录、搜索、播放都走
 * 车机协议），见 `services/onlineMusic/qishui/`。
 */
export async function resolveDirectAudioInput(input: string): Promise<ResolvedDirectAudio> {
    const url = extractUrlFromText(input);
    if (!url) throw new Error('empty');

    const sunoId = resolveSunoId(url);
    if (sunoId) {
        // Suno 的音频在公开 CDN 上；分享页只用来补标题，抓不到也不影响导入。
        let title = `Suno ${sunoId.slice(0, 8)}`;
        let pageHtml = '';
        try {
            pageHtml = await fetchText(url);
            title = extractPageTitle(pageHtml) || title;
        } catch {
            // 分享页被墙/限流时直接退回 ID 标题。
        }
        return {
            audioUrl: `https://cdn1.suno.ai/${sunoId}.mp3`,
            title,
            artist: 'Suno AI',
            album: 'Suno AI',
        };
    }

    // 任意链接都放行：能抓到分享页标题就用标题，抓不到就用 URL 兜底；
    // 音频地址本身仍交给播放层（原生回环代理）去取，带 query 的解析链接也没问题。
    let title = fallbackTitleFromUrl(url);
    if (!AUDIO_EXT_RE.test(url)) {
        try {
            const pageHtml = await fetchText(url);
            title = extractPageTitle(pageHtml) || title;
        } catch {
            // 分享页抓不到（需要登录 / 限流 / 非 HTML）时保留 URL 兜底标题。
        }
    }

    return {
        audioUrl: url,
        title,
        artist: '直链导入',
        album: '直链导入',
    };
}

function buildDirectSong(resolved: ResolvedDirectAudio, duration: number): LocalSong {
    const extension = guessExtension(resolved.audioUrl);
    const id = `direct-${hashString(resolved.audioUrl)}`;
    const fileName = `${resolved.title || '直链音频'}.${extension}`;
    return {
        id,
        fileName,
        filePath: `direct/${id}`,
        duration,
        fileSize: 0,
        mimeType: guessMimeType(extension),
        addedAt: Date.now(),
        title: resolved.title,
        titleOrigin: 'import',
        importedMetadata: buildImportedMetadataSnapshot({
            fileName,
            fallbackTitle: resolved.title,
            fallbackArtist: resolved.artist,
            fallbackAlbum: resolved.album,
        }),
        folderName: resolved.album,
        // 直链没有可上传的音频指纹，自动匹配只会把同名歌曲的歌词错配过来。
        noAutoMatch: true,
        remoteAudioUrl: resolved.audioUrl,
    };
}

export async function importDirectAudio(input: string): Promise<DirectAudioImportResult> {
    const resolved = await resolveDirectAudioInput(input);
    const existing = (await getLocalSongs()).find(
        song => song.remoteAudioUrl === resolved.audioUrl,
    );
    if (existing) {
        return { song: existing, audioUrl: resolved.audioUrl, duplicate: true };
    }
    const duration = await probeDurationMs(resolved.audioUrl);
    const song = buildDirectSong(resolved, duration);
    await saveLocalSongs([song]);
    // 与 localMusicService 共用同一个刷新事件，App 的本地库/队列会自动重读。
    window.dispatchEvent(new CustomEvent('folia-local-music-updated'));
    return { song, audioUrl: resolved.audioUrl, duplicate: false };
}
