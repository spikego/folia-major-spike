// src/utils/appErrorBoundary.tsx
// Android 移植版：根级错误边界。
// 任何渲染期错误（比如某个页面挂载时抛异常）不再让整棵树卸载成黑屏：
// 兜住后显示可操作的恢复界面，并自动清掉「上次停留页签」的持久化，
// 避免崩溃页签被记住、每次启动都崩回去的死循环（自修复）。

import React from 'react';

const LAST_HOME_VIEW_TAB_KEY = 'last_home_view_tab';
// 出错现场留给壳层看：folia_shell.js 的看门狗据此判断要不要进安全模式。
export const APP_LAST_ERROR_KEY = 'folia_last_error';

type Props = { children: React.ReactNode };

type State = {
    error: Error | null;
    /** 按下重试后置 true，给 children 一次全新的挂载机会。 */
    retrying: boolean;
};

const describeError = (error: unknown): string => {
    if (error instanceof Error) return error.message || error.toString();
    return String(error);
};

export class AppErrorBoundary extends React.Component<Props, State> {
    state: State = { error: null, retrying: false };

    static getDerivedStateFromError(error: unknown): Partial<State> {
        return { error: error instanceof Error ? error : new Error(String(error)) };
    }

    componentDidCatch(error: Error, info: React.ErrorInfo) {
        // 自修复第一步：崩的是哪个页签就忘掉哪个页签，下次启动回主页。
        try {
            localStorage.removeItem(LAST_HOME_VIEW_TAB_KEY);
            localStorage.setItem(APP_LAST_ERROR_KEY, JSON.stringify({
                message: describeError(error).slice(0, 300),
                stack: (error.stack || '').slice(0, 500),
                at: Date.now(),
            }));
        } catch { /* 隐私模式等存不进去就算了 */ }
        // 恢复界面必须看得见：开屏遮罩还盖在上面的话一并撤掉。
        try { document.getElementById('app-splash')?.remove(); } catch { /* 忽略 */ }
        // eslint-disable-next-line no-console
        console.error('[AppErrorBoundary]', error, info.componentStack);
    }

    private readonly onRetry = () => {
        this.setState({ error: null, retrying: true });
    };

    private readonly onResetAndReload = () => {
        try {
            localStorage.removeItem(LAST_HOME_VIEW_TAB_KEY);
            localStorage.removeItem(APP_LAST_ERROR_KEY);
        } catch { /* 忽略 */ }
        window.location.reload();
    };

    render() {
        if (this.state.error) {
            const message = describeError(this.state.error);
            return (
                <div
                    style={{
                        position: 'fixed', inset: 0, zIndex: 100000,
                        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                        gap: 16, padding: 32, textAlign: 'center',
                        background: '#09090b', color: '#e4e4e7',
                        fontFamily: 'system-ui, sans-serif',
                    }}
                >
                    <div style={{ fontSize: 20, fontWeight: 600 }}>页面出了点问题</div>
                    <div style={{ fontSize: 13, opacity: 0.7, maxWidth: 320, wordBreak: 'break-all' }}>
                        {message.slice(0, 200)}
                    </div>
                    <div style={{ display: 'flex', gap: 12 }}>
                        <button
                            type="button"
                            onClick={this.onRetry}
                            style={{
                                padding: '10px 22px', borderRadius: 999, border: '1px solid #3f3f46',
                                background: 'transparent', color: '#e4e4e7', fontSize: 15,
                            }}
                        >
                            重试
                        </button>
                        <button
                            type="button"
                            onClick={this.onResetAndReload}
                            style={{
                                padding: '10px 22px', borderRadius: 999, border: 'none',
                                background: '#e4e4e7', color: '#09090b', fontSize: 15, fontWeight: 600,
                            }}
                        >
                            回到主页
                        </button>
                    </div>
                    <div style={{ fontSize: 12, opacity: 0.5 }}>已记住这次故障，下次启动会自动回到主页</div>
                </div>
            );
        }
        return this.props.children;
    }
}
