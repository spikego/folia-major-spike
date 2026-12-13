import React from 'react';
import { useTranslation } from 'react-i18next';
import AiProviderSettings, { AI_SETTINGS_OPTIONS } from './ai/AiProviderSettings';
import MobileAiSettings, { MOBILE_AI_SETTINGS_OPTIONS } from './ai/MobileAiSettings';
import { hasElectronBridge, isAndroidAppShell } from '../../../../platform/runtime';
import { Group, Row } from '../kit';

// src/components/modal/settings/pages/AiServicePage.tsx
// The AI 服务 page: the provider, key, model and request options every AI feature reads — song theme
// generation and any later AI feature go through services/aiText with these settings.
// They used to be the tail of 外观, which made them look like part of the theme; they are one global
// connection, so they get a page of their own.
//
// 同一栏按运行时给不同的表单：桌面端密钥交给主进程保存；安卓壳让用户填本机 API；
// 纯网页版由部署方在服务端配好，这里只做说明。

const WebAiServiceNotice: React.FC = () => {
    const { t } = useTranslation();
    const WEB: React.ComponentProps<typeof Group>['def'] = { id: 'webAi', titleKey: 'options.aiServiceProviders' };
    return (
        <Group def={WEB}>
            <Row notice={t('options.mobileAiWebOnly')} />
        </Group>
    );
};

const AiServicePage: React.FC = () => {
    if (isAndroidAppShell()) return <MobileAiSettings />;
    if (hasElectronBridge()) return <AiProviderSettings />;
    return <WebAiServiceNotice />;
};

export const OPTIONS = [...AI_SETTINGS_OPTIONS, ...MOBILE_AI_SETTINGS_OPTIONS];

export default AiServicePage;
