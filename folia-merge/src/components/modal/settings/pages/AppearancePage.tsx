import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { ChosenSceneName } from '../../../scenes/settings/SceneWindow';
import { getVisualizerModeLabel } from '../../../visualizer/registry';
import { usePlayerChromeSettingsStore } from '../../../../stores/usePlayerChromeSettingsStore';
import { openSettings } from '../../../../stores/useSettingsModalStore';
import { useThemeSettingsStore } from '../../../../stores/useThemeSettingsStore';
import { useVisualizerSettingsStore } from '../../../../stores/useVisualizerSettingsStore';
import { useSpikeFontStore, SPIKE_FONT_IDS, type SpikeFont } from '../../../../stores/useSpikeFontStore';
import {
    useShellSettingsStore,
    type FoliaUiDensity,
} from '../../../../stores/useShellSettingsStore';
import AiProviderSettings, { AI_SETTINGS_OPTIONS } from './ai/AiProviderSettings';
import { getDeviceProfile, openBackgroundSettings, requestBatteryExemption, type DeviceProfile } from '../../../../platform/foliaNative';

// 界面字体候选：设备上没装的字体自动回退到系统默认，列全量方便用户挑。
const SPIKE_FONT_LABELS: Record<SpikeFont, string> = {
    system: '系统字体',
    yahei: '微软雅黑',
    notoSansSc: '思源黑体 (Noto Sans SC)',
    notoSerifSc: '思源宋体 (Noto Serif SC)',
    harmonySans: 'HarmonyOS Sans',
    miSans: 'MiSans (小米)',
    oppoSans: 'OPPO Sans',
    vivoSans: 'vivo Sans',
    roboto: 'Roboto',
    songti: '宋体 (SimSun)',
    kaiti: '楷体 (KaiTi)',
    heiti: '黑体 (SimHei)',
    dengxian: '等线 (DengXian)',
};
const SPIKE_FONT_OPTIONS = SPIKE_FONT_IDS.map(id => ({ value: id, label: SPIKE_FONT_LABELS[id] }));

import { Button, Group, Reveal, Row, Segmented, Select, Toggle, Value, option, type SettingsGroupDef, type SettingsOptionDef } from '../kit';
import { settingsAnchorSubview } from '../../../../utils/settingsAnchorModel';
import { useSettingsPage } from './settingsPageContext';

// src/components/modal/settings/pages/AppearancePage.tsx
// The 外观 page: which lyric animation the player uses, which scene (its window holds each scene's
// settings and sound tracing), light or dark, the colour theme, and how a
// song's own theme is made and applied. The AI provider those themes are generated with is not
// here: it is one connection shared by every AI feature, on the AI service page (pages/AiServicePage).
// The lyric animation workbench and the theme colour editor are the existing overlays; their rows
// here only open them.

const LYRICS: SettingsGroupDef = { id: 'lyricsRenderer', titleKey: 'options.lyricsRenderer' };
const THEME: SettingsGroupDef = { id: 'themePresets', titleKey: 'options.settingsHeadingTheme' };
const SONG_THEME: SettingsGroupDef = { id: 'songTheme', titleKey: 'options.settingsHeadingSongTheme' };
const SPIKE_FONT: SettingsGroupDef = { id: 'spikeFont', titleKey: 'options.spikeFontFamily' };

const O = {
    lyricsAnimation: option(LYRICS, 'lyricsAnimationAdjust', 'options.lyricsAnimationAdjust'),
    scene: option(LYRICS, 'scene', 'ui.scene'),
    // Not a row of its own: it lives in the scene window, so a search for it lands on the group with the scene row.
    soundTracing: option(LYRICS, 'soundTracing', 'ui.soundTracing'),
    daylight: option(THEME, 'daylightMode', 'options.daylightMode'),
    preset: option(THEME, 'themePreset', 'options.themePresets'),
    themePark: option(THEME, 'openThemePark', 'options.openThemePark'),
    uiDensity: option(THEME, 'uiDensity', 'options.uiDensity'),
    platformLogos: option(THEME, 'platformLogos', 'options.platformLogos'),
    backgroundKeepAlive: option(THEME, 'backgroundKeepAlive', 'options.backgroundKeepAlive'),
    batteryOptimization: option(THEME, 'batteryOptimization', 'options.batteryOptimization'),
    autoSwitch: option(SONG_THEME, 'autoSwitchSongTheme', 'options.autoSwitchSongTheme'),
    autoGenerate: option(SONG_THEME, 'autoGenerateSongTheme', 'options.autoGenerateSongTheme'),
    aiLocalMode: option(SONG_THEME, 'aiThemeLocalMode', 'options.aiThemeLocalMode'),
    source: option(SONG_THEME, 'themeGenerationSource', 'options.themeGenerationSource'),
    preferCustom: option(SONG_THEME, 'preferCustomTheme', 'options.preferCustomTheme'),
    spikeFont: option(SPIKE_FONT, 'spikeFontChoice', 'options.spikeFontFamily'),
};

export const OPTIONS: SettingsOptionDef[] = Object.values(O);

type DaylightChoice = 'light' | 'dark' | 'system';

const AppearancePage: React.FC = () => {
    const { t } = useTranslation();
    const { themeControls, onOpenVisPlayground, onOpenThemePark, onOpenSceneWindow } = useSettingsPage();
    const { isDaylight, followSystemTheme, setDaylightPreference, setFollowSystemTheme } = useThemeSettingsStore(useShallow(state => ({
        isDaylight: state.isDaylight,
        followSystemTheme: state.followSystemTheme,
        setDaylightPreference: state.setDaylightPreference,
        setFollowSystemTheme: state.setFollowSystemTheme,
    })));
    const visualizerMode = useVisualizerSettingsStore(state => state.visualizerMode);
    const randomEnabled = useVisualizerSettingsStore(state => state.randomVisualizerModePerSong);
    const nativeBlurEnabled = usePlayerChromeSettingsStore(state => state.enablePlayerPageNativeBlur);
    const spikeFont = useSpikeFontStore(state => state.font);
    const setSpikeFont = useSpikeFontStore(state => state.setSpikeFont);
    const uiDensity = useShellSettingsStore(state => state.uiDensity);
    const setUiDensity = useShellSettingsStore(state => state.setUiDensity);
    const aiThemeLocalMode = useShellSettingsStore(state => state.aiThemeLocalMode);
    const setAiThemeLocalMode = useShellSettingsStore(state => state.setAiThemeLocalMode);
    const showPlatformLogos = useShellSettingsStore(state => state.showPlatformLogos);
    const setShowPlatformLogos = useShellSettingsStore(state => state.setShowPlatformLogos);
    const [device, setDevice] = useState<DeviceProfile | null>(null);
    const [batteryExempt, setBatteryExempt] = useState<boolean | null>(null);
    useEffect(() => {
        let alive = true;
        void getDeviceProfile().then(profile => { if (alive) setDevice(profile); });
        return () => { alive = false; };
    }, []);

    return (
        <>
            <Group def={LYRICS} bare>
                {nativeBlurEnabled && <Row notice={t('options.nativeBlurBackgroundNotice')} />}
                <Row option={O.lyricsAnimation} hint={t('options.lyricsRendererDesc')} onClick={onOpenVisPlayground}>
                    <Value>{randomEnabled ? t('ui.visualizerRandom') : getVisualizerModeLabel(visualizerMode, t)}</Value>
                </Row>
                <Row option={O.scene} tag={t('ui.sceneBeta')} onClick={onOpenSceneWindow}>
                    <Value><ChosenSceneName /></Value>
                </Row>
            </Group>

            <Group def={THEME}>
                <Row option={O.daylight} note={t('options.followSystemThemeDesc')}>
                    <Segmented<DaylightChoice>
                        value={followSystemTheme ? 'system' : isDaylight ? 'light' : 'dark'}
                        options={[
                            { value: 'light', label: t('options.daylightModeLight') },
                            { value: 'dark', label: t('options.daylightModeDark') },
                            { value: 'system', label: t('options.daylightModeSystem') },
                        ]}
                        onChange={(choice) => {
                            if (choice === 'system') {
                                setFollowSystemTheme(true);
                            } else {
                                // A light or dark picked by hand also stops following the system.
                                setDaylightPreference(choice === 'light');
                            }
                        }}
                    />
                </Row>
                <Row option={O.preset}>
                    <Segmented
                        value={themeControls.bgMode}
                        options={[
                            { value: 'default', label: t('options.themePresetsDefault') },
                            { value: 'custom', label: t('options.customTheme'), disabled: !themeControls.hasCustomTheme },
                        ]}
                        onChange={mode => (mode === 'custom' ? themeControls.onApplyCustomTheme() : themeControls.onApplyDefaultTheme())}
                    />
                </Row>
                <Row option={O.themePark} onClick={onOpenThemePark} />
                <Row option={O.uiDensity} note={t('options.uiDensityDesc')}>
                    <Segmented<FoliaUiDensity>
                        value={uiDensity}
                        options={[
                            { value: 'compact', label: t('options.uiDensityCompact') },
                            { value: 'standard', label: t('options.uiDensityStandard') },
                            { value: 'large', label: t('options.uiDensityLarge') },
                        ]}
                        onChange={setUiDensity}
                    />
                </Row>
                <Row option={O.platformLogos} note={t('options.platformLogosDesc')}>
                    <Toggle checked={showPlatformLogos} onChange={setShowPlatformLogos} />
                </Row>
                <Row option={O.backgroundKeepAlive}
                    note={device
                        ? t('options.backgroundKeepAliveDesc', {
                            device: device.rom === 'hyperos' ? 'HyperOS' : device.rom === 'coloros' ? 'ColorOS' : device.model,
                        })
                        : t('options.backgroundKeepAliveDescUnknown')}
                >
                    <Button onClick={() => { void openBackgroundSettings(); }}>
                        {t('options.backgroundKeepAliveOpen')}
                    </Button>
                </Row>
                <Row option={O.batteryOptimization} note={t('options.batteryOptimizationDesc')}>
                    <Button
                        disabled={batteryExempt === true}
                        onClick={() => {
                            void requestBatteryExemption().then(result => {
                                if (result) setBatteryExempt(result.ignoring);
                            });
                        }}
                    >
                        {batteryExempt === true ? t('options.batteryOptimizationGranted') : t('options.batteryOptimizationAllow')}
                    </Button>
                </Row>
            </Group>

            <Group def={SPIKE_FONT}>
                <Row option={O.spikeFont} note={t('options.spikeFontFamilyDesc')}>
                    <Select<SpikeFont>
                        value={spikeFont}
                        name={t('options.spikeFontFamily')}
                        options={SPIKE_FONT_OPTIONS.map(({ value, label }) => ({ value, label }))}
                        onChange={setSpikeFont}
                    />
                </Row>
            </Group>

            <Group def={SONG_THEME}>
                <Row option={O.autoSwitch} note={t('options.autoSwitchSongThemeDesc')}>
                    <Toggle checked={themeControls.songThemeAutoSwitchEnabled} onChange={themeControls.onToggleSongThemeAutoSwitch} />
                </Row>
                <Reveal when={themeControls.songThemeAutoSwitchEnabled}>
                    <Row
                        sub
                        option={O.autoGenerate}
                        note={t(themeControls.themeGenerationSource === 'cover' ? 'options.autoGenerateSongThemeCoverDesc' : 'options.autoGenerateSongThemeDesc')}
                    >
                        <Toggle checked={themeControls.songThemeAutoGenerateEnabled} onChange={themeControls.onToggleSongThemeAutoGenerate} />
                    </Row>
                </Reveal>
                <Row
                    option={O.source}
                    note={t(aiThemeLocalMode
                        ? 'options.aiThemeLocalModeNotice'
                        : themeControls.themeGenerationSource === 'cover'
                            ? 'options.themeGenerationSourceCoverDesc'
                            : 'options.themeGenerationSourceAiDesc')}
                >
                    <Segmented
                        value={themeControls.themeGenerationSource}
                        options={[
                            {
                                value: 'ai',
                                label: t('options.themeGenerationSourceAi'),
                                disabled: aiThemeLocalMode || themeControls.aiApiKeyStatus !== 'configured',
                            },
                            { value: 'cover', label: t('options.themeGenerationSourceCover') },
                        ]}
                        onChange={themeControls.onChangeThemeGenerationSource}
                    />
                </Row>
                <Row option={O.aiLocalMode} note={t('options.aiThemeLocalModeDesc')}>
                    <Toggle checked={aiThemeLocalMode} onChange={setAiThemeLocalMode} />
                </Row>
                <Reveal when={!aiThemeLocalMode && themeControls.aiApiKeyStatus === 'missing'}>
                    <Row sub notice={t('options.themeGenerationSourceAiUnavailable')}>
                        <Button onClick={() => openSettings('options', settingsAnchorSubview('electronSettings'), null, 'electronSettings')}>
                            {t('options.configureAiApiKey')}
                        </Button>
                    </Row>
                </Reveal>
                <Row option={O.preferCustom} hint={t('options.preferCustomThemeDesc')}>
                    <Toggle
                        checked={themeControls.isCustomThemePreferred}
                        onChange={themeControls.onToggleCustomThemePreferred}
                        disabled={!themeControls.hasCustomTheme}
                    />
                </Row>
            </Group>
        </>
    );
};

export default AppearancePage;
