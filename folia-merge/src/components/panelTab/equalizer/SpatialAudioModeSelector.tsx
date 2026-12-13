import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AudioLines, Orbit, Sparkles, Waves } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { SPATIAL_AUDIO_MODES, type SpatialAudioMode } from '../../../services/audioEffects/spatialBranch';
import { useSpatialAudioStore } from '../../../stores/useSpatialAudioStore';

// src/components/panelTab/equalizer/SpatialAudioModeSelector.tsx
// 音效的四档切换控件：滑块用弹簧跟随（非线性），选中图标带弹跳与旋转，
// 开启空间档后整条控件外圈有呼吸光晕，档位之间的过渡全部交给 spring，不做匀速直线。

const MODE_ICONS: Record<SpatialAudioMode, typeof Waves> = {
    off: Waves,
    stereo3d: AudioLines,
    surround: Orbit,
    atmos: Sparkles,
};

// 弹簧参数故意调得偏「弹」：切换时滑块带一点过冲回弹。
const SLIDER_SPRING = { type: 'spring' as const, stiffness: 480, damping: 26, mass: 0.9 };
const ICON_SPRING = { type: 'spring' as const, stiffness: 520, damping: 18 };

const SpatialAudioModeSelector: React.FC = () => {
    const { t } = useTranslation();
    const mode = useSpatialAudioStore(state => state.mode);
    const setMode = useSpatialAudioStore(state => state.setMode);
    const isSpatial = mode !== 'off';
    // 滑块按「第几档」定宽定位：加档位时不用再改魔法数字。
    const slotWidth = 100 / SPATIAL_AUDIO_MODES.length;
    const activeIndex = Math.max(0, SPATIAL_AUDIO_MODES.indexOf(mode));

    const label = (id: SpatialAudioMode) => t(`ui.spatialAudioMode_${id}`);

    return (
        <div className="relative">
            {/* 呼吸光晕：只在空间档点亮，永远垫在控件底下。 */}
            <AnimatePresence>
                {isSpatial && (
                    <motion.div
                        key="spatial-glow"
                        aria-hidden
                        className="pointer-events-none absolute -inset-3 rounded-[28px] bg-[radial-gradient(60%_120%_at_50%_50%,rgba(124,58,237,0.35),rgba(14,165,233,0.12)_55%,transparent_80%)] blur-xl"
                        initial={{ opacity: 0, scale: 0.92 }}
                        animate={{ opacity: [0.55, 0.95, 0.55], scale: [1, 1.03, 1] }}
                        exit={{ opacity: 0, scale: 0.92 }}
                        transition={{
                            opacity: { duration: 3.2, repeat: Infinity, ease: 'easeInOut' },
                            scale: { duration: 3.2, repeat: Infinity, ease: 'easeInOut' },
                        }}
                    />
                )}
            </AnimatePresence>

            <div
                role="radiogroup"
                aria-label={t('ui.spatialAudioTitle')}
                className="relative flex w-full gap-1 rounded-2xl border border-[color:var(--st-line)] bg-[color:var(--st-chip)] p-1"
            >
                {/* 跟手的弹簧滑块：layoutId 让它在四个档位之间飞，配色随档位渐变。 */}
                <motion.div
                    layoutId="spatial-mode-slider"
                    transition={SLIDER_SPRING}
                    aria-hidden
                    className={`absolute inset-y-1 rounded-xl ${
                        isSpatial
                            ? 'bg-gradient-to-r from-violet-500/25 via-fuchsia-500/20 to-sky-500/25 shadow-[inset_0_0_0_1px_rgba(167,139,250,0.35)]'
                            : 'bg-[color:var(--st-t3)]/10'
                    }`}
                    style={{ left: `${activeIndex * slotWidth}%`, width: `${slotWidth}%` }}
                />

                {SPATIAL_AUDIO_MODES.map((id) => {
                    const Icon = MODE_ICONS[id];
                    const active = mode === id;
                    return (
                        <button
                            key={id}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() => setMode(id)}
                            className="relative z-10 flex flex-1 items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-xs font-medium transition-colors sm:text-[13px]"
                        >
                            <motion.span
                                className="flex items-center"
                                animate={
                                    active
                                        ? { scale: 1.12, rotate: id === 'surround' ? 180 : id === 'atmos' ? 90 : 0, y: -1 }
                                        : { scale: 1, rotate: 0, y: 0 }
                                }
                                transition={ICON_SPRING}
                            >
                                <Icon
                                    size={15}
                                    strokeWidth={active ? 2.4 : 1.8}
                                    className={active ? 'text-violet-500' : 'text-[color:var(--st-t3)]'}
                                />
                            </motion.span>
                            <span
                                className={
                                    active
                                        ? 'bg-gradient-to-r from-violet-500 via-fuchsia-500 to-sky-500 bg-clip-text font-semibold text-transparent'
                                        : 'text-[color:var(--st-t2)]'
                                }
                            >
                                {label(id)}
                            </span>
                            {/* 按下的涟漪：点谁谁缩一下，手感来自 whileTap 的回弹。 */}
                            {active && (
                                <motion.span
                                    layoutId="spatial-mode-active-ring"
                                    aria-hidden
                                    className="absolute inset-0 rounded-xl ring-1 ring-violet-400/40"
                                    transition={SLIDER_SPRING}
                                />
                            )}
                        </button>
                    );
                })}
            </div>
        </div>
    );
};

export default SpatialAudioModeSelector;
