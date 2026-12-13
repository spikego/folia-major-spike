// src/spike/capacitorFilesystemStub.ts
// Android 移植版：@capacitor/filesystem 的空替身。引用它的 YTM/Spotify 本地缓存
// 路径在本壳里用不到，只要能 import 不炸就行。

export enum Directory {
    Documents = 'DOCUMENTS',
    Data = 'DATA',
    Cache = 'CACHE',
    External = 'EXTERNAL',
    ExternalStorage = 'EXTERNAL_STORAGE',
}

export const Filesystem = {
    readFile: async () => '',
    writeFile: async () => undefined,
    deleteFile: async () => undefined,
    mkdir: async () => undefined,
    readdir: async () => ({ files: [] }),
    stat: async () => ({ size: 0, type: 'file', uri: '' }),
};

export const FilesystemPlugin = Filesystem;
