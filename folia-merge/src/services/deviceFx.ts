import { useDeviceFxStore } from '../stores/useDeviceFxStore';
import { setNativeTorch, setNativeShakeDetection, vibrateToLevel } from '../platform/foliaNative';

// src/services/deviceFx.ts
// 安卓壳的三个设备小开关的执行层：摇一摇是事件，振动和手电筒是「响度泵」。
//
// 泵的原理：从播放图的总分析节点上按 ~20Hz 读响度，振动按幅度给马达一次短震，
// 手电筒走滞回阈值（亮起要 >0.5，熄灭要 <0.32）——没有滞回的话灯光会在阈值附近
// 疯狂闪烁，看起来像坏了。两个开关都关掉（或没有分析节点）时泵自停。

/** 泵的周期（毫秒）。20Hz 足够「跟得上节奏」，再快马达也感受不出来。 */
const PUMP_INTERVAL_MS = 50;

/** 手电筒亮起 / 熄灭阈值（归一化响度）。 */
const TORCH_ON_LEVEL = 0.5;
const TORCH_OFF_LEVEL = 0.32;

/** 响度归一化的参考：RMS 到 1 的映射压一点，免得只有重低音才亮灯。 */
const LEVEL_SCALE = 1.6;

let pumpTimer: ReturnType<typeof setInterval> | null = null;
let torchOn = false;
/** 上一帧响度（简单一阶平滑，读数不会一跳一跳的）。 */
let smoothedLevel = 0;

const readLevel = (analyser: AnalyserNode | null): number => {
    if (!analyser) return 0;
    try {
        const size = Math.min(analyser.fftSize, 1024);
        const samples = new Float32Array(size);
        analyser.getFloatTimeDomainData(samples);
        let sum = 0;
        for (let index = 0; index < size; index += 1) {
            sum += samples[index] * samples[index];
        }
        const rms = Math.sqrt(sum / size) * LEVEL_SCALE;
        const clamped = Math.min(1, rms);
        // 上行快（跟节奏）、下行慢（不闪）。
        smoothedLevel = clamped > smoothedLevel
            ? smoothedLevel + (clamped - smoothedLevel) * 0.65
            : smoothedLevel + (clamped - smoothedLevel) * 0.3;
        return smoothedLevel;
    } catch {
        return 0;
    }
};

const pumpTick = (analyser: AnalyserNode | null): void => {
    const state = useDeviceFxStore.getState();
    const wantVibration = state.beatVibration;
    const wantTorch = state.torchRhythm;
    if (!wantVibration && !wantTorch) {
        stopDeviceFxPump();
        return;
    }
    const level = readLevel(analyser);
    if (wantVibration) void vibrateToLevel(Math.round(level * 100) / 100);
    if (wantTorch) {
        // 滞回：亮起要过上线，熄灭要破下线，中间地带保持原样。
        const next = torchOn ? level < TORCH_OFF_LEVEL : level > TORCH_ON_LEVEL;
        if (next !== torchOn) {
            torchOn = next;
            void setNativeTorch(next);
        }
    }
};

/** 泵只在有人要时才跑：振动或手电筒至少一个开着、且给了分析节点。 */
export const noteDeviceFxAnalyser = (analyser: AnalyserNode | null): void => {
    const state = useDeviceFxStore.getState();
    if (!state.beatVibration && !state.torchRhythm) return;
    if (pumpTimer || !analyser) return;
    pumpTimer = setInterval(() => pumpTick(analyser), PUMP_INTERVAL_MS);
};

export const stopDeviceFxPump = (): void => {
    if (pumpTimer) {
        clearInterval(pumpTimer);
        pumpTimer = null;
    }
    if (torchOn) {
        torchOn = false;
        void setNativeTorch(false);
    }
    void vibrateToLevel(0);
};

/** 开关翻转时对齐原生侧：振动/手电筒的泵自会启停，摇一摇要明确下发。 */
export const syncDeviceFxToNative = (): void => {
    const state = useDeviceFxStore.getState();
    void setNativeShakeDetection(state.shakeRadio);
    if (!state.beatVibration && !state.torchRhythm) {
        stopDeviceFxPump();
    }
};

/** 摇一摇事件（原生推来）的监听登记。App 装配层用它挂「随机放一首电台歌」。 */
export const onNativeShake = (handler: () => void): (() => void) => {
    const listener = () => handler();
    window.addEventListener('folia-native-shake', listener);
    return () => window.removeEventListener('folia-native-shake', listener);
};
