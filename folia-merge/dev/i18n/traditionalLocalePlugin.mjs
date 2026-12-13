// SPIKE Android shell：繁中转换脚本未随压缩包提供。
// 直接复用 zh-CN 文案（繁体用户会看到简体），保证虚拟模块存在、应用能启动。
import { fileURLToPath } from 'url';

const VIRTUAL_ID = 'virtual:folia-locale-zh-TW';
const RESOLVED_ID = '\0' + VIRTUAL_ID;
const ZH_CN_PATH = fileURLToPath(new URL('../../src/i18n/locales/zh-CN', import.meta.url));

export function traditionalLocalePlugin() {
  return {
    name: 'folia-traditional-locale-stub',
    resolveId(id) {
      return id === VIRTUAL_ID ? RESOLVED_ID : null;
    },
    load(id) {
      if (id !== RESOLVED_ID) return null;
      return `export { default } from ${JSON.stringify(ZH_CN_PATH)};\n`;
    },
  };
}
