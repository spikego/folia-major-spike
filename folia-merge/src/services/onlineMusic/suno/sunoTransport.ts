// src/services/onlineMusic/suno/sunoTransport.ts
//
// Suno 没有公开 API：网页版用 Clerk 登录后，拿 Clerk 签发的 JWT 调 studio-api。
// 登录在安卓壳的应用内 WebView 里完成（见 FoliaNativeHost 的 sunoSignIn），
// cookie 落在 WebView 的 CookieManager 里；这里用原生 httpRequest 去换 JWT、读自己的作品。
//
// 为什么不在页面里直接 fetch：应用页面的来源是 https://localhost，Suno 的接口不给我们 CORS，
// 浏览器会在同源检查那一步就拦掉。原生桥（createNativeFetch）绕开的就是这一步。
//
// 关键端点（2026-11 的网页版）：
//   GET  https://auth.suno.com/v1/client?_clerk_js_version=...   → sessions[].last_active_token.jwt
//   GET  https://studio-api.prod.suno.com/api/feed/v2?page=0     → { clips: [...], ... }
//   GET  https://studio-api.prod.suno.com/api/clip/{id}          → { clip / 自身 }
// 若 feed/v2 已经下线，会再试 POST /api/feed/v3。接口随网页版变化，失败时按平台错误上报。

import { createNativeFetch, isNativeHttpFetchAvailable } from '../../nativeHttpFetch';
import { OnlineProviderError } from '../../../types/onlineMusic';

type Record_ = Record<string, any>;

export const record = (value: unknown): Record_ => (
    value && typeof value === 'object' && !Array.isArray(value) ? value as Record_ : {}
);

export const text = (value: unknown): string => (value == null ? '' : String(value));

const STUDIO_BASE = 'https://studio-api.prod.suno.com';
const AUTH_BASE = 'https://auth.suno.com';
const CLERK_JS_VERSION = '5.20.0';

const WEB_HEADERS: Record<string, string> = {
    'Origin': 'https://suno.com',
    'Referer': 'https://suno.com/',
    'Accept': 'application/json, text/plain, */*',
    'User-Agent': 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 '
        + '(KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
};

type SunoNativePlugin = {
    sunoSignIn?: () => Promise<unknown>;
    sunoStatus?: () => Promise<{ ready?: boolean; pending?: boolean; error?: string }>;
    sunoLogout?: () => Promise<unknown>;
    sunoCancel?: () => Promise<unknown>;
};

const getNativePlugin = (): SunoNativePlugin | null => {
    if (typeof window === 'undefined') return null;
    const capacitor = (window as unknown as {
        Capacitor?: {
            isPluginAvailable?: (name: string) => boolean;
            isNativePlatform?: () => boolean;
            getPlatform?: () => string;
            Plugins?: { FoliaNative?: SunoNativePlugin };
        };
    }).Capacitor;
    if (!capacitor) return null;
    if (capacitor.isNativePlatform?.() !== true && capacitor.getPlatform?.() !== 'android') return null;
    if (typeof capacitor.isPluginAvailable === 'function' && !capacitor.isPluginAvailable('FoliaNative')) return null;
    return capacitor.Plugins?.FoliaNative ?? null;
};

/**
 * Suno 只在安卓壳里有实现：桌面端没有登录 WebView，也拿不到 cookie。
 * 除了 HTTP 桥，还要确认 FoliaNative 真的提供了 sunoSignIn / sunoStatus——
 * 否则 startLogin 会误判可用，直到 openLoginPage 才失败。
 */
export const isSunoNativeAvailable = (): boolean => {
    if (!isNativeHttpFetchAvailable()) return false;
    const plugin = getNativePlugin();
    return Boolean(plugin?.sunoSignIn && plugin?.sunoStatus);
};

const nativeFetch = (): typeof fetch => createNativeFetch();

const pluginCookies = async (url: string): Promise<Array<{ name?: string; value?: string }>> => {
    const plugin = getNativePlugin() as (SunoNativePlugin & {
        cookiesGetAll?: (options: { url: string }) => Promise<{ cookies?: Array<{ name?: string; value?: string }> }>;
    }) | null;
    if (!plugin?.cookiesGetAll) return [];
    try {
        const result = await plugin.cookiesGetAll({ url });
        return Array.isArray(result?.cookies) ? result.cookies : [];
    } catch {
        return [];
    }
};

/**
 * 把几个 Suno 域下看得到的 cookie 拼成一个显式 Cookie 头。
 *
 * Clerk 的 __client 有可能只写在 auth.suno.com（host-only），而换票请求也在 auth.suno.com；
 * 但不同 WebView 版本对域名归并的处理不完全一致，显式带上最稳。原生 httpRequest 看到显式
 * Cookie 头就不再叠自己的那份（FoliaNativeHost.httpRequest）。
 */
const sunoCookieHeader = async (): Promise<string | undefined> => {
    const merged = new Map<string, string>();
    // auth.suno.com 放最后：Clerk 的 __client 会话是它的 host-only cookie，同名时以它为准。
    // 先读的域被后读的覆盖，避免 studio-api / suno.com 上的同名旧 cookie 盖掉有效会话。
    for (const url of ['https://studio-api.prod.suno.com', 'https://suno.com', 'https://auth.suno.com']) {
        for (const cookie of await pluginCookies(url)) {
            const name = text(cookie.name);
            if (name) {
                const value = text(cookie.value);
                // 空值 cookie 是过期残留，别用它盖掉前面读到的有效值。
                if (value) merged.set(name, value);
            }
        }
    }
    if (merged.size === 0) return undefined;
    return Array.from(merged, ([name, value]) => `${name}=${value}`).join('; ');
};

type SunoRawResult = { status: number; data: unknown };

let cachedToken: { jwt: string; expiresAt: number } | null = null;

const decodeJwtPayload = (jwt: string): Record_ => {
    const part = jwt.split('.')[1];
    if (!part) return {};
    const padded = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
    try {
        return record(JSON.parse(atob(padded)));
    } catch {
        return {};
    }
};

const jwtExpiryMs = (jwt: string): number => {
    const exp = Number(decodeJwtPayload(jwt).exp);
    return Number.isFinite(exp) && exp > 0 ? exp * 1000 : 0;
};

const activeSessionOf = (raw: unknown): Record_ | null => {
    const body = record(raw);
    const client = record(body.response ?? body.client ?? body);
    const sessions = Array.isArray(client.sessions) ? client.sessions.map(record) : [];
    if (sessions.length === 0) return null;
    const activeId = text(client.last_active_session_id);
    return sessions.find(session => text(session.id) === activeId) ?? sessions[0];
};

const readJson = async (response: Response): Promise<unknown> => {
    const raw = await response.text();
    if (!raw) return null;
    try {
        return JSON.parse(raw);
    } catch {
        return raw;
    }
};

const authFailure = (message: string, status?: number): OnlineProviderError => (
    new OnlineProviderError('auth-required', message, 'suno', undefined, status)
);

const networkFailure = (message: string, cause?: unknown): OnlineProviderError => (
    new OnlineProviderError('network', message, 'suno', cause)
);

/** 从 Clerk 的会话换一张 studio-api 用的 JWT。JWT 很短命，缓存到过期前 45 秒。 */
export const getSunoToken = async (force = false): Promise<string> => {
    const now = Date.now();
    if (!force && cachedToken && cachedToken.expiresAt > now + 45_000) return cachedToken.jwt;

    let response: Response;
    const cookieHeader = await sunoCookieHeader();
    try {
        response = await nativeFetch()(`${AUTH_BASE}/v1/client?_clerk_js_version=${CLERK_JS_VERSION}`, {
            method: 'GET',
            headers: {
                ...WEB_HEADERS,
                ...(cookieHeader ? { Cookie: cookieHeader } : {}),
            },
        });
    } catch (error) {
        throw networkFailure('连不上 Suno 登录服务', error);
    }
    if (response.status === 401 || response.status === 403) {
        throw authFailure('Suno 登录已失效，请重新登录', response.status);
    }
    if (!response.ok) {
        throw new OnlineProviderError('invalid-response', `Suno 登录服务返回 HTTP ${response.status}`, 'suno', undefined, response.status);
    }

    const session = activeSessionOf(await readJson(response));
    if (!session) throw authFailure('Suno 登录未完成，请重新登录');

    let jwt = text(record(session.last_active_token).jwt);
    if (!jwt) {
        const sessionId = text(session.id);
        if (!sessionId) throw authFailure('Suno 登录未完成，请重新登录');
        let tokenResponse: Response;
        try {
            tokenResponse = await nativeFetch()(
                `${AUTH_BASE}/v1/client/sessions/${encodeURIComponent(sessionId)}/tokens?_clerk_js_version=${CLERK_JS_VERSION}`,
                {
                    method: 'POST',
                    headers: {
                        ...WEB_HEADERS,
                        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
                        'Content-Type': 'application/json',
                    },
                    body: '{}',
                },
            );
        } catch (error) {
            throw networkFailure('连不上 Suno 登录服务', error);
        }
        if (!tokenResponse.ok) {
            throw new OnlineProviderError(
                'invalid-response',
                `Suno 换票失败（HTTP ${tokenResponse.status}）`,
                'suno',
                undefined,
                tokenResponse.status,
            );
        }
        jwt = text(record(await readJson(tokenResponse)).jwt);
        if (!jwt) throw authFailure('Suno 登录已失效，请重新登录');
    }

    const expiry = jwtExpiryMs(jwt);
    cachedToken = { jwt, expiresAt: expiry > 0 ? expiry : now + 50_000 };
    return jwt;
};

/** 丢掉缓存（登出，或接口回 401）。 */
export const clearSunoToken = (): void => {
    cachedToken = null;
};

const sunoRaw = async (
    path: string,
    init: RequestInit = {},
    retried = false,
): Promise<SunoRawResult> => {
    let jwt: string;
    try {
        jwt = await getSunoToken();
    } catch (error) {
        throw error;
    }

    let response: Response;
    try {
        response = await nativeFetch()(`${STUDIO_BASE}${path}`, {
            ...init,
            headers: {
                ...WEB_HEADERS,
                ...(init.body ? { 'Content-Type': 'application/json' } : {}),
                ...(init.headers as Record<string, string> | undefined),
                Authorization: `Bearer ${jwt}`,
            },
        });
    } catch (error) {
        throw networkFailure('连不上 Suno 服务', error);
    }

    if ((response.status === 401 || response.status === 403) && !retried) {
        clearSunoToken();
        return sunoRaw(path, init, true);
    }
    if (response.status === 401 || response.status === 403) {
        throw authFailure('Suno 登录已失效，请重新登录', response.status);
    }

    const data = await readJson(response);
    if (!response.ok) {
        const message = text(record(data).detail ?? record(data).message ?? record(data).error);
        throw new OnlineProviderError(
            'invalid-response',
            `Suno ${path} 返回 HTTP ${response.status}${message ? `：${message}` : ''}`,
            'suno',
            data,
            response.status,
        );
    }
    return { status: response.status, data };
};

export const sunoApi = async <T = unknown>(path: string, init: RequestInit = {}): Promise<T> => {
    const result = await sunoRaw(path, init);
    return result.data as T;
};

export const clipsOf = (raw: unknown): Record_[] => {
    const body = record(raw);
    const candidates = [body.clips, body.data, body.items, record(body.data).clips];
    for (const candidate of candidates) {
        if (Array.isArray(candidate)) return candidate.map(record);
    }
    return [];
};

/** 读一页作品。优先 v2（页码分页）；接口下线时退到 v3（POST）。 */
export const fetchSunoFeedPage = async (page: number): Promise<{ clips: Record_[]; more: boolean }> => {
    let result = await sunoRaw(`/api/feed/v2?page=${page}`, { method: 'GET' });
    if (result.status === 404 || result.status === 405) {
        result = await sunoRaw('/api/feed/v3', {
            method: 'POST',
            body: JSON.stringify({ page }),
        });
    }
    const body = record(result.data);
    const clips = clipsOf(result.data);
    const next = body.next_page_number ?? body.nextPageNumber;
    const hasNext = typeof next === 'number' ? next > page : Boolean(next);
    return { clips, more: hasNext || clips.length >= 20 && page < 100 };
};

export const fetchSunoClip = async (id: string): Promise<Record_> => {
    const raw = await sunoApi(`/api/clip/${encodeURIComponent(id)}`, { method: 'GET' });
    const body = record(raw);
    return record(body.clip ?? body.data ?? body);
};

export type SunoNativeStatus = { ready: boolean; pending: boolean; error?: string };

export const getSunoNativeStatus = async (): Promise<SunoNativeStatus> => {
    const plugin = getNativePlugin();
    if (!plugin?.sunoStatus) {
        // 没有原生状态接口：不是「还没登录」，而是这个壳根本不支持，报出来别让上层空等 TTL。
        return { ready: false, pending: false, error: '当前客户端不支持 Suno 登录' };
    }
    try {
        const status = await plugin.sunoStatus();
        return {
            ready: status?.ready === true,
            pending: status?.pending === true,
            ...(status?.error ? { error: String(status.error) } : {}),
        };
    } catch (error) {
        // 原生调用失败要报出来：吞掉会让 checkLogin 一直回 waiting，等到 TTL 才超时。
        return { ready: false, pending: false, error: error instanceof Error ? error.message : String(error) };
    }
};

/** 打开应用内登录页；不等它关闭（关闭可能要几分钟，轮询由 checkLogin 负责）。 */
export const openSunoSignIn = async (): Promise<void> => {
    const plugin = getNativePlugin();
    if (!plugin?.sunoSignIn) {
        throw new OnlineProviderError('unavailable', 'Suno 登录只在安卓客户端里可用', 'suno');
    }
    void plugin.sunoSignIn().catch(() => undefined);
};

export const cancelSunoSignIn = async (): Promise<void> => {
    const plugin = getNativePlugin();
    if (!plugin?.sunoCancel) return;
    try {
        await plugin.sunoCancel();
    } catch { /* 取消失败不影响关窗。 */ }
};

export const signOutSuno = async (): Promise<void> => {
    clearSunoToken();
    const plugin = getNativePlugin();
    if (!plugin?.sunoLogout) return;
    try {
        await plugin.sunoLogout();
    } catch { /* 本机清理失败时，内存里的 token 已经丢了。 */ }
};

export const sunoUserIdOfToken = (jwt: string): string => {
    const payload = decodeJwtPayload(jwt);
    return text(payload.sub ?? payload.user_id ?? payload.sid);
};
