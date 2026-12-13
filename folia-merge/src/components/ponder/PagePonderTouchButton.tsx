import React, { useEffect, useRef, useState } from 'react';
import { Lightbulb } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useSupportsFinePointer } from '../../hooks/useSupportsFinePointer';
import { usePonderStore } from '../../stores/usePonderStore';
import { useSettingsModalStore } from '../../stores/useSettingsModalStore';
import { openCurrentPagePonder } from '../../services/ponder/pagePonderTarget';
import type { Theme } from '../../types';
import { ponderLayerTokens, ponderWindowTokens } from './ponderTheme';

// src/components/ponder/PagePonderTouchButton.tsx
// 触屏上代替 Ctrl+G 的入口（Android 移植版 v9）。
//
//   - 可以拖着走，位置记住（localStorage），松手贴回屏幕内；
//   - 点一下（位移小于阈值）打开当前页的思索；
//   - 设置-通用里可以整体开关（usePonderStore.showPonderTouchButton）。

const SIZE = 48;
const EDGE = 12;              // 松手后距屏幕边缘的最小间距
const DRAG_THRESHOLD = 8;     // 位移小于这个像素算点击
const POS_KEY = 'ponder_touch_btn_pos';

type Pos = { x: number; y: number };

const readStoredPos = (): Pos | null => {
    try {
        const raw = localStorage.getItem(POS_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Partial<Pos>;
        if (typeof parsed.x !== 'number' || typeof parsed.y !== 'number') return null;
        return { x: parsed.x, y: parsed.y };
    } catch {
        return null;
    }
};

/** 默认位置：右缘中偏下，避开状态栏和手势条。 */
const defaultPos = (): Pos => ({
    x: Math.max(EDGE, window.innerWidth - SIZE - EDGE),
    y: Math.round(window.innerHeight * 0.62),
});

const clampPos = (pos: Pos): Pos => ({
    x: Math.min(Math.max(EDGE, pos.x), Math.max(EDGE, window.innerWidth - SIZE - EDGE)),
    y: Math.min(Math.max(EDGE, pos.y), Math.max(EDGE, window.innerHeight - SIZE - EDGE)),
});

const PagePonderTouchButton: React.FC<{ theme?: Theme; isDaylight: boolean }> = ({ theme, isDaylight }) => {
    const { t } = useTranslation();
    const isCoarsePointer = !useSupportsFinePointer();
    const hasSession = usePonderStore(state => state.session !== null);
    const isOnboardingOpen = useSettingsModalStore(state => state.isUserGuideModalOpen);
    const showTouchButton = usePonderStore(state => state.showPonderTouchButton);

    const [pos, setPos] = useState<Pos>(() => readStoredPos() ?? defaultPos());
    const [dragging, setDragging] = useState(false);
    // 按下点相对按钮左上角的偏移，拖动期间保持手感不跳。
    const grabOffset = useRef<Pos>({ x: 0, y: 0 });
    const pointerId = useRef<number | null>(null);
    const moved = useRef(false);
    const rootRef = useRef<HTMLDivElement>(null);

    // 旋转/改窗口尺寸后拉回屏幕内。
    useEffect(() => {
        const onResize = () => setPos(prev => clampPos(prev));
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, []);

    if (!isCoarsePointer || !showTouchButton || hasSession || isOnboardingOpen) {
        return null;
    }

    const onPointerDown = (event: React.PointerEvent) => {
        if (pointerId.current !== null) return;
        pointerId.current = event.pointerId;
        moved.current = false;
        setDragging(true);
        grabOffset.current = {
            x: event.clientX - pos.x,
            y: event.clientY - pos.y,
        };
        (event.target as HTMLElement).setPointerCapture?.(event.pointerId);
    };

    const onPointerMove = (event: React.PointerEvent) => {
        if (pointerId.current !== event.pointerId) return;
        const next = clampPos({
            x: event.clientX - grabOffset.current.x,
            y: event.clientY - grabOffset.current.y,
        });
        if (Math.abs(next.x - pos.x) + Math.abs(next.y - pos.y) > DRAG_THRESHOLD) {
            moved.current = true;
        }
        setPos(next);
    };

    const onPointerUp = (event: React.PointerEvent) => {
        if (pointerId.current !== event.pointerId) return;
        pointerId.current = null;
        setDragging(false);
        setPos(prev => {
            const clamped = clampPos(prev);
            try { localStorage.setItem(POS_KEY, JSON.stringify(clamped)); } catch { /* 忽略 */ }
            return clamped;
        });
        if (!moved.current) {
            openCurrentPagePonder();
        }
    };

    return (
        <div
            ref={rootRef}
            role="button"
            aria-label={t('ponder.openPage')}
            data-testid="page-ponder-touch-button"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            style={{
                position: 'fixed',
                left: pos.x,
                top: pos.y,
                width: SIZE,
                height: SIZE,
                zIndex: 190,
                borderRadius: '50%',
                touchAction: 'none',
                cursor: dragging ? 'grabbing' : 'grab',
                transition: dragging ? 'none' : 'left 180ms ease, top 180ms ease',
                backgroundColor: 'color-mix(in srgb, var(--st-card) 75%, transparent)',
                backdropFilter: 'blur(28px) saturate(1.4)',
                WebkitBackdropFilter: 'blur(28px) saturate(1.4)',
                ...ponderLayerTokens(isDaylight, theme),
                ...ponderWindowTokens(isDaylight, theme, false),
            }}
        >
            <span
                className="grid place-items-center"
                style={{ width: SIZE, height: SIZE, pointerEvents: 'none' }}
            >
                <Lightbulb size={22} aria-hidden="true" />
            </span>
        </div>
    );
};

export default PagePonderTouchButton;
