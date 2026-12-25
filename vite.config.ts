import { defineConfig } from 'vite';

export default defineConfig({
  // 部署到子路径时用 BASE_PATH 指定，例如 GitHub Pages 的 /image-edit-web/。
  // 不设置时用相对路径，放到任意静态托管的任意目录都能用。
  base: process.env.BASE_PATH || './',
  build: { target: 'es2022' },
  worker: { format: 'es' },
  // WebP 编码器自己按相对地址找 .wasm，预打包会让它找不到
  optimizeDeps: { exclude: ['@jsquash/webp'] },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
} as never);
