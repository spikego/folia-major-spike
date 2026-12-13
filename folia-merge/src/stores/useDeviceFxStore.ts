import { create } from 'zustand';

// src/stores/useDeviceFxStore.ts
// 安卓壳的三个设备小开关：摇一摇电台、音幅振动、闪光灯律动。全部默认关闭。
//
// 与常亮（useScreenAwakeStore）同一个套路：开关状态存这里、持久化到 localStorage，
// 原生那半只执行不判断。振动的幅度和手电筒的节奏由 deviceFx 的泵实时喂；
// 摇一摇是事件流（原生推 `folia-native-shake`），开与关在 setNativeShakeDetection 里同步。

const STORAGE_KEY = 'folia_device_fx';

export type DeviceFxState = {
    /** 摇一摇：从电台里随机放一首歌。 */
    shakeRadio: boolean;
    /** 音幅振动：马达跟着音乐响度走。 */
    beatVibration: boolean;
    /** 闪光灯律动：手电筒跟着音乐响度走。 */
    torchRhythm: boolean;
    setShakeRadio: (enabled: boolean) => void;
    setBeatVibration: (enabled: boolean) => void;
    setTorchRhythm: (enabled: boolean) => void;
};

const readStored = (): Pick<DeviceFxState, 'shakeRadio' | 'beatVibration' | 'torchRhythm'> => {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw) as Partial<DeviceFxState>;
            return {
                shakeRadio: parsed.shakeRadio === true,
                beatVibration: parsed.beatVibration === true,
                torchRhythm: parsed.torchRhythm === true,
            };
        }
    } catch { /* 存不进去就按默认 */ }
    return { shakeRadio: false, beatVibration: false, torchRhythm: false };
};

const writeStored = (state: Pick<DeviceFxState, 'shakeRadio' | 'beatVibration' | 'torchRhythm'>): void => {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
            shakeRadio: state.shakeRadio,
            beatVibration: state.beatVibration,
            torchRhythm: state.torchRhythm,
        }));
    } catch { /* 忽略 */ }
};

export const useDeviceFxStore = create<DeviceFxState>((set, get) => ({
    ...readStored(),
    setShakeRadio: (enabled) => {
        writeStored({ ...get(), shakeRadio: enabled });
        set({ shakeRadio: enabled });
    },
    setBeatVibration: (enabled) => {
        writeStored({ ...get(), beatVibration: enabled });
        set({ beatVibration: enabled });
    },
    setTorchRhythm: (enabled) => {
        writeStored({ ...get(), torchRhythm: enabled });
        set({ torchRhythm: enabled });
    },
}));
