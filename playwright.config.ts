import { defineConfig, devices } from '@playwright/test';

// 用构建后的文件测，和上线的一致。BASE_PATH 同时检查子路径部署
const base = '/image-edit-web/';
export default defineConfig({
  testDir: 'e2e',
  timeout: 45_000,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: { baseURL: `http://localhost:4173${base}`, locale: 'zh-CN', trace: 'retain-on-failure' },
  webServer: { command: `BASE_PATH=${base} npm run preview`, url: `http://localhost:4173${base}`, reuseExistingServer: !process.env.CI },
  projects: [
    { name: 'chrome', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
    { name: 'safari', use: { ...devices['Desktop Safari'], viewport: { width: 1280, height: 800 } } },
    {
      name: 'firefox',
      use: {
        ...devices['Desktop Firefox'],
        viewport: { width: 1280, height: 800 },
        // 测试用的 Firefox 会把 WebP 当成“可在浏览器里查看”的类型而弹窗询问，不触发下载事件
        launchOptions: { firefoxUserPrefs: { 'browser.download.viewableInternally.enabledTypes': '' } },
      },
    },
    { name: 'iphone', use: { ...devices['iPhone 14'] } },
    { name: 'android', use: { ...devices['Pixel 7'] } },
  ],
});
