import { rampParam } from './effectParams';
import { createReverbImpulse } from './effectSources';

// src/services/audioEffects/spatialBranch.ts
// 空间音效支路：三条并行处理腿，靠增益/参数淡入淡出切档，全程不重连节点（切换零爆音）。
//
// 1) 中置/侧置腿（M/S）：输入拆 L/R，mid=(L+R)/2 原样居中，side=(L-R)/2 经展宽增益、
//    Haas 延迟（毫秒级侧声道延迟制造房间反射感）后合回两声道——这是「空间感」的主体，
//    耳机上也明显：3D 档轻轻张开，环绕/全景声档大幅展宽并延迟。
// 2) HRTF 声像腿：双耳定位声像，环绕/全景声档用低频 LFO 驱动 positionX 缓慢绕场。
// 3) 混响腿：卷积混响，档位越高湿声越足。
// 另有一条高通空气感（high-shelf），只在全景声档抬起，模拟「上方来的高频细节」。
//
// 说明：Web Audio 没有真正的杜比解码，这里是 M/S + Haas + HRTF + 混响对「全景声听感」
// 的仿真呈现，四个档位的处理强度差异明显可闻。

export type SpatialAudioMode = 'off' | 'stereo3d' | 'surround' | 'atmos';

export const SPATIAL_AUDIO_MODES: readonly SpatialAudioMode[] = ['off', 'stereo3d', 'surround', 'atmos'];

type ModeProfile = {
    /** 干声电平。 */
    dry: number;
    /** 侧声道（立体声展开量），1 = 原样，>1 展宽。 */
    width: number;
    /** 侧声道 Haas 延迟（秒）。 */
    haasSeconds: number;
    /** HRTF 声像湿声电平。 */
    panner: number;
    /** 声像绕场：[频率 Hz, 摆幅]，null = 固定正前方。 */
    orbit: readonly [number, number] | null;
    /** 混响湿声电平。 */
    reverb: number;
    /** 空气感 high-shelf 增益（dB，6kHz 以上）。 */
    airDb: number;
};

const MODE_PROFILES: Record<SpatialAudioMode, ModeProfile> = {
    off: { dry: 1, width: 1, haasSeconds: 0, panner: 0, orbit: null, reverb: 0, airDb: 0 },
    stereo3d: { dry: 0.95, width: 1.9, haasSeconds: 0.006, panner: 0.22, orbit: null, reverb: 0.08, airDb: 0 },
    surround: { dry: 0.8, width: 2.3, haasSeconds: 0.016, panner: 0.4, orbit: [0.05, 1.5], reverb: 0.3, airDb: 0 },
    // 杜比全景声（仿真）：比环绕更宽、更慢的绕场、更长的混响尾巴和一点空气感高频。
    // Web Audio 没有杜比解码器，这里用 HRTF 声像 + Haas + 卷积混响还原「头顶与四周都有声」的听感。
    atmos: { dry: 0.72, width: 2.8, haasSeconds: 0.022, panner: 0.5, orbit: [0.04, 2.2], reverb: 0.38, airDb: 3.5 },
};

export type SpatialAudioBranch = {
    set: (mode: SpatialAudioMode) => void;
    dispose: () => void;
};

export const createSpatialBranch = (
    context: AudioContext,
    input: AudioNode,
    output: AudioNode,
): SpatialAudioBranch => {
    // ---- 腿一：中置/侧置（M/S）+ Haas 延迟 + 空气感 ----
    const dry = context.createGain();
    dry.gain.value = 1;

    // 空气感 shelf 串在干声路上，off/其他档增益 0。
    const air = context.createBiquadFilter();
    air.type = 'highshelf';
    air.frequency.value = 6000;
    air.gain.value = 0;

    // 拆 L/R。
    const splitter = context.createChannelSplitter(2);

    // mid = (L+R)/2，side = (L-R)/2。
    const midL = context.createGain();
    midL.gain.value = 0.5;
    const midR = context.createGain();
    midR.gain.value = 0.5;
    const sideL = context.createGain();
    sideL.gain.value = 0.5;
    const sideR = context.createGain();
    sideR.gain.value = -0.5;

    // 侧声道加工：展宽增益 → Haas 延迟 → 去右路前翻相。
    const sideWidth = context.createGain();
    sideWidth.gain.value = 1;
    const sideDelay = context.createDelay(0.1);
    sideDelay.delayTime.value = 0;
    const sideInvert = context.createGain();
    sideInvert.gain.value = -1;

    const merger = context.createChannelMerger(2);
    // L' = mid + side'，R' = mid - side'。
    midL.connect(merger, 0, 0);
    midR.connect(merger, 0, 1);
    sideDelay.connect(merger, 0, 0);
    sideDelay.connect(sideInvert);
    sideInvert.connect(merger, 0, 1);

    input.connect(splitter);
    splitter.connect(midL, 0);
    splitter.connect(midR, 1);
    splitter.connect(sideL, 0);
    splitter.connect(sideR, 1);
    sideL.connect(sideWidth);
    sideR.connect(sideWidth);
    sideWidth.connect(sideDelay);

    // 干声路 = M/S 合成（中性档正好重建原声），再过空气感 shelf 出去。
    merger.connect(dry);
    dry.connect(air);
    air.connect(output);

    // ---- 腿二：HRTF 声像 ----
    const panner = context.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = 1;
    panner.positionX.value = 0;
    panner.positionY.value = 0;
    panner.positionZ.value = -0.6;

    const pannerWet = context.createGain();
    pannerWet.gain.value = 0;

    input.connect(panner);
    panner.connect(pannerWet);
    pannerWet.connect(output);

    const orbit = context.createOscillator();
    orbit.frequency.value = 0.05;
    const orbitDepth = context.createGain();
    orbitDepth.gain.value = 0;
    orbit.connect(orbitDepth);
    orbitDepth.connect(panner.positionX);
    orbit.start();

    // ---- 腿三：卷积混响 ----
    const convolver = context.createConvolver();
    convolver.normalize = true;
    convolver.buffer = createReverbImpulse(context, 2.2, 3);

    const reverbWet = context.createGain();
    reverbWet.gain.value = 0;

    input.connect(convolver);
    convolver.connect(reverbWet);
    reverbWet.connect(output);

    let lastMode: SpatialAudioMode | null = null;

    const set = (mode: SpatialAudioMode) => {
        if (mode === lastMode) return;
        lastMode = mode;
        const p = MODE_PROFILES[mode] ?? MODE_PROFILES.off;

        rampParam(context, dry.gain, p.dry, 0.25);
        rampParam(context, sideWidth.gain, p.width, 0.25);
        rampParam(context, sideDelay.delayTime, p.haasSeconds, 0.25);
        rampParam(context, pannerWet.gain, p.panner, 0.25);
        rampParam(context, reverbWet.gain, p.reverb, 0.25);
        rampParam(context, air.gain, p.airDb, 0.4);

        if (p.orbit) {
            const [rate, depth] = p.orbit;
            orbit.frequency.value = rate;
            rampParam(context, orbitDepth.gain, depth, 0.6);
            rampParam(context, panner.positionZ, -0.6, 0.6);
        } else {
            rampParam(context, orbitDepth.gain, 0, 0.6);
            rampParam(context, panner.positionX, 0, 0.6);
            rampParam(context, panner.positionZ, -0.6, 0.6);
        }
    };

    return {
        set,
        dispose: () => {
            try { orbit.stop(); } catch { /* already stopped */ }
            input.disconnect(splitter);
            input.disconnect(panner);
            input.disconnect(convolver);
            air.disconnect();
            merger.disconnect();
            panner.disconnect();
            pannerWet.disconnect();
            convolver.disconnect();
            reverbWet.disconnect();
        },
    };
};
