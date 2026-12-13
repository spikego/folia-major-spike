// src/services/onlineMusic/suno/sunoProvider.ts
//
// Suno（网页版）provider：登录后读这个账号自己生成的歌，播放它的 CDN 直链。
// 没有公开 API，协议见 sunoTransport.ts；这里只做归一化、作品列表和登录/账号流程。
//
// 能力刻意收窄：Suno 不是传统音乐库，没有专辑/歌手/搜索/歌词/收藏。它在资料库里
// 以「我的 Suno 作品」这一张歌单出现，播放走 audio_url（CDN 不回 CORS，原生代理转发）。

import type { SongResult, UnifiedSong } from '../../../types';
import { OnlineProviderError } from '../../../types/onlineMusic';
import type {
    AudioQualityPreference,
    LoginFailureDetail,
    LoginState,
    LoginStep,
    MediaId,
    OnlineMusicProvider,
    ProviderAudioSource,
    ProviderCollection,
    ProviderUser,
} from '../../../types/onlineMusic';
import { proxyNativeRemoteAudioUrl } from '../../nativeRemoteAudio';
import {
    fetchSunoClip,
    fetchSunoFeedPage,
    getSunoNativeStatus,
    getSunoToken,
    isSunoNativeAvailable,
    openSunoSignIn,
    cancelSunoSignIn,
    record,
    signOutSuno,
    sunoUserIdOfToken,
    text,
} from './sunoTransport';

const WORKS_ID = 'works';
const PAGE_SIZE = 20;

const providerRef = { providerId: 'suno' as const, kind: 'playlist', id: WORKS_ID };

const coverOfClip = (clip: Record<string, any>): string => text(
    clip.image_large_url
    ?? clip.image_url
    ?? clip.imageLargeUrl
    ?? clip.cover_url,
);

const durationMsOf = (clip: Record<string, any>): number => {
    const metadata = record(clip.metadata);
    const seconds = Number(metadata.duration ?? clip.duration ?? 0);
    return Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : 0;
};

const authorOf = (clip: Record<string, any>): { id: string; name: string } => {
    const metadata = record(clip.metadata);
    const name = text(
        clip.user_display_name
        ?? clip.display_name
        ?? clip.author
        ?? metadata.author
        ?? clip.handle,
    ) || 'Suno';
    const id = text(clip.user_id ?? clip.handle ?? clip.author_id ?? 'suno');
    return { id, name };
};

const audioUrlOf = (clip: Record<string, any>): string => text(
    clip.audio_url
    ?? clip.audioUrl
    ?? record(clip.metadata).audio_url,
);

/** Suno 的一首 clip → 统一歌曲。 */
export const normalizeSunoSong = (raw: unknown): UnifiedSong => {
    const item = record(raw);
    if (item.sourceRef?.kind === 'online' && item.sourceRef.providerId === 'suno') return item as UnifiedSong;
    const id = text(item.id ?? item.clip_id ?? item.mediaId);
    if (!id) throw new OnlineProviderError('invalid-response', 'Suno 作品缺少 id', 'suno');
    const metadata = record(item.metadata);
    const author = authorOf(item);
    const coverUrl = coverOfClip(item);
    return {
        id,
        name: text(item.title) || '未命名作品',
        artists: [{ id: author.id, name: author.name }],
        album: {
            id: WORKS_ID,
            name: 'Suno 作品',
            coverUrl,
            catalogRef: providerRef,
        },
        durationMs: durationMsOf(item),
        sourceRef: {
            kind: 'online',
            providerId: 'suno',
            mediaId: id,
            providerData: {
                audioUrl: audioUrlOf(item),
                coverUrl,
                status: text(item.status),
                createdAt: text(item.created_at ?? item.createdAt),
                model: text(item.model_name ?? item.modelName),
                tags: text(metadata.tags ?? metadata.style),
                author: author.name,
            },
        },
    };
};

const isPlayableClip = (clip: Record<string, any>): boolean => {
    const status = text(clip.status).toLowerCase();
    if (status && status !== 'complete' && status !== 'streaming') return false;
    return Boolean(audioUrlOf(clip));
};

const worksPage = async (limit: number, offset: number) => {
    const safeLimit = Math.max(1, Math.min(limit, 100));
    const safeOffset = Math.max(0, offset);
    const firstPage = Math.floor(safeOffset / PAGE_SIZE);
    const skip = safeOffset % PAGE_SIZE;
    const collected: Record<string, any>[] = [];
    const seen = new Set<string>();
    let page = firstPage;
    let hasMore = true;
    let rounds = 0;

    while (collected.length < skip + safeLimit && hasMore && rounds < 5) {
        const result = await fetchSunoFeedPage(page);
        const clips = result.clips.filter(isPlayableClip);
        for (const clip of clips) {
            const id = text(clip.id);
            if (!id || seen.has(id)) continue;
            seen.add(id);
            collected.push(clip);
        }
        hasMore = result.more && result.clips.length > 0;
        page += 1;
        rounds += 1;
        if (result.clips.length === 0) break;
    }

    const items = collected.slice(skip, skip + safeLimit).map(normalizeSunoSong);
    return {
        items,
        hasMore: hasMore || collected.length > skip + safeLimit,
        nextOffset: safeOffset + items.length,
    };
};

const worksCollection = (): ProviderCollection => ({
    providerId: 'suno',
    id: WORKS_ID,
    type: 'playlist',
    name: '我的 Suno 作品',
    description: '登录的 Suno 账号生成并完成的歌曲',
    isOwned: true,
    providerData: { sunoWorks: true },
});

const songIdOf = (song: SongResult): string => {
    const source = song.sourceRef;
    if (source?.kind !== 'online' || source.providerId !== 'suno') {
        throw new OnlineProviderError('unsupported', '这不是 Suno 的歌曲', 'suno');
    }
    return text(source.mediaId);
};

const audioUrlOfSong = (song: SongResult): string => {
    const source = song.sourceRef;
    if (source?.kind !== 'online' || source.providerId !== 'suno') return '';
    return text(source.providerData?.audioUrl);
};

export const sunoProvider: OnlineMusicProvider = {
    id: 'suno',
    displayName: 'Suno',
    shortName: 'Suno',
    shortNameKey: 'onlineProviderName.suno',
    mark: { letter: 'S', color: '#0B0B0B' },
    getAvailability: () => (
        isSunoNativeAvailable()
            ? { configured: true }
            : { configured: false, reason: 'runtime-unavailable' }
    ),
    capabilities: {
        search: false,
        playback: true,
        lyrics: false,
        wordByWordLyrics: false,
        auth: true,
        userLibrary: true,
        playlists: true,
        albums: false,
        artists: false,
        recommendations: false,
        mutations: false,
        likes: false,
    },
    normalizeSong: normalizeSunoSong,
    normalizeUser: (raw): ProviderUser => {
        const item = record(raw);
        return {
            id: text(item.id ?? item.userId ?? 'suno-account'),
            nickname: text(item.nickname ?? item.name ?? item.displayName) || 'Suno',
            avatarUrl: text(item.avatarUrl ?? item.avatar_url) || undefined,
        };
    },
    getSongPageUrl: (song) => (song.sourceRef?.kind === 'online' ? `https://suno.com/song/${songIdOf(song)}` : null),
    playback: {
        audioQualityLevels: ['standard'],
        async getSongDetail(id) {
            const clip = await fetchSunoClip(String(id));
            if (!text(clip.id)) return null;
            return normalizeSunoSong(clip);
        },
        async getAudioSource(song: SongResult, quality: AudioQualityPreference): Promise<ProviderAudioSource | null> {
            let url = audioUrlOfSong(song);
            if (!url) {
                const detail = await fetchSunoClip(songIdOf(song));
                url = audioUrlOf(detail);
            }
            if (!url) {
                throw new OnlineProviderError('not-playable', 'Suno 没有给这首歌音频', 'suno');
            }
            const proxied = await proxyNativeRemoteAudioUrl(url);
            return { url: proxied, fetchedAt: Date.now(), quality };
        },
    },
    library: {
        // Suno 的「资料库」只有一张自己的作品清单；没有分页服务端，一页给完。
        async getUserPlaylists(_userId: MediaId, _limit: number, offset: number) {
            return {
                items: offset > 0 ? [] : [worksCollection()],
                total: 1,
                hasMore: false,
                nextOffset: 1,
            };
        },
        async getLikedSongIds() {
            return { ids: [], whole: true };
        },
    },
    catalog: {
        async getPlaylistTracks(_id, limit, offset) {
            return worksPage(limit, offset);
        },
        async getPlaylistDetail(id) {
            return String(id) === WORKS_ID ? worksCollection() : null;
        },
    },
    auth: {
        getLoginTexts: () => ({ title: 'home.loginTitleSuno', note: 'home.loginNoteSuno' }),
        async getLoginStatus() {
            const status = await getSunoNativeStatus();
            if (!status.ready) return null;
            try {
                // force：cookie 可能已经换成了另一个账号，别用缓存里的旧 JWT 报旧账号。
                const jwt = await getSunoToken(true);
                return {
                    id: sunoUserIdOfToken(jwt) || 'suno-account',
                    nickname: 'Suno',
                };
            } catch {
                // 会话 cookie 还在，但此刻换不到票（断网等）。先把账号显示出来，
                // 资料库读取会按具体错误提示；不要把用户误判成已退出。
                return { id: 'suno-account', nickname: 'Suno' };
            }
        },
        async logout() {
            await signOutSuno();
        },
        async startLogin(): Promise<string> {
            if (!isSunoNativeAvailable()) {
                throw new OnlineProviderError('unavailable', 'Suno 登录只在安卓客户端里可用', 'suno');
            }
            return `suno-${Date.now()}`;
        },
        // 登录页由 provider 自己在应用内打开；这里只发起，不等它关闭（轮询会接着查）。
        async openLoginPage() {
            await openSunoSignIn();
        },
        async checkLogin(): Promise<LoginState> {
            const status = await getSunoNativeStatus();
            if (status.error) return { state: 'error', message: status.error };
            if (!status.ready) return { state: 'waiting' };
            try {
                // force：WebView 里可能换了账号，轮询确认时必须用当前 cookie 新换的票，
                // 否则缓存里另一个账号的旧 JWT 会让这次登录被误判成旧账号已完成。
                await getSunoToken(true);
                return { state: 'confirmed' };
            } catch (error) {
                if (error instanceof OnlineProviderError) {
                    // auth-required：cookie 在但换了新票也拿不到会话，是真的登录失效。
                    if (error.code === 'auth-required') return { state: 'error', message: error.message };
                    // network / invalid-response：换票这一刻没成功，会话在平台上仍然有效。
                    // 标成 transient，让登录会话按次数容错重试，而不是静默等到 TTL 超时。
                    if (error.code === 'network' || error.code === 'invalid-response') {
                        return { state: 'error', message: error.message, transient: true };
                    }
                }
                return { state: 'waiting' };
            }
        },
        async cancelLogin() {
            await cancelSunoSignIn();
        },
        getLoginTtlMs: () => 10 * 60 * 1000,
        describeLoginFailure: (step: LoginStep, error): LoginFailureDetail | null => {
            if (!error) return null;
            const message = error instanceof Error ? error.message : String(error);
            return { case: step === 'open' ? 'browser-not-opened' : 'unknown', message };
        },
    },
};
