import React, { useState } from 'react';

// src/components/modal/SpikeNoticeModal.tsx
// Android 移植版新增：首次启动的移植说明公告。
// 内容：此 APP 是由 spikego 通过 AI 协助构建移植的。确认一次后不再弹出。

const ACK_STORAGE_KEY = 'spike_notice_ack';

const SpikeNoticeModal: React.FC = () => {
    const [open, setOpen] = useState(() => (
        typeof window !== 'undefined' && localStorage.getItem(ACK_STORAGE_KEY) !== '1'
    ));

    if (!open) return null;

    const acknowledge = () => {
        localStorage.setItem(ACK_STORAGE_KEY, '1');
        setOpen(false);
    };

    return (
        <div className="fixed inset-0 z-[400] flex items-center justify-center bg-black/70 p-6"
            role="dialog" aria-modal="true" aria-label="移植公告">
            <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-zinc-900 p-6 text-zinc-100 shadow-2xl">
                <h2 className="text-base font-semibold">公告</h2>
                <p className="mt-3 text-sm leading-6 text-zinc-300">
                    此 APP 是由 spikego 通过 AI 协助构建移植的。
                </p>
                <p className="mt-2 text-xs leading-5 text-zinc-500">
                    原项目 Folia-major 版权归其作者所有，遵循 AGPL-3.0 开源。
                </p>
                <button type="button" onClick={acknowledge}
                    className="mt-5 w-full rounded-xl bg-white/90 py-2 text-sm font-semibold text-zinc-900 hover:bg-white">
                    我知道了
                </button>
            </div>
        </div>
    );
};

export default SpikeNoticeModal;
