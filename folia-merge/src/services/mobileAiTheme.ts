// src/services/mobileAiTheme.ts
// 手机端直接调用用户填写的 OpenAI 兼容接口生成 AI 主题。
//
// 和桌面端（electron/aiTextClient.cjs 经主进程发请求）以及网页端（/api/generate-theme 用部署方
// 的服务端 Key）不同，Android 静态包既没有桥也没有后端路由。这里在渲染进程里直接 fetch：
// 地址、Key、模型都来自用户在本机填的设置（services/mobileAiSettings.ts），默认为空。
//
// 请求体刻意保持最小公分母 —— system + user 两条消息，不发送 response_format / reasoning_effort
// 这类厂商各自实现不同的参数。主题提示词已经写死了输出 JSON 结构，解析用 aiThemePrompts 里那个
// 能吃掉代码块和前后散文的解析器，因此 OpenAI、DeepSeek、Qwen、Kimi、GLM、MiMo、腾讯云、
// Anthropic 的兼容端点以及任意自建兼容服务都能用。

import type { DualTheme } from '../types';
import { THEME_GENERATION_PROMPT_PREFIX, buildThemeSourcePrompt, parseAiThemeJsonInput } from '../utils/aiThemePrompts';
import { applyStoredAnimationIntensityToDualTheme } from './themePreferences';
import { sanitizeDualTheme } from './themeSanitizer';
import { resolveMobileAiConnection } from './mobileAiSettings';

/** 没填接口：上层据此给「目前没有 API」提示，而不是当成网络错误。 */
export class MobileAiNotConfiguredError extends Error {
    constructor() {
        super('Mobile AI API is not configured');
        this.name = 'MobileAiNotConfiguredError';
    }
}

const MOBILE_AI_TIMEOUT_MS = 120_000;

const contentTextOf = (message: unknown): string | null => {
    if (!message || typeof message !== 'object') return null;
    const candidate = message as { content?: unknown; refusal?: unknown };
    if (typeof candidate.refusal === 'string' && candidate.refusal.trim()) {
        throw new Error(`模型拒绝请求：${candidate.refusal}`);
    }
    if (typeof candidate.content === 'string') return candidate.content;
    if (Array.isArray(candidate.content)) {
        return candidate.content
            .filter(part => part && typeof part === 'object' && (part as { type?: unknown }).type === 'text')
            .map(part => String((part as { text?: unknown }).text ?? ''))
            .join('') || null;
    }
    return null;
};

const providerErrorOf = (payload: unknown): string | null => {
    if (!payload || typeof payload !== 'object') return null;
    const body = payload as { error?: unknown; message?: unknown };
    if (typeof body.error === 'string') return body.error;
    if (body.error && typeof body.error === 'object') {
        const message = (body.error as { message?: unknown }).message;
        if (typeof message === 'string') return message;
    }
    return typeof body.message === 'string' ? body.message : null;
};

export interface MobileThemeOptions {
    isPureMusic?: boolean;
    songTitle?: string;
}

export const generateMobileThemeFromLyrics = async (
    lyricsText: string,
    options: MobileThemeOptions = {},
): Promise<DualTheme> => {
    const connection = resolveMobileAiConnection();
    if (!connection.apiKey) {
        throw new MobileAiNotConfiguredError();
    }

    const snippet = lyricsText.slice(0, 2000);
    const systemPrompt = `${THEME_GENERATION_PROMPT_PREFIX}\n\nResponse MUST be raw JSON only, no markdown fences and no surrounding prose.`;
    const sourcePrompt = buildThemeSourcePrompt(snippet, Boolean(options.isPureMusic), options.songTitle);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), MOBILE_AI_TIMEOUT_MS);
    let response: Response;
    try {
        response = await fetch(connection.chatCompletionsUrl, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${connection.apiKey}`,
            },
            body: JSON.stringify({
                model: connection.model,
                messages: [
                    { role: 'system', content: systemPrompt },
                    { role: 'user', content: sourcePrompt },
                ],
                temperature: connection.temperature,
            }),
            signal: controller.signal,
        });
    } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') {
            throw new Error('AI 接口请求超时，请检查地址是否正确。');
        }
        throw new Error(`无法连接 AI 接口：${error instanceof Error ? error.message : String(error)}`);
    } finally {
        clearTimeout(timer);
    }

    if (!response.ok) {
        const raw = await response.text().catch(() => '');
        let detail = raw.slice(0, 500);
        try {
            detail = providerErrorOf(JSON.parse(raw)) || detail;
        } catch {
            // 非 JSON 响应保留原文。
        }
        throw new Error(`AI 接口返回 ${response.status}：${detail}`);
    }

    const payload = await response.json().catch(() => null) as { choices?: Array<{ message?: unknown }> } | null;
    const content = contentTextOf(payload?.choices?.[0]?.message);
    if (!content) {
        throw new Error('AI 接口没有返回内容，请换一个模型试试。');
    }

    const parsed = parseAiThemeJsonInput(content);
    const dualTheme = sanitizeDualTheme(parsed as DualTheme);
    dualTheme.light.fontStyle = 'sans';
    dualTheme.dark.fontStyle = 'sans';
    const providerLabel = connection.provider === 'gemini' ? 'Google Gemini' : connection.provider === 'custom' ? 'Custom API' : connection.provider.toUpperCase();
    dualTheme.light.provider = `${providerLabel} (Mobile)`;
    dualTheme.dark.provider = `${providerLabel} (Mobile)`;
    return applyStoredAnimationIntensityToDualTheme(dualTheme);
};
