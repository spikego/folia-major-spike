import { create } from 'zustand';

// src/stores/useScreenAwakeStore.ts
// 安卓壳的「保持屏幕常亮」。原生只有一个窗口旗子（FLAG_KEEP_SCREEN_ON），开与关、
// 什么时候关（时长到期）都由这里算好，经原生桥 setScreenAwake 下发一个布尔。
//
// 时长语义：打开开关那刻起算，到期自动交还熄屏；「一直」不限时。
// 状态持久化（localStorage），重启后仍在有效期内的会照常续上。

export const SCREEN_AWAKE_MINUTES = [0, 5, 15, 30, 60] as const; // 0 = 一直

const STORAGE_KEY = 'folia_screen_awake';

export type ScreenAwakeSnapshot = {
    enabled: boolean;
    /** 0 表示不限时，其余为打开后保持常亮的分钟数。 */
    minutes: number;
    /** 打开时刻的绝对时间戳（minutes > 0 时才有意义）。 */
    since: number;
};

type ScreenAwakeState = ScreenAwakeSnapshot & {
    setEnabled: (enabled: boolean) => void;
    setMinutes: (minutes: number) => void;
    /** 到期自查：过期就把开关合上（由 useScreenAwake 的定时器驱动）。 */
    expireIfDue: (now: number) => boolean;
};

const readStored = (): ScreenAwakeSnapshot => {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw) as Partial<ScreenAwakeSnapshot>;
            if (typeof parsed.enabled === 'boolean' && typeof parsed.minutes === 'number') {
                return {
                    enabled: parsed.enabled,
                    minutes: Math.max(0, Math.round(parsed.minutes)),
                    since: typeof parsed.since === 'number' ? parsed.since : 0,
                };
            }
        }
    } catch { /* 存不进去就按默认 */ }
    return { enabled: false, minutes: 0, since: 0 };
};

const writeStored = (snapshot: ScreenAwakeSnapshot): void => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot)); } catch { /* 忽略 */ }
};

/** 是否仍在有效期内（minutes=0 一直有效）。 */
export const isAwakeActive = (snapshot: ScreenAwakeSnapshot, now: number): boolean => {
    if (!snapshot.enabled) return false;
    if (snapshot.minutes === 0) return true;
    return now - snapshot.since < snapshot.minutes * 60_000;
};

export const useScreenAwakeStore = create<ScreenAwakeState>((set, get) => ({
    ...readStored(),
    setEnabled: (enabled) => {
        const { minutes } = get();
        const next: ScreenAwakeSnapshot = { enabled, minutes, since: enabled ? Date.now() : 0 };
        writeStored(next);
        set(next);
    },
    setMinutes: (minutes) => {
        const state = get();
        // 改时长视作重新起算，避免改完立刻到期。
        const next: ScreenAwakeSnapshot = { enabled: state.enabled, minutes, since: state.enabled ? Date.now() : 0 };
        writeStored(next);
        set(next);
    },
    expireIfDue: (now) => {
        const state = get();
        if (state.enabled && !isAwakeActive(state, now)) {
            const next: ScreenAwakeSnapshot = { enabled: false, minutes: state.minutes, since: 0 };
            writeStored(next);
            set(next);
            return true;
        }
        return false;
    },
}));
