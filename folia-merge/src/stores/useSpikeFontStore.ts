// src/stores/useSpikeFontStore.ts
// Android 移植版：界面字体统一设置。
// 通过覆盖全局字体变量与 body 字体生效；歌词等有意的衬线样式不受影响。
// 设备上没有的字体浏览器会自动回退到系统默认，选项保持全量列出。

import { create } from 'zustand';

const STORAGE_KEY = 'spike_font_family';
const STYLE_ELEMENT_ID = 'spike-font-override';

export const SPIKE_FONT_STACKS = {
    system: '',
    // 专有/厂商字体设备优先；设备上没有就回退系统默认，选项保持全量列出。
    // 'Folia *' 是壳打包内置的字体（见 index.css），设备上没有对应字体时也能生效。
    yahei: '"Microsoft YaHei", "Microsoft YaHei UI"',
    notoSansSc: '"Folia Noto Sans SC", "Noto Sans SC", "Source Han Sans SC", "Google Sans"',
    notoSerifSc: '"Folia Noto Serif SC", "Noto Serif SC", "Source Han Serif SC", serif',
    harmonySans: '"HarmonyOS Sans SC", "HarmonyOS Sans", "HarmonyOS Sans CN"',
    miSans: '"MiSans", "MiSans VF"',
    oppoSans: '"OPPOSans", "OPPO Sans"',
    vivoSans: '"vivo Sans"',
    roboto: 'Roboto',
    songti: '"Folia Noto Serif SC", "Noto Serif CJK SC", "Songti SC", SimSun, "Source Han Serif SC", serif',
    kaiti: '"Folia Kaiti", "Kaiti SC", STKaiti, KaiTi, serif',
    heiti: 'SimHei, "Noto Sans CJK SC", sans-serif',
    dengxian: 'DengXian, sans-serif',
} as const;

export type SpikeFont = keyof typeof SPIKE_FONT_STACKS;

export const SPIKE_FONT_IDS = Object.keys(SPIKE_FONT_STACKS) as SpikeFont[];

const readStoredFont = (): SpikeFont => {
    if (typeof window === 'undefined') return 'system';
    const saved = localStorage.getItem(STORAGE_KEY) || '';
    return (SPIKE_FONT_IDS as string[]).includes(saved) ? saved as SpikeFont : 'system';
};

const applyFontStyle = (font: SpikeFont) => {
    if (typeof document === 'undefined') return;
    let tag = document.getElementById(STYLE_ELEMENT_ID) as HTMLStyleElement | null;
    const stack = SPIKE_FONT_STACKS[font];
    if (!stack) {
        tag?.remove();
        return;
    }
    if (!tag) {
        tag = document.createElement('style');
        tag.id = STYLE_ELEMENT_ID;
        document.head.appendChild(tag);
    }
    tag.textContent = [
        `:root { --font-cjk-sans: ${stack} !important; --font-sans: ${stack}, sans-serif !important; }`,
        `body, button, input, select, textarea { font-family: ${stack}, var(--font-cjk-sans), sans-serif !important; }`,
    ].join('\n');
};

type SpikeFontState = {
    font: SpikeFont;
    setSpikeFont: (font: SpikeFont) => void;
};

export const useSpikeFontStore = create<SpikeFontState>((set) => ({
    font: readStoredFont(),
    setSpikeFont: (font) => {
        if (typeof window !== 'undefined') localStorage.setItem(STORAGE_KEY, font);
        applyFontStyle(font);
        set({ font });
    },
}));

// 模块加载即应用一次已保存的选择，启动时无需等设置页。
applyFontStyle(readStoredFont());
