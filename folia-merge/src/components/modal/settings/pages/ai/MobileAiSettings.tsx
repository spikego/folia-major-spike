import React, { useEffect, useState } from 'react';
import { Zap } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { AI_PROVIDER_PRESETS } from '../../../../../services/aiText';
import {
    loadMobileAiSettings,
    resolveMobileAiConnection,
    saveMobileAiSettings,
    type MobileAiSettings as MobileAiSettingsState,
} from '../../../../../services/mobileAiSettings';
import { Button, Group, Row, Select, TextField, Value, option, type SettingsGroupDef, type SettingsOptionDef } from '../../kit';

// src/components/modal/settings/pages/ai/MobileAiSettings.tsx
// 安卓壳的 AI 设置：桌面端把密钥交给主进程，网页版用部署方的服务端 Key；手机端两者都没有，
// 所以这一栏让用户填一个 OpenAI 兼容接口，配置保存在本机，默认全空。

const AI: SettingsGroupDef = { id: 'mobileAi', titleKey: 'options.aiServiceProviders' };
const O = {
    provider: option(AI, 'mobileAiProvider', 'options.aiProvider'),
    url: option(AI, 'mobileAiApiUrl', 'options.aiApiUrl'),
    key: option(AI, 'mobileAiApiKey', 'options.aiApiKey'),
    model: option(AI, 'mobileAiModel', 'options.aiModel'),
};
export const MOBILE_AI_SETTINGS_OPTIONS: SettingsOptionDef[] = Object.values(O);

type TestStatus = 'idle' | 'testing' | 'success' | 'failed';

const MobileAiSettings: React.FC = () => {
    const { t } = useTranslation();
    const [draft, setDraft] = useState<MobileAiSettingsState>(() => loadMobileAiSettings());
    const [saved, setSaved] = useState(false);
    const [test, setTest] = useState<TestStatus>('idle');
    const [testReply, setTestReply] = useState('');

    useEffect(() => {
        setDraft(loadMobileAiSettings());
    }, []);

    const patch = (next: Partial<MobileAiSettingsState>) => {
        setDraft(previous => ({ ...previous, ...next }));
        setSaved(false);
        setTest('idle');
    };

    const selectProvider = (id: string) => {
        const preset = AI_PROVIDER_PRESETS.find(value => value.id === id);
        if (!preset) return;
        // 切供应商时把示例地址和推荐模型带进输入框，用户只需补 Key；自定义保留已填的地址。
        patch({
            provider: id,
            apiUrl: preset.id === 'custom' ? draft.apiUrl : preset.baseUrl,
            model: preset.recommendedModel,
        });
    };

    const save = () => {
        saveMobileAiSettings(draft);
        setSaved(true);
    };

    const testConnection = async () => {
        const connection = resolveMobileAiConnection();
        if (!connection.apiKey) {
            setTest('failed');
            setTestReply(t('status.mobileAiApiMissing'));
            return;
        }
        setTest('testing');
        setTestReply('');
        try {
            const response = await fetch(connection.chatCompletionsUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${connection.apiKey}`,
                },
                body: JSON.stringify({
                    model: connection.model,
                    messages: [{ role: 'user', content: 'Reply with OK only.' }],
                    max_tokens: 16,
                }),
            });
            if (response.ok) {
                setTest('success');
                setTestReply(t('options.mobileAiTestOk'));
            } else {
                const raw = await response.text().catch(() => '');
                setTest('failed');
                setTestReply(`HTTP ${response.status}: ${raw.slice(0, 200)}`);
            }
        } catch (error) {
            setTest('failed');
            setTestReply(error instanceof Error ? error.message : String(error));
        }
    };

    return (
        <Group def={AI}>
            <Row notice={t('options.mobileAiDesc')} />
            <Row option={O.provider}>
                <Select
                    value={draft.provider}
                    options={AI_PROVIDER_PRESETS.map(value => ({ value: value.id, label: t('options.aiProvider_' + value.id) }))}
                    onChange={selectProvider}
                />
            </Row>
            <Row option={O.url} hint={t('options.mobileAiApiUrlDesc')}>
                <TextField
                    value={draft.apiUrl}
                    onChange={value => patch({ apiUrl: value })}
                    placeholder={AI_PROVIDER_PRESETS.find(value => value.id === draft.provider)?.baseUrl || 'https://api.openai.com/v1'}
                />
            </Row>
            <Row option={O.key} hint={t('options.mobileAiApiKeyDesc')}>
                <TextField type="password" value={draft.apiKey} onChange={value => patch({ apiKey: value })} placeholder="sk-..." />
            </Row>
            <Row option={O.model}>
                <TextField value={draft.model} onChange={value => patch({ model: value })} placeholder={t('options.mobileAiModelPlaceholder')} />
            </Row>
            <Row label={test !== 'idle' && test !== 'testing' ? (
                <Value>{test === 'success' ? t('options.mobileAiTestOk') : `${t('options.mobileAiTestFailed')} ${testReply}`}</Value>
            ) : undefined}>
                <Button icon={Zap} tip={t('options.mobileAiTestDesc')} disabled={test === 'testing' || !draft.apiKey.trim()} onClick={() => void testConnection()}>
                    {t(test === 'testing' ? 'options.mobileAiTesting' : 'options.mobileAiTest')}
                </Button>
                <Button variant="primary" disabled={saved} onClick={save}>
                    {t(saved ? 'options.settingsSaved' : 'options.save')}
                </Button>
            </Row>
        </Group>
    );
};

export default MobileAiSettings;
