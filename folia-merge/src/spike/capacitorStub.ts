// src/spike/capacitorStub.ts
// Android 移植版：给 sonnet 移植过来的代码当 @capacitor/core 的替身。
// 我们的壳不是 Capacitor，但这批代码按 Capacitor 环境写死了分支判断——
// 这里固定回答「当前就在安卓壳里」；插件调用转发给壳注入脚本
// （assets/folia_shell.js）装在 window.Capacitor.Plugins 上的转发代理。
//
// **不能返回空对象**：foliaNative.ts 的每一个包装（摇一摇 / 振动 / 手电筒 /
// 本地音乐 / 常亮 / 退出……）都经 registerPlugin() 的结果调方法，包装层把
// 异常全吞了。之前这里返回 {}，等于所有原生调用一发出就 TypeError，
// 又被静默吃掉——功能在真机上全部失灵而控制台毫无声响，就是这个原因。

/** 壳脚本在 window.Capacitor.Plugins 上装的转发代理（没有壳时是 undefined）。 */
const getShellPlugin = (): Record<string, unknown> | undefined => {
    if (typeof window === 'undefined') return undefined;
    return (window as { Capacitor?: { Plugins?: Record<string, Record<string, unknown>> } })
        .Capacitor?.Plugins;
};

const Capacitor = {
    getPlatform: (): string => 'android',
    isNativePlatform: (): boolean => true,
    // 以壳脚本真正挂上的插件对象为准：FoliaNative 永远在，FoliaSpotify 由壳注入。
    isPluginAvailable: (name?: string): boolean => !!getShellPlugin()?.[String(name)],
    registerPlugin: (): Record<string, unknown> => ({}),
    Plugins: {},
};

export { Capacitor };

/**
 * 替身的 registerPlugin：返回一个把「插件.方法名」转发给壳代理的 Proxy。
 * 壳脚本在 window.Capacitor.Plugins 下按插件名挂子对象（如 Plugins.FoliaNative），
 * 所以这里**必须**先用第一个参数（插件名）取到子对象，再在子对象上找方法名。
 *
 * - 真机：壳脚本先于页面执行，window.Capacitor.Plugins.FoliaNative 一定在，方法直达原生；
 * - 浏览器 / 壳脚本缺席：子对象是 undefined，方法取到 undefined ——
 *   `typeof FoliaNative.x === 'function'` 这类探测照实返回 false，直接调用抛的
 *   TypeError 由各包装层的 try/catch 兜底。
 *   （不返回「永远 reject 的函数」：那会让所有方法名看起来都存在，探测类的判断会误判。）
 *
 * 注意（历史坑）：早先实现漏掉了插件名这一层，直接在 Plugins 对象上按方法名取值
 * （Plugins['enableShakeDetection']），而壳里只有 Plugins['FoliaNative']，结果任何
 * 桥方法取出来都是 undefined——摇一摇 / 振动 / 手电筒等设备开关在真机上全部静默失灵，
 * 控制台毫无声响，就是这个原因。
 */
export function registerPlugin<T = Record<string, unknown>>(pluginName?: string): T {
    return new Proxy({} as Record<string, unknown>, {
        get: (_target, prop: string) => {
            const plugin = pluginName ? getShellPlugin()?.[pluginName] : getShellPlugin();
            const fn = plugin?.[prop];
            return typeof fn === 'function' ? fn.bind(plugin) : undefined;
        },
    }) as T;
}

export function mergeOptions<T>(options: T): T {
    return options;
}
export const WebPlugin = class {};
export const WebPluginRef = class {};
// platform/foliaNative.ts 里引用的 HTTP 能力：本壳的跨域请求走原生桥，不需要它。
export const CapacitorHttp = {
    request: async () => { throw new Error('CapacitorHttp is not available in the Folia shell'); },
    get: async () => { throw new Error('CapacitorHttp is not available in the Folia shell'); },
    post: async () => { throw new Error('CapacitorHttp is not available in the Folia shell'); },
    put: async () => { throw new Error('CapacitorHttp is not available in the Folia shell'); },
    patch: async () => { throw new Error('CapacitorHttp is not available in the Folia shell'); },
    delete: async () => { throw new Error('CapacitorHttp is not available in the Folia shell'); },
};
