// SPIKE Android shell：原仓库的 build identity 辅助文件未随压缩包提供。
// 这里给出与 vite.config.ts 兼容的最小实现，避免构建直接失败。
export function normalizeBuildCommit(commit) {
  return String(commit || 'unknown').slice(0, 40) || 'unknown';
}

export function resolveBuildRepo(env, readGitRemote) {
  try {
    const remote = readGitRemote();
    if (remote) return String(remote).trim();
  } catch {
    // 没有 git 仓库时退回本地标识。
  }
  return env?.BUILD_REPO || 'local/folia-android';
}

export function resolveBuildKind() {
  return { kind: 'unofficial', host: '' };
}

export function resolveDevBuildKindOverride() {
  return undefined;
}
