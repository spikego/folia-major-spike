// src/services/onlineMusic/qishui/local/qishuiLocalRuntime.ts
//
// 汽水车机协议在本机跑起来。桌面端由 Electron 主进程调 `qishui-music-api` 包，安卓壳没有
// 主进程可用，就把同一个包放进 WebView：
//
//  · HTTP 走原生 OkHttp 桥（createNativeFetch）—— 绕开 CORS，也自动带 WebView 的 Cookie；
//  · 签名走 nodeCryptoShim（纯 JS 的 P-256，见同目录那个文件）；
//  · 会话（ticket / guard 密钥 / 用户）落在 localStorage，登出时清掉。
//
// 包本身与具体宿主无关（`createQishuiApi` 把 fetch 和会话仓库都当参数收），所以这里只做接线。

import { Buffer } from 'buffer';
import {
    createQishuiApi,
    createQishuiDeviceId,
    isQishuiDeviceId,
    type QishuiApi,
    type QishuiBridgeResult,
    type QishuiOperation,
    type QishuiParams,
    type QishuiSession,
    type QishuiSessionStore,
} from 'qishui-music-api';
import { createNativeFetch, isNativeHttpFetchAvailable } from '../../../nativeHttpFetch';
import { readProviderSessionValue, writeProviderSessionValue } from '../../providerStorage';

// 包在签名和 base64 里到处用 Buffer；WebView 没有这个全局，先补上。
// （放在模块顶层：包的模块体不读 Buffer，真正用到时要等这里的赋值已经执行完。）
(globalThis as unknown as { Buffer?: typeof Buffer }).Buffer ??= Buffer;

const SESSION_KEY = 'car_session';
const DEVICE_KEY = 'car_device_id';

const readJson = <T>(value: string | null): T | null => {
    if (!value) return null;
    try { return JSON.parse(value) as T; } catch { return null; }
};

const isSession = (value: unknown): value is QishuiSession => {
    const session = value as QishuiSession | null;
    return !!session && session.version === 1
        && typeof session.userId === 'string' && typeof session.ticket === 'string'
        && typeof session.guardKey === 'string' && typeof session.guardCert === 'string'
        && typeof session.guardTsSign === 'string' && typeof session.expiresAt === 'number';
};

const sessionStore = (deviceId: string): QishuiSessionStore => {
    let current = readJson<QishuiSession>(readProviderSessionValue('qishui', SESSION_KEY));
    if (!isSession(current) || current.deviceId !== deviceId) current = null;
    let revision = 0;
    return {
        deviceId,
        get revision() { return revision; },
        get: () => current,
        set(session) {
            current = session;
            revision += 1;
            writeProviderSessionValue('qishui', SESSION_KEY, JSON.stringify({ ...session, version: 1 }));
        },
        clear() {
            current = null;
            revision += 1;
            writeProviderSessionValue('qishui', SESSION_KEY, '');
        },
    };
};

let runtime: { deviceId: string; api: QishuiApi } | null = null;

const ensureRuntime = (): { deviceId: string; api: QishuiApi } => {
    if (runtime) return runtime;
    let deviceId = readProviderSessionValue('qishui', DEVICE_KEY);
    if (!isQishuiDeviceId(deviceId)) {
        deviceId = createQishuiDeviceId();
        writeProviderSessionValue('qishui', DEVICE_KEY, deviceId);
    }
    const api = createQishuiApi({
        deviceId,
        sessions: sessionStore(deviceId),
        fetch: createNativeFetch(30_000),
        log: (message) => console.info(message),
    });
    runtime = { deviceId, api };
    return runtime;
};

/** 这条本机实现现在能不能用：安卓壳里有原生 HTTP 桥就行。 */
export const isQishuiLocalRuntimeAvailable = (): boolean => (
    typeof window !== 'undefined' && isNativeHttpFetchAvailable()
);

/** 和桌面桥同形的调用口：`{ ok, data }` 或 `{ ok: false, error }`。 */
export const requestQishuiLocal = <T = unknown>(
    operation: QishuiOperation,
    params: QishuiParams = {},
): Promise<QishuiBridgeResult<T>> => ensureRuntime().api.request<T>(operation, params);
