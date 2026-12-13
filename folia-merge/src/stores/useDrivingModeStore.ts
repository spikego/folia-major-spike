import { create } from 'zustand';

// src/stores/useDrivingModeStore.ts
// 资料库的「驾驶模式」是全屏覆盖层，入口在墙面工具里，状态要跨组件传递。

type DrivingModeState = {
    open: boolean;
    setOpen: (open: boolean) => void;
};

export const useDrivingModeStore = create<DrivingModeState>((set) => ({
    open: false,
    setOpen: (open) => set({ open }),
}));
