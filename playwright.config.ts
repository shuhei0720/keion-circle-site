import { defineConfig, devices } from '@playwright/test'

// 別の場所に入っている Chromium を使うときに指定する（版の違うブラウザしか無い環境向け）
const chromiumPath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE

const YOUTUBE_SPEC = '**/youtube.spec.ts'

// WebKit は画面を CPU で描くので、ほかのブラウザより遅い。何人分もログインするテストは、合格するときも30秒近くかかる
const IPHONE_TIMEOUT = 60_000

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: 'html',
  timeout: 30000,
  globalSetup: './e2e/global-setup.ts',
  globalTeardown: './e2e/global-teardown.ts',
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    actionTimeout: 10000,
  },
  projects: [
    // 常にChromiumで実行
    {
      name: 'chromium',
      testIgnore: YOUTUBE_SPEC,
      use: { ...devices['Desktop Chrome'], ...(chromiumPath ? { launchOptions: { executablePath: chromiumPath } } : {}) },
    },
    // CI拡張モードまたはローカル環境で追加ブラウザをテスト
    ...(!process.env.CI || process.env.CI_EXTENDED_BROWSERS ? [
      {
        name: 'firefox',
        testIgnore: YOUTUBE_SPEC,
        use: { ...devices['Desktop Firefox'] },
      },
      {
        name: 'Mobile Chrome',
        testIgnore: YOUTUBE_SPEC,
        use: { ...devices['Pixel 5'], ...(chromiumPath ? { launchOptions: { executablePath: chromiumPath } } : {}) },
      },
    ] : []),
    // iPhone の Safari と同じ仕組みのブラウザ（WebKit）。部員の多くが使う。CI では別のジョブで流す
    ...(process.env.E2E_IPHONE ? [
      {
        name: 'iPhone',
        testIgnore: YOUTUBE_SPEC,
        timeout: IPHONE_TIMEOUT,
        use: { ...devices['iPhone 14'] },
      },
    ] : []),
    // YouTube とつなぐと、動画の送り先がサイト全体で変わる。ほかのテストとぶつからないように、全部終わってから1つずつ流す
    ...(process.env.E2E_IPHONE ? [
      {
        name: 'iPhone youtube',
        testMatch: YOUTUBE_SPEC,
        dependencies: ['iPhone'],
        timeout: IPHONE_TIMEOUT,
        use: { ...devices['iPhone 14'] },
      },
    ] : []),
    {
      name: 'youtube',
      testMatch: YOUTUBE_SPEC,
      dependencies: ['chromium', ...(!process.env.CI || process.env.CI_EXTENDED_BROWSERS ? ['firefox', 'Mobile Chrome'] : []), ...(process.env.E2E_IPHONE ? ['iPhone youtube'] : [])],
      use: { ...devices['Desktop Chrome'], ...(chromiumPath ? { launchOptions: { executablePath: chromiumPath } } : {}) },
    },
  ],
  webServer: {
    // CI では、本番と同じビルド済みのアプリに対して流す（先に npm run build が必要）
    command: process.env.CI ? 'npm run start' : 'npm run dev',
    url: 'http://localhost:3000',
    reuseExistingServer: !process.env.CI,
    timeout: 120000, // 2分でタイムアウト
    stdout: 'pipe',
    stderr: 'pipe',
  },
})
