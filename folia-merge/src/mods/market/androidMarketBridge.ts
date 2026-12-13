// src/mods/market/androidMarketBridge.ts
// Android WebView 的「模组市场」bridge 垫片。
//
// 背景：桌面端市场的数据流本身是纯 Web 的（useModMarketStore / ModsWorkbench 都是 React），
// 唯一的依赖是 window.electron.mods 这个 preload bridge。安卓壳没有 Electron 主进程，
// 因此这里在渲染进程里补一个等价的垫片，让「浏览市场」在手机上可用：
//   - catalog / README：市场站点是公开 HTTP（Access-Control-Allow-Origin: *），直接 fetch 即可；
//   - 安装 / 卸载 / 启用等需要主进程做签名验签与文件安装的操作：明确返回不可用提示，
//     绝不假装成功——安卓没有 Node 主进程的验签链，装了也无法加载。
//
// 安全边界沿用主进程 market.cjs：只接受市场 origin 下的链接，避免把任意 URL 交给 fetch。
// 本文件只在 isAndroidAppShell() 为真时由 index.tsx 安装，桌面 / 网页构建不受影响。
import { FOLIUM_MARKET_ORIGIN } from '../folium/shared';
import type {
    ModMarketCatalog,
    ModMarketCatalogResult,
    ModMarketEntry,
    ModAwesomeEntry,
    ModMarketCategory,
    ModHostRangeState,
} from '../types';

const CATALOG_FORMAT = 'folium-market-catalog';
const CATALOG_MAX_BYTES = 8 * 1024 * 1024;
const README_MAX_BYTES = 256 * 1024;
const FETCH_TIMEOUT_MS = 15 * 1000;
const TEXT_LIMITS = { short: 200, name: 120, author: 160, description: 2000 };
const MOD_ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const VERSION_PATTERN = /^[0-9]+\.[0-9]+\.[0-9]+$/;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const AWESOME_KINDS = new Set(['source', 'plugin', 'app', 'tool', 'other']);

const text = (value: unknown, limit: number): string | null => (
    typeof value === 'string' && value.trim() ? value.trim().slice(0, limit) : null
);
const stringList = (value: unknown, limit = 64): string[] => (
    Array.isArray(value)
        ? value.filter((item): item is string => typeof item === 'string' && item.length > 0 && item.length <= TEXT_LIMITS.short).slice(0, limit)
        : []
);
const httpsLink = (value: unknown): string | null => {
    if (typeof value !== 'string' || value.length > 512) return null;
    try {
        const url = new URL(value);
        return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
    } catch {
        return null;
    }
};
const marketLink = (value: unknown, origin: string, prefix: string): string | null => {
    if (typeof value !== 'string' || value.length > 512) return null;
    try {
        const url = new URL(value, origin);
        return url.origin === origin && url.pathname.startsWith(prefix) && !url.pathname.includes('..') ? url.href : null;
    } catch {
        return null;
    }
};

const ISSUE_PATHS: Record<string, string> = { 'github.com': '/issues', 'codeberg.org': '/issues', 'gitlab.com': '/-/issues' };
const issuesUrlOf = (repository: unknown): string | null => {
    const link = httpsLink(repository);
    if (!link) return null;
    try {
        const url = new URL(link);
        const suffix = ISSUE_PATHS[url.hostname.toLowerCase()];
        const parts = url.pathname.split('/').filter(Boolean);
        if (!suffix || parts.length < 2) return null;
        return `${url.origin}/${parts[0]}/${parts[1].replace(/\.git$/i, '')}${suffix}`;
    } catch {
        return null;
    }
};
const ownerOf = (value: unknown): { login: string; url: string | null } | null => {
    if (typeof value === 'string') return text(value, TEXT_LIMITS.short) ? { login: value.trim(), url: null } : null;
    if (value && typeof value === 'object') {
        const v = value as Record<string, unknown>;
        if (text(v.login, TEXT_LIMITS.short)) return { login: String(v.login).trim(), url: httpsLink(v.url) };
    }
    return null;
};

const normalizeModEntry = (entry: unknown, origin: string): ModMarketEntry | null => {
    if (!entry || typeof entry !== 'object') return null;
    const e = entry as Record<string, any>;
    const id = typeof e.id === 'string' && MOD_ID_PATTERN.test(e.id) ? e.id : null;
    const version = typeof e.version === 'string' && VERSION_PATTERN.test(e.version) ? e.version : null;
    const downloadUrl = marketLink(e.download?.url, origin, '/downloads/');
    const sha256 = typeof e.download?.sha256 === 'string' && SHA256_PATTERN.test(e.download.sha256) ? e.download.sha256 : null;
    const digest = typeof e.digest === 'string' && DIGEST_PATTERN.test(e.digest) ? e.digest : null;
    if (!id || !version || !downloadUrl || !sha256 || !digest) return null;
    const size = Number(e.download?.size);
    const previewUrl = marketLink(e.preview?.url, origin, '/previews/');
    const source = httpsLink(e.source);
    const repository = httpsLink(e.repository) ?? source;
    // 安卓端不加载模组，hostRange 一律按 ok 显示；communityBlocked 恒 false（无社区开关）。
    const hostRange: ModHostRangeState = 'ok';
    return {
        id,
        name: text(e.name, TEXT_LIMITS.name) ?? id,
        version,
        author: text(e.author, TEXT_LIMITS.author),
        description: text(e.description, TEXT_LIMITS.description),
        origin: e.origin === 'official' ? 'official' : 'community',
        channel: e.channel === 'beta' ? 'beta' : 'release',
        kind: e.kind === 'source' ? 'source' : 'standard',
        category: text(e.category, 40),
        tags: stringList(e.tags, 24),
        permissions: stringList(e.permissions),
        experimental: stringList(e.experimental),
        embedOrigins: stringList(e.embedOrigins),
        depends: stringList(e.depends),
        folia: text(e.folia, 80),
        hasMain: e.hasMain === true,
        owners: (Array.isArray(e.owners) ? e.owners : []).map(ownerOf).filter(Boolean).slice(0, 16) as ModMarketEntry['owners'],
        source,
        repository,
        bugs: httpsLink(e.bugs) ?? issuesUrlOf(repository),
        readmeUrl: marketLink(e.readme, origin, '/readmes/'),
        keyLabel: text(e.keyLabel, TEXT_LIMITS.short),
        keyId: text(e.keyId, TEXT_LIMITS.short),
        signedAt: text(e.signedAt, 40),
        addedAt: text(e.addedAt, 40),
        updatedAt: text(e.updatedAt, 40) ?? text(e.signedAt, 40),
        digest,
        download: { url: downloadUrl, sha256, size: Number.isFinite(size) && size > 0 ? size : null },
        preview: previewUrl ? {
            url: previewUrl,
            width: Number(e.preview.width) || null,
            height: Number(e.preview.height) || null,
        } : null,
        page: `${origin}/#mod-${id}`,
        hostRange,
        communityBlocked: false,
    };
};

const normalizeAwesomeEntry = (entry: unknown): ModAwesomeEntry | null => {
    if (!entry || typeof entry !== 'object') return null;
    const e = entry as Record<string, any>;
    const id = typeof e.id === 'string' && MOD_ID_PATTERN.test(e.id) ? e.id : null;
    const url = httpsLink(e.url);
    if (!id || !url) return null;
    return {
        id,
        name: text(e.name, TEXT_LIMITS.name) ?? id,
        kind: AWESOME_KINDS.has(e.kind) ? e.kind : 'other',
        category: text(e.category, 40),
        description: text(e.description, TEXT_LIMITS.description),
        url,
        homepage: httpsLink(e.homepage),
        bugs: httpsLink(e.bugs) ?? issuesUrlOf(url),
        owners: (Array.isArray(e.owners) ? e.owners : []).map(ownerOf).filter(Boolean).slice(0, 16) as ModMarketEntry['owners'],
        tags: stringList(e.tags, 24),
        addedAt: text(e.addedAt, 40),
        updatedAt: text(e.updatedAt, 40) ?? text(e.addedAt, 40),
    };
};

const normalizeCategory = (entry: unknown): ModMarketCategory | null => {
    if (!entry || typeof entry !== 'object') return null;
    const e = entry as Record<string, any>;
    if (typeof e.id !== 'string' || !/^[a-z][a-z0-9-]{0,39}$/.test(e.id)) return null;
    const label = e.label && typeof e.label === 'object' ? e.label : {};
    return {
        id: e.id,
        label: {
            'zh-CN': text(label['zh-CN'] ?? label.zh, 40) ?? e.id,
            en: text(label.en, 40) ?? e.id,
        },
    };
};

const normalizeCatalog = (raw: any, origin: string): ModMarketCatalog | null => {
    if (!raw || typeof raw !== 'object' || raw.format !== CATALOG_FORMAT || !Array.isArray(raw.mods)) return null;
    const seen = new Set<string>();
    const mods = raw.mods.map((entry: unknown) => normalizeModEntry(entry, origin)).filter((entry: ModMarketEntry | null): entry is ModMarketEntry => {
        if (!entry || seen.has(entry.id)) return false;
        seen.add(entry.id);
        return true;
    });
    const awesomeSeen = new Set<string>();
    const awesome = (Array.isArray(raw.awesome) ? raw.awesome : [])
        .map(normalizeAwesomeEntry)
        .filter((entry: ModAwesomeEntry | null): entry is ModAwesomeEntry => {
            if (!entry || awesomeSeen.has(entry.id)) return false;
            awesomeSeen.add(entry.id);
            return true;
        });
    return {
        version: Number(raw.version) || null,
        commit: text(raw.commit, 64),
        origin,
        categories: (Array.isArray(raw.categories) ? raw.categories : []).map(normalizeCategory).filter(Boolean) as ModMarketCategory[],
        mods,
        awesome,
    };
};

/** 带超时与体积上限的 GET，防止读到超大/挂死响应。 */
const fetchText = async (url: string, maxBytes: number): Promise<string> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
        const response = await fetch(url, { signal: controller.signal, cache: 'no-store', redirect: 'error' });
        if (!response.ok) throw new Error(`market-http:${response.status}`);
        const reader = response.body?.getReader();
        if (!reader) {
            const raw = await response.text();
            if (raw.length > maxBytes) throw new Error('market-too-large');
            return raw;
        }
        let received = 0;
        const chunks: Uint8Array[] = [];
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            received += value.byteLength;
            if (received > maxBytes) throw new Error('market-too-large');
            chunks.push(value);
        }
        const merged = new Uint8Array(received);
        let offset = 0;
        for (const chunk of chunks) { merged.set(chunk, offset); offset += chunk.byteLength; }
        return new TextDecoder('utf-8').decode(merged);
    } finally {
        clearTimeout(timer);
    }
};

// catalog 在主进程有 10 分钟缓存；这里在渲染进程内做一个轻量缓存即可。
let cached: { catalog: ModMarketCatalog; fetchedAt: number } | null = null;
const CACHE_TTL_MS = 10 * 60 * 1000;

const getMarketCatalog = async (options?: { force?: boolean }): Promise<ModMarketCatalogResult> => {
    if (!options?.force && cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
        return { ok: true, catalog: cached.catalog, fetchedAt: cached.fetchedAt, stale: false };
    }
    try {
        const rawText = await fetchText(`${FOLIUM_MARKET_ORIGIN}/catalog.json`, CATALOG_MAX_BYTES);
        const catalog = normalizeCatalog(JSON.parse(rawText), FOLIUM_MARKET_ORIGIN);
        if (!catalog) return { ok: false, error: 'market-catalog-format' };
        cached = { catalog, fetchedAt: Date.now() };
        return { ok: true, catalog, fetchedAt: cached.fetchedAt, stale: false };
    } catch (error) {
        // 网络失败时若有旧缓存，标 stale 返回，避免整页空白。
        if (cached) return { ok: true, catalog: cached.catalog, fetchedAt: cached.fetchedAt, stale: true, error: error instanceof Error ? error.message : String(error) };
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
};

const getMarketReadme = async (url: string): Promise<{ ok: boolean; text?: string; error?: string }> => {
    // 只接受市场 origin 下 /readmes/ 的链接，与主进程 marketLink 的安全边界一致。
    const safe = marketLink(url, FOLIUM_MARKET_ORIGIN, '/readmes/');
    if (!safe) return { ok: false, error: 'market-readme-url-rejected' };
    try {
        return { ok: true, text: await fetchText(safe, README_MAX_BYTES) };
    } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
};

/** 桌面端才有主进程验签与安装链；安卓端明确拒绝，不让 UI 误以为装上了。 */
const UNSUPPORTED = 'android-market-install-unsupported';
const notSupported = async (): Promise<{ ok: boolean; error: string }> => ({ ok: false, error: UNSUPPORTED });

const noopUnsub = (): (() => void) => () => {};

/**
 * 供 window.electron.mods 使用的垫片。只实现市场浏览需要的读取方法；
 * 其余方法给出安全空值，保证 UI 不会因为缺方法而抛错。
 */
export const createAndroidModsBridge = () => ({
    getMarketCatalog,
    getMarketReadme,
    installFromMarket: notSupported,
    uninstallMod: notSupported,
    allowExpiredModRange: notSupported,
    revokeExpiredModRange: notSupported,
    onMarketProgress: noopUnsub,
    listMods: async () => ({ mods: [], ffmpeg: { available: false, path: null, version: null, candidates: [] }, directories: [], startSkipped: true }),
    setModEnabled: notSupported,
    reloadMods: async () => ({ mods: [] }),
    cancelExport: async () => ({ ok: false }),
    invokeModRpc: notSupported,
    invokeModStorage: notSupported,
    invokeModSecrets: notSupported,
    invokeModNetFetch: notSupported,
    invokeModPickFile: notSupported,
    invokeModRestoreFile: notSupported,
    invokeModReleaseFile: notSupported,
    pushRuntimeSnapshot: async () => ({ ok: true }),
    getFfmpegStatus: async () => ({ ffmpeg: { available: false, path: null, version: null, candidates: [] } }),
    openModsDirectory: async () => ({ ok: false, error: UNSUPPORTED }),
    installModFromZip: notSupported,
    setCommunityMods: notSupported,
    getModStorageUsage: async () => ({ ok: false, error: UNSUPPORTED }),
    clearModCache: async () => ({ ok: false, error: UNSUPPORTED }),
    getModCallStats: async () => ({ stats: {} }),
    reportModsStartSettled: async () => ({ ok: true }),
    reportModsStartAlive: async () => ({ ok: true }),
    onSourceStatesChanged: noopUnsub,
    onCommunityModsChanged: noopUnsub,
    onSourcesStopping: noopUnsub,
    onModsStateChanged: noopUnsub,
    onExportProgress: noopUnsub,
    onModLog: noopUnsub,
    onModRpcMessage: noopUnsub,
    onModSecretChanged: noopUnsub,
});

/** 市场操作在安卓端的错误码，供 UI 翻译成中文提示。 */
export const ANDROID_MARKET_INSTALL_UNSUPPORTED = UNSUPPORTED;
