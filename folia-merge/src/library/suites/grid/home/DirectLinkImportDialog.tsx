import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { importDirectAudio } from '../../../../services/directAudioImport';
import type { LocalSong } from '../../../../types';

interface DirectLinkImportDialogProps {
    onClose: () => void;
    onImported: (song: LocalSong) => void;
}

/**
 * 本地导入页下方的「直链导入」：Suno / 汽水音乐分享链接或音频直链，无需登录。
 * 解析逻辑在 services/directAudioImport，播放时由原生回环代理接管。
 */
export function DirectLinkImportDialog({ onClose, onImported }: DirectLinkImportDialogProps) {
    const { t } = useTranslation();
    const [value, setValue] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [success, setSuccess] = useState<string | null>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        const timer = window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 60);
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => {
            window.clearTimeout(timer);
            window.removeEventListener('keydown', onKeyDown);
        };
    }, [onClose]);

    const submit = async () => {
        if (busy) return;
        const input = value.trim();
        if (!input) {
            setError(t('localMusic.directLinkInvalid'));
            return;
        }
        setBusy(true);
        setError(null);
        setSuccess(null);
        try {
            const result = await importDirectAudio(input);
            setSuccess(t('localMusic.directLinkImportSuccess', { title: result.song.title }));
            onImported(result.song);
            window.setTimeout(onClose, 650);
        } catch (err) {
            const raw = err instanceof Error ? err.message : String(err);
            const friendly = raw === 'empty' || raw === 'not-audio' || raw === 'share-unresolved'
                ? t('localMusic.directLinkInvalid')
                : raw;
            setError(t('localMusic.directLinkImportFailed', { error: friendly }));
        } finally {
            setBusy(false);
        }
    };

    // 挂到 body：首页墙面带有 backdrop-filter / transform 时，fixed 会以那层为
    // 定位基准，弹窗就会跟着墙面偏移（表现为贴左、铺不满屏）。挂到 body 才真正
    // 以视口居中。
    return createPortal(
        <div
            className="fixed inset-0 z-[200] flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label={t('localMusic.directLinkImportTitle')}
        >
            <button
                type="button"
                aria-label={t('localMusic.cancel')}
                className="absolute inset-0 bg-black/55 backdrop-blur-sm"
                onClick={onClose}
            />
            <div
                className="relative w-full max-w-md overflow-hidden rounded-3xl border p-5 shadow-2xl"
                style={{
                    color: 'var(--text-primary, #f5f5f7)',
                    backgroundColor: 'color-mix(in srgb, var(--bg-color, #111113) 80%, transparent)',
                    borderColor: 'color-mix(in srgb, var(--text-primary, #fff) 16%, transparent)',
                    backdropFilter: 'blur(26px) saturate(170%)',
                    WebkitBackdropFilter: 'blur(26px) saturate(170%)',
                }}
            >
                <div className="mb-1 text-lg font-semibold">{t('localMusic.directLinkImportTitle')}</div>
                <div className="mb-4 text-xs leading-relaxed" style={{ color: 'var(--text-secondary, #9a9aa2)' }}>
                    {t('localMusic.directLinkImportDesc')}
                </div>

                <input
                    ref={inputRef}
                    type="url"
                    inputMode="url"
                    autoComplete="off"
                    spellCheck={false}
                    value={value}
                    disabled={busy}
                    placeholder={t('localMusic.directLinkPlaceholder')}
                    onChange={event => {
                        setValue(event.target.value);
                        if (error) setError(null);
                    }}
                    onKeyDown={event => {
                        if (event.key === 'Enter') {
                            event.preventDefault();
                            void submit();
                        }
                    }}
                    className="w-full rounded-xl border px-3.5 py-3 text-sm outline-none transition focus:ring-2"
                    style={{
                        color: 'var(--text-primary, #fff)',
                        backgroundColor: 'color-mix(in srgb, var(--text-primary, #fff) 7%, transparent)',
                        borderColor: error
                            ? 'rgba(255,90,90,0.7)'
                            : 'color-mix(in srgb, var(--text-primary, #fff) 16%, transparent)',
                    }}
                />

                <div className="mt-3 min-h-[18px] text-xs leading-relaxed" style={{ color: 'var(--text-secondary, #9a9aa2)' }}>
                    {error
                        ? <span style={{ color: '#ff7a7a' }}>{error}</span>
                        : success
                            ? <span style={{ color: '#66e08a' }}>{success}</span>
                            : t('localMusic.directLinkHint')}
                </div>

                <div className="mt-4 flex items-center justify-end gap-2">
                    <button
                        type="button"
                        className="rounded-xl px-4 py-2 text-sm transition-opacity hover:opacity-80"
                        style={{
                            color: 'var(--text-secondary, #b6b6bd)',
                            backgroundColor: 'color-mix(in srgb, var(--text-primary, #fff) 7%, transparent)',
                        }}
                        onClick={onClose}
                    >
                        {t('localMusic.cancel')}
                    </button>
                    <button
                        type="button"
                        disabled={busy}
                        className="rounded-xl px-4 py-2 text-sm font-medium transition-opacity hover:opacity-90 disabled:opacity-50"
                        style={{
                            color: '#0b0b0d',
                            backgroundColor: 'var(--text-accent, #7dd3fc)',
                        }}
                        onClick={() => void submit()}
                    >
                        {busy ? t('localMusic.directLinkImporting') : t('localMusic.directLinkImportAction')}
                    </button>
                </div>
            </div>
        </div>,
        document.body,
    );
}
