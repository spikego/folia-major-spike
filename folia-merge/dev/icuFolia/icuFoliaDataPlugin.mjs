// SPIKE Android shell：jieba 词典/HMM 的构建脚本未随压缩包提供。
// 提供空数据让 icu-folia 正常加载；中文分词会退化为按字切分，不影响播放与界面。
const DICT_ID = 'virtual:icu-folia-dict';
const DICT_RESOLVED = '\0' + DICT_ID;
const HMM_ID = 'virtual:icu-folia-hmm';
const HMM_RESOLVED = '\0' + HMM_ID;

export function icuFoliaDataPlugin() {
  return {
    name: 'folia-icu-data-stub',
    resolveId(id) {
      if (id === DICT_ID) return DICT_RESOLVED;
      if (id === HMM_ID) return HMM_RESOLVED;
      return null;
    },
    load(id) {
      if (id === DICT_RESOLVED) {
        return [
          'export const DICT_WORDS = "";',
          'export const DICT_FREQS = "";',
          'export const DICT_TOTAL = 1;',
          '',
        ].join('\n');
      }
      if (id === HMM_RESOLVED) {
        return [
          'export const HMM_START = { B: 0, E: 0, M: 0, S: 0 };',
          'export const HMM_TRANS = { B: {}, E: {}, M: {}, S: {} };',
          'export const HMM_EMIT = { B: ["", ""], E: ["", ""], M: ["", ""], S: ["", ""] };',
          'export const T2S_PAIRS = "";',
          '',
        ].join('\n');
      }
      return null;
    },
  };
}
