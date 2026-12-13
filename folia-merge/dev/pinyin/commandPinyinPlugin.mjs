// SPIKE Android shell：命令面板拼音字典的生成脚本未随压缩包提供。
// 用空字典代替：文本检索照常工作，只是拼音首字母检索不参与。
const VIRTUAL_ID = 'virtual:folia-command-pinyin';
const RESOLVED_ID = '\0' + VIRTUAL_ID;

export function commandPinyinPlugin() {
  return {
    name: 'folia-command-pinyin-stub',
    resolveId(id) {
      return id === VIRTUAL_ID ? RESOLVED_ID : null;
    },
    load(id) {
      if (id !== RESOLVED_ID) return null;
      return 'export const PINYIN_BY_PHRASE = {};\nexport const PINYIN_PHRASE_COUNT = 0;\n';
    },
  };
}
