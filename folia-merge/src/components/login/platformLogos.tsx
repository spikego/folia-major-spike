import React from 'react';
import type { OnlineProviderId } from '../../types/onlineMusic';

// src/components/login/platformLogos.tsx
// 各音源平台的记号（设置里「平台 Logo」打开后替代字母记号）。
//
// 有官方品牌图的平台用随包放在 public/platform-logos/ 下的真实品牌 SVG（Simple Icons /
// arcticons，离线可用）；没有收录的平台退回 BRANDS 里的品牌色内联 SVG 记号。
// 是否显示仍由 useShellSettingsStore.showPlatformLogos 决定，这里只负责「画什么」。

type GlyphProps = { color: string };

const NoteGlyph: React.FC<GlyphProps> = ({ color }) => (
    <g fill={color}>
        <ellipse cx="7.1" cy="17.1" rx="2.5" ry="2.2" />
        <ellipse cx="17.9" cy="15.3" rx="2.5" ry="2.2" />
        <path d="M9.1 17.1V6.3l10.8-2.1v11.1h-1.9V6.7l-7 1.4v9z" />
    </g>
);

const PlayGlyph: React.FC<GlyphProps> = ({ color }) => (
    <path d="M9 7.2v9.6a.7.7 0 0 0 1.06.6l7.4-4.8a.7.7 0 0 0 0-1.2l-7.4-4.8A.7.7 0 0 0 9 7.2z" fill={color} />
);

const barsGlyph = (color: string) => (
    <g fill={color}>
        <rect x="5.2" y="9.4" width="2.6" height="5.2" rx="1.3" />
        <rect x="9.4" y="6.6" width="2.6" height="10.8" rx="1.3" />
        <rect x="13.6" y="8.2" width="2.6" height="7.6" rx="1.3" />
        <rect x="17.8" y="10.4" width="2.6" height="3.2" rx="1.3" />
    </g>
);

const SPOTIFY_GLYPH = (
    <g fill="none" stroke="#07140c" strokeWidth="1.75" strokeLinecap="round">
        <path d="M7.1 15.6c3.1-1 6.6-.7 9.4.9" />
        <path d="M6.4 12.2c3.7-1.2 7.9-.8 11.2 1.1" />
        <path d="M5.7 8.8c4.3-1.4 9.2-.9 13.1 1.4" />
    </g>
);

const KUGOU_GLYPH = (
    <g fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M7.2 6.4v11.2" />
        <path d="M8.6 12l6.4-5.6M8.6 12l6.4 5.6" />
        <path d="M16.8 6.4v11.2" />
    </g>
);

type Brand = { bg: string; glyph: React.ReactNode };

const BRANDS: Record<string, Brand> = {
    spotify: { bg: '#1DB954', glyph: SPOTIFY_GLYPH },
    apple: { bg: '#FA2D48', glyph: <NoteGlyph color="#fff" /> },
    ytm: { bg: '#FF0033', glyph: <PlayGlyph color="#fff" /> },
    netease: { bg: '#D43C33', glyph: <NoteGlyph color="#fff" /> },
    qq: { bg: '#31C27C', glyph: <NoteGlyph color="#fff" /> },
    kugou: { bg: '#1E9FFF', glyph: KUGOU_GLYPH },
    qishui: { bg: '#C8F26B', glyph: barsGlyph('#16210f') },
    bodian: { bg: '#3D7EFF', glyph: <NoteGlyph color="#fff" /> },
    feiniu: { bg: '#0E7AFE', glyph: barsGlyph('#fff') },
    fnmusic: { bg: '#FF6A00', glyph: <NoteGlyph color="#fff" /> },
    suno: { bg: '#0B0B0B', glyph: barsGlyph('#fff') },
};

type PlatformLogoProps = {
    providerId: OnlineProviderId;
    size: number;
    className?: string;
};

/**
 * 真实品牌图标（Simple Icons / arcticons，MIT），随包放在 public/platform-logos/ 下，离线可用。
 * ytm 用 YouTube 官方红图标（YouTube Music 的品牌主符号），qq 用 QQ 音乐官方绿音符。
 */
const REAL_LOGOS: Partial<Record<OnlineProviderId, string>> = {
    spotify: '/platform-logos/spotify.svg',
    apple: '/platform-logos/apple.svg',
    ytm: '/platform-logos/ytm.svg',
    netease: '/platform-logos/netease.svg',
    qq: '/platform-logos/qq.svg',
    suno: '/platform-logos/suno.svg',
    bodian: '/platform-logos/bodian.svg',
};

/** 有品牌图的平台画品牌图；没有的返回 null，调用方继续用字母记号。 */
export const PlatformLogo: React.FC<PlatformLogoProps> = ({ providerId, size, className }) => {
    const real = REAL_LOGOS[providerId];
    if (real) {
        return (
            <img
                aria-hidden
                alt=""
                className={className}
                src={real}
                width={size}
                height={size}
                draggable={false}
                style={{ display: 'block', width: size, height: size, objectFit: 'contain' }}
            />
        );
    }
    const brand = BRANDS[providerId];
    if (!brand) return null;
    return (
        <svg
            aria-hidden
            className={className}
            width={size}
            height={size}
            viewBox="0 0 24 24"
            style={{ display: 'block' }}
        >
            <circle cx="12" cy="12" r="12" fill={brand.bg} />
            {brand.glyph}
        </svg>
    );
};

export const hasPlatformLogo = (providerId: OnlineProviderId): boolean => Boolean(BRANDS[providerId]);
