import { create } from 'zustand';
import { SPATIAL_AUDIO_MODES, type SpatialAudioMode } from '../services/audioEffects/spatialBranch';

// src/stores/useSpatialAudioStore.ts
// 空间音效的档位（关 / 3D 立体声 / 环绕声），持久化到 localStorage。
// 音频支路（spatialBranch）只认档位，不碰 React；这里只存档和分发。
// 存档按 SPATIAL_AUDIO_MODES 白名单校验：删档（如杜比全景声）后旧存档自动回落为关。

const STORAGE_KEY = 'folia_spatial_audio';

type SpatialAudioState = {
    mode: SpatialAudioMode;
    setMode: (mode: SpatialAudioMode) => void;
};

const readStored = (): SpatialAudioMode => {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw && (SPATIAL_AUDIO_MODES as readonly string[]).includes(raw)) {
            return raw as SpatialAudioMode;
        }
    } catch { /* 忽略，按默认关 */ }
    return 'off';
};

export const useSpatialAudioStore = create<SpatialAudioState>(set => ({
    mode: readStored(),
    setMode: (mode) => {
        try { localStorage.setItem(STORAGE_KEY, mode); } catch { /* 忽略 */ }
        set({ mode });
    },
}));
