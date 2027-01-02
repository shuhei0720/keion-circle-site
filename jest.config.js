import nextJest from 'next/jest.js'

const createJestConfig = nextJest({
  dir: './',
})

// 単体テスト（データベースを使わない）。実行: npm run test:unit
const customJestConfig = {
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
  testEnvironment: 'jest-environment-jsdom',
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
  },
  testMatch: [
    '**/__tests__/**/*.test.[jt]s?(x)',
    '**/?(*.)+(spec|test).[jt]s?(x)',
  ],
  testPathIgnorePatterns: [
    '/node_modules/',
    '/.next/',
    '/e2e/',  // Playwright E2Eテストを除外
    '\\.integration\\.test\\.ts$',  // 結合テストは jest.integration.config.js で流す
  ],
  transformIgnorePatterns: [
    'node_modules/(?!(next-auth)/)',
  ],
  collectCoverageFrom: [
    // 単体テストで守る対象（純粋関数と、外部に依存しない部品）。
    // service・repository・画面は、結合テストと E2E で確かめる
    'src/features/**/*.logic.ts',
    'src/features/assistant/assistant.files.ts',
    'src/features/assistant/assistant.prompt.ts',
    'src/features/polls/own-answer.ts',
    'src/features/posts/post-search.ts',
    'src/features/media/upload/part-assembler.ts',
    'src/features/media/upload/part-uploader.ts',
    'src/features/media/upload/video-plan.ts',
    'src/components/double-tap.ts',
    'src/lib/wallclock.ts',
    'src/lib/deadline.ts',
    'src/lib/reminder-time.ts',
    'src/lib/roles.ts',
    'src/lib/rich-text.ts',
    'src/lib/text.ts',
    'src/lib/notifications.ts',
    'src/lib/push-message.ts',
    'src/lib/in-app-browser.ts',
    'src/lib/instruments.ts',
    'src/lib/changed-fields.ts',
    'src/lib/empty-picker.ts',
    'src/lib/signed-out-mark.ts',
    'src/lib/unsaved-input.ts',
    'src/lib/logging/logger.ts',
    'scripts/lib/assert-local-database.js',
  ],
  // カバレッジ閾値: テスト対象ファイルのみで計算
  coverageThreshold: {
    global: {
      branches: 60,
      functions: 80,
      lines: 80,
      statements: 80,
    },
  },
}

export default createJestConfig(customJestConfig)
