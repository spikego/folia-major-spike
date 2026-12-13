// src/services/mobileAiSettings.ts
// 手机端（Android WebView）自己的 AI 接口配置。
//
// 桌面端的密钥存在主进程里，网页版由部署方在服务端配好；手机端两者都没有——页面是静态包，
// 没有 /api/generate-theme 路由，也没有 electron 桥。所以让用户在设置里直接填一个
// OpenAI 兼容接口（OpenAI / DeepSeek / Qwen / Kimi / GLM / MiMo / 腾讯云 / 自定义都算），
// 配置保存在本机的 localStorage，渲染进程自己发请求。
//
// 默认全空。空配置不是错误，只是「没有 API」：关掉本地化又没填接口时，生成主题会给提示，
// 而不是去请求一个不存在的后端路由然后崩掉。

import { AI_PROVIDER_PRESETS, inferAiProviderFromUrl, resolveAiConnection } from '../../shared/ai/providerRegistry.mjs';

const STORAGE_KEY = 'folia.mobile.ai.settings.v1';

export interface MobileAiSettings {
    /** providerRegistry 里的 id；openai 兼容接口用得最多。 */
    provider: string;
    /** OpenAI 兼容的 Base URL，例如 https://api.openai.com/v1。空表示用当前供应商的默认值。 */
    apiUrl: string;
    /** API Key。手机端本地保存，不上传。 */
    apiKey: string;
    /** 模型名。空表示用供应商的推荐模型。 */
    model: string;
    /** 采样温度，字符串存以便和输入框对齐。 */
    temperature: string;
}

export const EMPTY_MOBILE_AI_SETTINGS: MobileAiSettings = {
    provider: 'openai',
    apiUrl: '',
    apiKey: '',
    model: '',
    temperature: '',
};

const isText = (value: unknown): value is string => typeof value === 'string';

/** 从本机读配置；坏数据按空配置处理，不让设置页崩掉。 */
export const loadMobileAiSettings = (): MobileAiSettings => {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return { ...EMPTY_MOBILE_AI_SETTINGS };
        const parsed = JSON.parse(raw) as Partial<MobileAiSettings>;
        if (!parsed || typeof parsed !== 'object') return { ...EMPTY_MOBILE_AI_SETTINGS };
        const provider = isText(parsed.provider) && AI_PROVIDER_PRESETS.some(p => p.id === parsed.provider)
            ? parsed.provider
            : EMPTY_MOBILE_AI_SETTINGS.provider;
        return {
            provider,
            apiUrl: isText(parsed.apiUrl) ? parsed.apiUrl : '',
            apiKey: isText(parsed.apiKey) ? parsed.apiKey : '',
            model: isText(parsed.model) ? parsed.model : '',
            temperature: isText(parsed.temperature) ? parsed.temperature : '',
        };
    } catch {
        return { ...EMPTY_MOBILE_AI_SETTINGS };
    }
};

/** 存回本机。localStorage 被禁用时静默失败，配置只在本次会话生效。 */
export const saveMobileAiSettings = (next: MobileAiSettings): void => {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
            provider: next.provider,
            apiUrl: next.apiUrl,
            apiKey: next.apiKey,
            model: next.model,
            temperature: next.temperature,
        }));
    } catch {
        // 和 useShellSettingsStore 一样的退化策略。
    }
};

/** 是否填了能用的接口：有 Key 才算，地址可以留空走供应商默认。 */
export const isMobileAiConfigured = (): boolean => Boolean(loadMobileAiSettings().apiKey.trim());

/** Base URL 归一到 chat/completions，接受根地址、/v1、/v1beta/openai 及已写全的地址。 */
export const normalizeChatCompletionsUrl = (rawUrl: string, presetBaseUrl: string): string => {
    const trimmed = (rawUrl || presetBaseUrl || '').trim();
    if (!trimmed) return 'https://api.openai.com/v1/chat/completions';
    try {
        const parsed = new URL(trimmed);
        const path = parsed.pathname.replace(/\/+$/, '');
        if (/\/chat\/completions$/i.test(path)) {
            return parsed.toString();
        }
        if (!path || path === '/') {
            parsed.pathname = '/v1/chat/completions';
            return parsed.toString();
        }
        if (/\/v\d+(?:\/[^/]+)?$/i.test(path)) {
            parsed.pathname = `${path}/chat/completions`;
            return parsed.toString();
        }
        parsed.pathname = `${path}/chat/completions`;
        return parsed.toString();
    } catch {
        return trimmed.replace(/\/+$/, '');
    }
};

/** 当前配置解析成真正要发的请求参数，模型和供应商默认值一起定下来。 */
export interface ResolvedMobileAiConnection {
    provider: string;
    apiKey: string;
    chatCompletionsUrl: string;
    model: string;
    temperature: number;
}

export const resolveMobileAiConnection = (): ResolvedMobileAiConnection => {
    const settings = loadMobileAiSettings();
    const preset = AI_PROVIDER_PRESETS.find(p => p.id === settings.provider) ?? AI_PROVIDER_PRESETS.find(p => p.id === 'openai')!;
    // 地址为空时用供应商默认地址；供应商不在表里（老存档）按地址猜一个。
    const presetId = preset.id === 'custom' && settings.apiUrl.trim()
        ? inferAiProviderFromUrl(settings.apiUrl) || 'custom'
        : preset.id;
    const effectiveProvider = AI_PROVIDER_PRESETS.find(p => p.id === presetId) ?? preset;
    // Gemini 走它自己的 OpenAI 兼容端点，其余供应商用注册表里的 OpenAI 兼容地址。
    const defaultBaseUrl = effectiveProvider.id === 'gemini'
        ? 'https://generativelanguage.googleapis.com/v1beta/openai'
        : effectiveProvider.baseUrl;
    const baseUrl = settings.apiUrl.trim() || defaultBaseUrl;
    const connection = resolveAiConnection({
        AI_PROVIDER_PRESET: effectiveProvider.id,
        OPENAI_API_URL: baseUrl,
        AI_PROVIDER: 'openai',
        OPENAI_API_MODEL: settings.model,
    });
    const parsedTemperature = Number.parseFloat(settings.temperature.trim());
    const temperature = Number.isFinite(parsedTemperature) && parsedTemperature >= 0 && parsedTemperature <= 2
        ? parsedTemperature
        : 0.7;
    return {
        provider: effectiveProvider.id,
        apiKey: settings.apiKey.trim(),
        chatCompletionsUrl: normalizeChatCompletionsUrl(baseUrl, effectiveProvider.baseUrl),
        model: connection.model || effectiveProvider.recommendedModel,
        temperature,
    };
};
