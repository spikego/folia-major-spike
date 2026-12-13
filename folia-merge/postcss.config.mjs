// Tailwind v4 的 PostCSS 入口。
// 项目里只有 `@import "tailwindcss"`，没有这个配置文件时 Vite 只会把包里的
// CSS 原样拼进来（@tailwind utilities / @theme default 都没人处理），
// 构建产物里一条工具类都没有 —— 页面就会退化成纯文字。
export default {
  plugins: {
    '@tailwindcss/postcss': {},
  },
};
