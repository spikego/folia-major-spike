// SPIKE Android shell：AnimCJK 笔顺数据需要构建期联网下载，壳里跳过。
// 没有 nebbia-strokes.json 时，可视化会走骨架追踪，功能不受影响。
export function nebbiaStrokesPlugin() {
  return {
    name: 'folia-nebbia-strokes-stub',
  };
}
