// shared/ai/providerRegistry.mjs
// The one table of AI text providers the settings form offers, and the small decisions that follow
// from it: which preset an address belongs to, which adapter a connection would use, which model a
// blank field stands for, and which models are retired or always reason.
//
// Kept as plain ESM (no TypeScript, no imports) so the renderer (src/services/aiText.ts re-exports
// it), the Electron main process and the serverless routes can all read the same table. That is why
// the shape is data-only: no functions on the objects, nothing to serialize across a bridge.

/**
 * @typedef {'gemini' | 'openai'} AiProtocol
 * @typedef {{ id: string, baseUrl: string }} AiEndpoint
 * @typedef {{ min: number, max: number }} AiTemperatureRange
 * @typedef {{
 *   id: string,
 *   label: string,
 *   protocol: AiProtocol,
 *   baseUrl: string,
 *   recommendedModel: string,
 *   endpoints: readonly AiEndpoint[],
 *   stream: boolean,
 *   temperature?: AiTemperatureRange,
 *   temperaturePerModel: boolean,
 *   suggestedModels: readonly string[],
 *   listsModels: boolean,
 * }} AiProviderPreset
 */

/** @type {readonly AiProviderPreset[]} */
export const AI_PROVIDER_PRESETS = Object.freeze([
    Object.freeze({
        id: 'gemini',
        label: 'Google Gemini',
        protocol: 'gemini',
        baseUrl: 'https://generativelanguage.googleapis.com',
        recommendedModel: 'gemini-2.5-flash',
        endpoints: Object.freeze([]),
        stream: false,
        temperaturePerModel: true,
        suggestedModels: Object.freeze(['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.5-flash-lite']),
        listsModels: false,
    }),
    Object.freeze({
        id: 'deepseek',
        label: 'DeepSeek',
        protocol: 'openai',
        baseUrl: 'https://api.deepseek.com/v1',
        recommendedModel: 'deepseek-chat',
        endpoints: Object.freeze([]),
        stream: true,
        temperature: Object.freeze({ min: 0, max: 2 }),
        temperaturePerModel: true,
        suggestedModels: Object.freeze(['deepseek-chat', 'deepseek-reasoner']),
        listsModels: true,
    }),
    Object.freeze({
        id: 'mimo',
        label: '小米 MiMo',
        protocol: 'openai',
        baseUrl: 'https://api.xiaomimimo.com/v1',
        recommendedModel: 'mimo-v2-flash',
        endpoints: Object.freeze([]),
        stream: true,
        temperature: Object.freeze({ min: 0, max: 2 }),
        temperaturePerModel: false,
        suggestedModels: Object.freeze(['mimo-v2-flash']),
        listsModels: true,
    }),
    Object.freeze({
        id: 'qwen',
        label: '阿里云 Qwen',
        protocol: 'openai',
        baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
        recommendedModel: 'qwen-plus',
        endpoints: Object.freeze([
            Object.freeze({ id: 'cn', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1' }),
            Object.freeze({ id: 'global', baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1' }),
        ]),
        stream: true,
        temperature: Object.freeze({ min: 0, max: 2 }),
        temperaturePerModel: false,
        suggestedModels: Object.freeze(['qwen-plus', 'qwen-flash', 'qwen-max']),
        listsModels: true,
    }),
    Object.freeze({
        id: 'tencentcloud',
        label: '腾讯云 TokenHub',
        protocol: 'openai',
        baseUrl: 'https://api.hunyuan.cloud.tencent.com/v1',
        recommendedModel: 'hunyuan-turbos-latest',
        endpoints: Object.freeze([
            Object.freeze({ id: 'cn', baseUrl: 'https://api.hunyuan.cloud.tencent.com/v1' }),
        ]),
        stream: true,
        temperature: Object.freeze({ min: 0, max: 2 }),
        temperaturePerModel: false,
        suggestedModels: Object.freeze(['hunyuan-turbos-latest', 'hunyuan-large']),
        listsModels: true,
    }),
    Object.freeze({
        id: 'openai',
        label: 'OpenAI',
        protocol: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        recommendedModel: 'gpt-4.1-mini',
        endpoints: Object.freeze([]),
        stream: true,
        temperature: Object.freeze({ min: 0, max: 2 }),
        temperaturePerModel: true,
        suggestedModels: Object.freeze(['gpt-4.1-mini', 'gpt-4.1', 'gpt-4o-mini']),
        listsModels: true,
    }),
    Object.freeze({
        id: 'anthropic',
        label: 'Anthropic',
        protocol: 'openai',
        baseUrl: 'https://api.anthropic.com/v1',
        recommendedModel: 'claude-sonnet-4-20250514',
        endpoints: Object.freeze([]),
        stream: false,
        temperature: Object.freeze({ min: 0, max: 1 }),
        temperaturePerModel: false,
        suggestedModels: Object.freeze(['claude-sonnet-4-20250514', 'claude-haiku-4-5']),
        listsModels: false,
    }),
    Object.freeze({
        id: 'kimi',
        label: 'Kimi',
        protocol: 'openai',
        baseUrl: 'https://api.moonshot.cn/v1',
        recommendedModel: 'kimi-k2-0905-preview',
        endpoints: Object.freeze([
            Object.freeze({ id: 'cn', baseUrl: 'https://api.moonshot.cn/v1' }),
            Object.freeze({ id: 'global', baseUrl: 'https://api.moonshot.ai/v1' }),
        ]),
        stream: true,
        temperature: Object.freeze({ min: 0, max: 1 }),
        temperaturePerModel: false,
        suggestedModels: Object.freeze(['kimi-k2-0905-preview', 'kimi-k2-turbo-preview']),
        listsModels: true,
    }),
    Object.freeze({
        id: 'glm',
        label: '智谱 GLM',
        protocol: 'openai',
        baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
        recommendedModel: 'glm-4.6',
        endpoints: Object.freeze([
            Object.freeze({ id: 'cn', baseUrl: 'https://open.bigmodel.cn/api/paas/v4' }),
            Object.freeze({ id: 'global', baseUrl: 'https://api.z.ai/api/paas/v4' }),
        ]),
        stream: true,
        temperature: Object.freeze({ min: 0, max: 1 }),
        temperaturePerModel: false,
        suggestedModels: Object.freeze(['glm-4.6', 'glm-4.5-air']),
        listsModels: true,
    }),
    Object.freeze({
        id: 'custom',
        label: '自定义兼容接口',
        protocol: 'openai',
        baseUrl: '',
        recommendedModel: '',
        endpoints: Object.freeze([]),
        stream: true,
        temperature: Object.freeze({ min: 0, max: 2 }),
        temperaturePerModel: false,
        suggestedModels: Object.freeze([]),
        listsModels: true,
    }),
]);

const PRESETS_BY_ID = new Map(AI_PROVIDER_PRESETS.map(preset => [preset.id, preset]));

/** Host name of a URL, lower case, without a leading `www.`; empty when it is not a URL. */
const hostOf = (url) => {
    try {
        return new URL(String(url ?? '').trim()).hostname.toLowerCase().replace(/^www\./, '');
    } catch {
        return '';
    }
};

/** Hosts that identify each preset. Sub-domains match, so a workspace domain still resolves. */
const PRESET_HOSTS = [
    ['gemini', ['generativelanguage.googleapis.com', 'ai.google.dev']],
    ['deepseek', ['api.deepseek.com', 'deepseek.com']],
    ['mimo', ['api.xiaomimimo.com', 'xiaomimimo.com']],
    ['qwen', ['dashscope.aliyuncs.com', 'dashscope-intl.aliyuncs.com', 'aliyuncs.com']],
    ['tencentcloud', ['api.hunyuan.cloud.tencent.com', 'hunyuan.cloud.tencent.com', 'cloud.tencent.com']],
    ['openai', ['api.openai.com', 'openai.com']],
    ['anthropic', ['api.anthropic.com', 'anthropic.com']],
    ['kimi', ['api.moonshot.cn', 'api.moonshot.ai', 'moonshot.cn']],
    ['glm', ['open.bigmodel.cn', 'bigmodel.cn', 'api.z.ai', 'z.ai']],
];

const matchesHost = (host, allowed) => host === allowed || host.endsWith(`.${allowed}`);

/**
 * The preset an address belongs to, by host. `'custom'` when it is not one we list (including an
 * empty or unparsable address), which is what makes the form keep the typed address editable.
 *
 * @param {string} url
 * @returns {string}
 */
export const inferAiProviderFromUrl = (url) => {
    const host = hostOf(url);
    if (!host) return 'custom';
    for (const [id, hosts] of PRESET_HOSTS) {
        if (hosts.some(allowed => matchesHost(host, allowed))) return id;
    }
    const first = host.split('.')[0];
    return PRESETS_BY_ID.has(first) ? first : 'custom';
};

/**
 * The preset the settings name, or the one their address belongs to, else Gemini (the form's
 * default and the provider a blank address has always meant).
 *
 * @param {{ AI_PROVIDER_PRESET?: string, OPENAI_API_URL?: string, AI_PROVIDER?: string }} settings
 * @returns {AiProviderPreset}
 */
export const resolveAiProviderPreset = (settings) => {
    const stored = typeof settings?.AI_PROVIDER_PRESET === 'string' ? settings.AI_PROVIDER_PRESET : '';
    const named = PRESETS_BY_ID.get(stored);
    if (named) return named;
    const inferred = PRESETS_BY_ID.get(inferAiProviderFromUrl(settings?.OPENAI_API_URL ?? ''));
    if (inferred && inferred.id !== 'custom') return inferred;
    return settings?.AI_PROVIDER === 'openai' ? PRESETS_BY_ID.get('openai') : PRESETS_BY_ID.get('gemini');
};

/**
 * What a connection would actually use: the adapter the address's host picks (the preset's own, or
 * for a custom address whichever listed provider it resolves to), and the model with the preset's
 * default filled in when the field is blank.
 *
 * @param {{ AI_PROVIDER_PRESET?: string, OPENAI_API_URL?: string, AI_PROVIDER?: string, OPENAI_API_MODEL?: string, GEMINI_API_MODEL?: string }} settings
 * @returns {{ adapterId: string, model: string }}
 */
export const resolveAiConnection = (settings) => {
    const preset = resolveAiProviderPreset(settings);
    const protocol = preset.protocol;
    const fromAddress = inferAiProviderFromUrl(settings?.OPENAI_API_URL ?? '');
    const adapterId = preset.id === 'custom' && fromAddress !== 'custom' ? fromAddress : preset.id;
    const adapter = PRESETS_BY_ID.get(adapterId) ?? preset;
    const typed = protocol === 'gemini' ? settings?.GEMINI_API_MODEL : settings?.OPENAI_API_MODEL;
    const model = String(typed ?? '').trim() || adapter.recommendedModel;
    return { adapterId, model };
};

/** Models that have been retired, by adapter, with what replaces them. */
const RETIRED_MODELS = {
    gemini: {
        'gemini-pro': 'gemini-2.5-pro',
        'gemini-1.5-pro': 'gemini-2.5-pro',
        'gemini-1.5-flash': 'gemini-2.5-flash',
        'gemini-1.5-flash-8b': 'gemini-2.5-flash-lite',
    },
    openai: {
        'gpt-4-turbo': 'gpt-4.1',
        'gpt-4-turbo-preview': 'gpt-4.1',
        'gpt-3.5-turbo': 'gpt-4.1-mini',
        'gpt-4o': 'gpt-4.1',
    },
    deepseek: {
        'deepseek-coder': 'deepseek-chat',
    },
};

/**
 * The replacement for a retired model, or null. `adapterId` narrows the table so a model id that is
 * current for one provider is not called retired because another provider retired its own.
 *
 * @param {string} adapterId
 * @param {string} model
 * @returns {{ model: string, replacement: string } | null}
 */
export const retiredModelHint = (adapterId, model) => {
    const table = RETIRED_MODELS[adapterId];
    const replacement = table?.[String(model ?? '').trim().toLowerCase()];
    return replacement ? { model, replacement } : null;
};

/** Model families that always spend reasoning tokens, so the form says the wait is expected. */
const ALWAYS_THINKS = [
    /^o[1-4](?:[-.]|$)/i,
    /^deepseek-reasoner$/i,
    /^qwq/i,
    /^qvq/i,
    /^glm-z1/i,
    /thinking/i,
    /^kimi-k2-thinking/i,
];

/**
 * Whether a model always reasons before answering. A boolean, because the form only explains why
 * the request is slow; nothing in the request itself depends on this.
 *
 * @param {string} _adapterId
 * @param {string} model
 * @returns {boolean}
 */
export const modelAlwaysThinks = (_adapterId, model) => {
    const id = String(model ?? '').trim();
    return Boolean(id) && ALWAYS_THINKS.some(pattern => pattern.test(id));
};
