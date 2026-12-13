import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMotionValueEvent, type MotionValue } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { Car, Heart, Music2, Pause, Play, SkipBack, SkipForward, X } from 'lucide-react';
import type { SongResult } from '../../types';
import { setLandscapeMode } from '../../platform/foliaNative';

// src/components/driving/DrivingModeOverlay.tsx
// 资料库的「驾驶模式」：横屏优先、超大触控区的播放面板。
//
// 它是覆盖层而不是一个独立路由：驾驶中要的是「一眼看到当前歌、一摸就按对」，
// 不希望切换页面把播放器、队列、进度都重建一遍。所以状态仍由 App 的播放器提供，
// 这里只负责把按钮做大、把横屏排开，并在打开期间把手机锁到横屏。

const formatTime = (value: number): string => {
    if (!Number.isFinite(value) || value <= 0) return '00:00';
    const minutes = Math.floor(value / 60);
    const seconds = Math.floor(value % 60);
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
};

type DrivingModeOverlayProps = {
    song: SongResult | null;
    coverUrl: string | null;
    isPlaying: boolean;
    duration: number;
    currentTime: MotionValue<number>;
    isLiked: boolean;
    canLike: boolean;
    onTogglePlay: () => void;
    onNext: () => void;
    onPrev: () => void;
    onSeek: (time: number) => void;
    onToggleLike: () => void;
    onClose: () => void;
};

const DrivingModeOverlay: React.FC<DrivingModeOverlayProps> = ({
    song,
    coverUrl,
    isPlaying,
    duration,
    currentTime,
    isLiked,
    canLike,
    onTogglePlay,
    onNext,
    onPrev,
    onSeek,
    onToggleLike,
    onClose,
}) => {
    const { t } = useTranslation();
    const [displayTime, setDisplayTime] = useState(() => currentTime.get());
    const [scrubTime, setScrubTime] = useState<number | null>(null);

    // 打开期间锁横屏，退出把方向交回系统。
    useEffect(() => {
        void setLandscapeMode(true);
        return () => { void setLandscapeMode(false); };
    }, []);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [onClose]);

    useMotionValueEvent(currentTime, 'change', (value) => {
        if (scrubTime === null) setDisplayTime(value);
    });

    useEffect(() => {
        setDisplayTime(currentTime.get());
        setScrubTime(null);
    }, [currentTime, song?.id]);

    const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
    const rawTime = scrubTime ?? displayTime;
    const shownTime = safeDuration > 0 ? Math.min(rawTime, safeDuration) : rawTime;
    const progress = safeDuration > 0 ? Math.min(100, Math.max(0, (shownTime / safeDuration) * 100)) : 0;

    const artistName = useMemo(
        () => (song?.artists ?? []).map((artist) => artist?.name).filter(Boolean).join(' / '),
        [song],
    );

    const commitSeek = () => {
        if (scrubTime === null) return;
        onSeek(scrubTime);
        setScrubTime(null);
    };

    const nudge = (delta: number) => {
        if (safeDuration <= 0) return;
        const next = Math.min(safeDuration, Math.max(0, (scrubTime ?? currentTime.get()) + delta));
        onSeek(next);
        setScrubTime(null);
        setDisplayTime(next);
    };

    return createPortal(
        <div
            className="fixed inset-0 z-[2600] flex flex-col overflow-hidden bg-[#08090b] text-white select-none"
            style={{
                paddingTop: 'env(safe-area-inset-top, 0px)',
                paddingBottom: 'env(safe-area-inset-bottom, 0px)',
            }}
            role="dialog"
            aria-modal="true"
            aria-label={t('drivingMode.title')}
        >
            <header className="flex items-center justify-between px-5 py-4 landscape:px-8">
                <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.28em] text-white/45">
                    <Car size={16} />
                    {t('drivingMode.title')}
                </div>
                <div className="flex items-center gap-2">
                    {canLike && (
                        <button
                            type="button"
                            onClick={onToggleLike}
                            aria-label={isLiked ? t('drivingMode.unlike') : t('drivingMode.like')}
                            aria-pressed={isLiked}
                            className={`flex h-12 w-12 items-center justify-center rounded-full transition active:scale-95 ${
                                isLiked ? 'bg-rose-500/20 text-rose-400' : 'bg-white/5 text-white/60'
                            }`}
                        >
                            <Heart size={22} fill={isLiked ? 'currentColor' : 'none'} />
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label={t('drivingMode.exit')}
                        className="flex h-12 w-12 items-center justify-center rounded-full bg-white/5 text-white/70 transition active:scale-95"
                    >
                        <X size={22} />
                    </button>
                </div>
            </header>

            <div className="flex min-h-0 flex-1 items-center justify-center px-5 pb-5 landscape:px-10 landscape:pb-8">
                <div className="flex w-full max-w-5xl flex-col items-center gap-5 landscape:max-w-6xl landscape:flex-row landscape:gap-12">
                    <div className="relative aspect-square w-[min(54vw,34vh)] shrink-0 overflow-hidden rounded-[26px] bg-white/[0.06] shadow-[0_24px_80px_rgba(0,0,0,0.55)] landscape:w-[min(34vw,58vh)]">
                        {coverUrl ? (
                            <img
                                src={coverUrl}
                                alt=""
                                className="h-full w-full object-cover"
                                draggable={false}
                            />
                        ) : (
                            <div className="flex h-full w-full items-center justify-center text-white/20">
                                <Music2 size={64} />
                            </div>
                        )}
                    </div>

                    <div className="flex w-full min-w-0 flex-1 flex-col gap-5">
                        <div className="min-w-0 text-center landscape:text-left">
                            <h2 className="line-clamp-2 text-2xl font-semibold leading-tight landscape:text-4xl">
                                {song?.name || t('drivingMode.noSong')}
                            </h2>
                            <p className="mt-2 truncate text-sm text-white/50 landscape:text-base">
                                {artistName || (song ? 'Suno' : t('drivingMode.hint'))}
                            </p>
                        </div>

                        <div>
                            <input
                                type="range"
                                min={0}
                                max={safeDuration || 1}
                                step={1}
                                value={safeDuration > 0 ? shownTime : 0}
                                disabled={safeDuration <= 0}
                                onChange={(event) => {
                                    const value = Number(event.currentTarget.value);
                                    setScrubTime(value);
                                    setDisplayTime(value);
                                }}
                                onPointerUp={commitSeek}
                                onTouchEnd={commitSeek}
                                onKeyUp={commitSeek}
                                onBlur={commitSeek}
                                aria-label={t('drivingMode.seek')}
                                className="h-2 w-full cursor-pointer appearance-none rounded-full bg-white/15 accent-white disabled:cursor-default disabled:opacity-40"
                                style={{
                                    background: `linear-gradient(to right, rgba(255,255,255,0.9) ${progress}%, rgba(255,255,255,0.15) ${progress}%)`,
                                }}
                            />
                            <div className="mt-2 flex justify-between text-xs tabular-nums text-white/45 landscape:text-sm">
                                <span>{formatTime(shownTime)}</span>
                                <span>{formatTime(safeDuration)}</span>
                            </div>
                        </div>

                        <div className="flex items-center justify-center gap-4 landscape:justify-start landscape:gap-6">
                            <button
                                type="button"
                                onClick={onPrev}
                                aria-label={t('drivingMode.prev')}
                                className="flex h-16 w-16 items-center justify-center rounded-full bg-white/[0.08] text-white/85 transition active:scale-95 landscape:h-20 landscape:w-20"
                            >
                                <SkipBack size={30} fill="currentColor" />
                            </button>

                            <button
                                type="button"
                                onClick={() => nudge(-15)}
                                aria-label={t('drivingMode.back15')}
                                className="flex h-14 w-14 items-center justify-center rounded-full bg-white/[0.05] text-xs font-semibold text-white/60 transition active:scale-95 landscape:h-16 landscape:w-16 landscape:text-sm"
                            >
                                -15s
                            </button>

                            <button
                                type="button"
                                onClick={onTogglePlay}
                                aria-label={isPlaying ? t('drivingMode.pause') : t('drivingMode.play')}
                                className="flex h-24 w-24 items-center justify-center rounded-full bg-white text-black shadow-[0_16px_50px_rgba(255,255,255,0.18)] transition active:scale-95 landscape:h-28 landscape:w-28"
                            >
                                {isPlaying ? <Pause size={42} fill="currentColor" /> : <Play size={42} fill="currentColor" className="ml-1" />}
                            </button>

                            <button
                                type="button"
                                onClick={() => nudge(15)}
                                aria-label={t('drivingMode.forward15')}
                                className="flex h-14 w-14 items-center justify-center rounded-full bg-white/[0.05] text-xs font-semibold text-white/60 transition active:scale-95 landscape:h-16 landscape:w-16 landscape:text-sm"
                            >
                                +15s
                            </button>

                            <button
                                type="button"
                                onClick={onNext}
                                aria-label={t('drivingMode.next')}
                                className="flex h-16 w-16 items-center justify-center rounded-full bg-white/[0.08] text-white/85 transition active:scale-95 landscape:h-20 landscape:w-20"
                            >
                                <SkipForward size={30} fill="currentColor" />
                            </button>
                        </div>

                        <p className="text-center text-[11px] leading-relaxed text-white/30 landscape:text-left landscape:text-xs">
                            {t('drivingMode.hint')}
                        </p>
                    </div>
                </div>
            </div>
        </div>,
        document.body,
    );
};

export default DrivingModeOverlay;
