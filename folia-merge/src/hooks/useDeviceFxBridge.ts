import { useEffect, type MutableRefObject } from 'react';
import type { SongResult } from '../types';
import { omni } from '../services/onlineMusic/omni';
import { getPersonalFmRequestOptions } from '../stores/usePersonalFmModeStore';
import { useDeviceFxStore } from '../stores/useDeviceFxStore';
import { noteDeviceFxAnalyser, onNativeShake, syncDeviceFxToNative } from '../services/deviceFx';

// src/hooks/useDeviceFxBridge.ts
// 安卓壳的「摇一摇电台」接的不是点击是事件：原生加速度计检测到摇一摇，
// 推一个 `folia-native-shake` 过来，这里从电台里随机挑一首直接放。
// 振动 / 手电筒的响度泵在 services/deviceFx，这个 hook 负责把总分析节点喂给它。

type DeviceFxBridgeParams = {
    analyserRef: MutableRefObject<AnalyserNode | null>;
    playSong: (song: SongResult, queue?: SongResult[], isFmCall?: boolean) => Promise<void>;
};

export const useDeviceFxBridge = ({ analyserRef, playSong }: DeviceFxBridgeParams): void => {
    useEffect(() => {
        // 重启后把存下来的开关对齐到原生（摇一摇的监听在原生侧，必须重新下发）。
        syncDeviceFxToNative();

        let shakeInFlight = false;
        const handleShake = async () => {
            const state = useDeviceFxStore.getState();
            if (!state.shakeRadio || shakeInFlight) return;
            // 暂停中摇一摇也照放：摇一摇本身就是「给我来首歌」的动作。
            shakeInFlight = true;
            try {
                const batch = await omni.getPersonalFm(getPersonalFmRequestOptions());
                const songs: SongResult[] = Array.isArray(batch)
                    ? batch
                    : Array.isArray((batch as { data?: SongResult[] })?.data)
                        ? (batch as { data: SongResult[] }).data
                        : [];
                if (songs.length === 0) return;
                const pick = songs[Math.floor(Math.random() * songs.length)];
                if (!pick) return;
                await playSong(pick, songs, true);
            } catch (error) {
                // 电台没取到歌（没登录 / 网络断了）：安静地算了，摇一摇不该弹错误。
                console.warn('[DeviceFx] shake radio fetch failed', error);
            } finally {
                // 1.5s 内的连摇只算一次，防止摇个不停把电台打爆。
                window.setTimeout(() => { shakeInFlight = false; }, 1500);
            }
        };
        const offShake = onNativeShake(() => { void handleShake(); });

        // 泵的自愈：分析节点是播放开始后才建起来的，这里只管在开关开着时定期投喂，
        // deviceFx.noteDeviceFxAnalyser 自己会去重（泵已在跑或节点没好时都是空操作）。
        const keeper = window.setInterval(() => {
            const state = useDeviceFxStore.getState();
            if (state.beatVibration || state.torchRhythm) {
                if (!analyserRef.current) {
                    // 排障用：开关开着却一直没信号，多半是分析节点还没建（没在网页路线放过歌）。
                    console.info('[DeviceFx] toggles on but analyser not ready yet');
                    return;
                }
                noteDeviceFxAnalyser(analyserRef.current);
            }
        }, 1000);

        return () => {
            offShake();
            window.clearInterval(keeper);
        };
        // 装配层一次性挂载；playSong 与 analyserRef 都是稳定引用。
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
};
