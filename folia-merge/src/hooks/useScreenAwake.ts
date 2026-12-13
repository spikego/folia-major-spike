import React, { useEffect } from 'react';
import { isAwakeActive, useScreenAwakeStore } from '../stores/useScreenAwakeStore';

// src/hooks/useScreenAwake.ts
// 把常亮开关、时长和到期时间折成一个布尔，只在翻转时过桥（原生 setScreenAwake）。
// 每 30 秒自查一次到期；重启后仍在有效期内的会照常续上。

type FoliaNativePlugin = {
    setScreenAwake?: (options: { enabled: boolean }) => Promise<unknown>;
};

const isAndroidNativeRuntime = (): boolean => (
    typeof window !== 'undefined'
    && (window as unknown as { Capacitor?: { getPlatform?: () => string } }).Capacitor?.getPlatform?.() === 'android'
);

const getPlugin = (): FoliaNativePlugin | null => (
    (window as unknown as { Capacitor?: { Plugins?: Record<string, unknown> } })
        .Capacitor?.Plugins?.FoliaNative as FoliaNativePlugin | null ?? null
);

export const useScreenAwake = (): void => {
    const snapshot = useScreenAwakeStore();
    const expireIfDue = useScreenAwakeStore(state => state.expireIfDue);

    // 到期自查：常亮开着但过了时长，把开关合上（下面 effect 会把旗子摘掉）。
    useEffect(() => {
        const timer = window.setInterval(() => {
            expireIfDue(Date.now());
        }, 30_000);
        expireIfDue(Date.now());
        return () => window.clearInterval(timer);
    }, [expireIfDue]);

    const awake = isAndroidNativeRuntime() && isAwakeActive(snapshot, Date.now());

    useEffect(() => {
        if (!isAndroidNativeRuntime()) return;
        const plugin = getPlugin();
        if (!plugin?.setScreenAwake) return;
        void plugin.setScreenAwake({ enabled: awake }).catch(() => undefined);
        // 卸载时交还熄屏，别把屏幕钉死在后台。
        return () => {
            if (awake) void plugin.setScreenAwake?.({ enabled: false }).catch(() => undefined);
        };
    }, [awake]);
};

export default useScreenAwake;
