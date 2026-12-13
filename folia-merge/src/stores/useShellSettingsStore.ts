import { create } from 'zustand';
import { isAndroidAppShell } from '../platform/runtime';

export type FoliaUiDensity = 'compact' | 'standard' | 'large';

const STORAGE_KEY = 'folia.shell.settings.v1';

const DENSITY_FONT_PX: Record<FoliaUiDensity, number> = {
    compact: 15,
    standard: 16,
    large: 18,
};

interface PersistedShellSettings {
    uiDensity: FoliaUiDensity;
    aiThemeLocalMode: boolean;
    showPlatformLogos: boolean;
    playHistoryEnabled: boolean;
}

interface ShellSettingsState extends PersistedShellSettings {
    setUiDensity: (density: FoliaUiDensity) => void;
    setAiThemeLocalMode: (enabled: boolean) => void;
    setShowPlatformLogos: (enabled: boolean) => void;
    setPlayHistoryEnabled: (enabled: boolean) => void;
}

function readPersisted(): Partial<PersistedShellSettings> {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw) as Partial<PersistedShellSettings>;
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
}

const persisted = readPersisted();

/** 安卓壳默认开启「AI 主题本地化」：没有 /api/generate-theme 也不该因联网失败闪退。 */
const defaultAiThemeLocalMode = isAndroidAppShell();

function persist(state: PersistedShellSettings) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
            uiDensity: state.uiDensity,
            aiThemeLocalMode: state.aiThemeLocalMode,
            showPlatformLogos: state.showPlatformLogos,
            playHistoryEnabled: state.playHistoryEnabled,
        }));
    } catch {
        // localStorage 被禁用时静默降级，设置只在本次会话生效。
    }
}

/**
 * 把设置落到 DOM：
 * - 界面密度：直接改 html 字号。Tailwind v4 的间距/字号都是 rem，字号一变整套 UI 等比缩放，
 *   比 zoom 安全，也不会让 position: fixed 的浮层错位。
 */
function applyToDom(state: PersistedShellSettings) {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    root.setAttribute('data-folia-density', state.uiDensity);
    root.style.fontSize = `${DENSITY_FONT_PX[state.uiDensity]}px`;
}

export function applyShellSettingsNow() {
    applyToDom(useShellSettingsStore.getState());
}

export const useShellSettingsStore = create<ShellSettingsState>((set, get) => {
    const initial: PersistedShellSettings = {
        uiDensity: persisted.uiDensity === 'compact' || persisted.uiDensity === 'large'
            ? persisted.uiDensity
            : 'standard',
        aiThemeLocalMode: typeof persisted.aiThemeLocalMode === 'boolean'
            ? persisted.aiThemeLocalMode
            : defaultAiThemeLocalMode,
        showPlatformLogos: persisted.showPlatformLogos === true,
        playHistoryEnabled: persisted.playHistoryEnabled !== false,
    };
    applyToDom(initial);

    const commit = (patch: Partial<PersistedShellSettings>) => {
        set(patch);
        const next = get();
        persist(next);
        applyToDom(next);
    };

    return {
        ...initial,
        setUiDensity: (uiDensity) => commit({ uiDensity }),
        setAiThemeLocalMode: (aiThemeLocalMode) => commit({ aiThemeLocalMode }),
        setShowPlatformLogos: (showPlatformLogos) => commit({ showPlatformLogos }),
        setPlayHistoryEnabled: (playHistoryEnabled) => commit({ playHistoryEnabled }),
    };
});
