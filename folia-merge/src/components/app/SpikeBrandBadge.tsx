import React from 'react';

// src/components/app/SpikeBrandBadge.tsx
// Android 移植版新增：主界面右上角的移植版品牌角标（Folia + 白色圆角 spike+ 小框）。
// pointer-events-none：纯展示，不挡住角落里原有的按钮。

const SpikeBrandBadge: React.FC = () => (
    <div className="pointer-events-none fixed right-16 top-2 z-[70] flex flex-col items-end gap-1 select-none">
        <span className="text-sm font-semibold leading-5 text-white/90"
            style={{ textShadow: '0 1px 6px rgba(0,0,0,0.85)' }}>Folia</span>
        <span className="rounded-lg bg-white px-2 py-0.5 text-[10px] font-bold leading-4 text-zinc-900 shadow-md">spike+</span>
    </div>
);

export default SpikeBrandBadge;
