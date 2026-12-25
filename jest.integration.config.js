// 結合テスト（service と DB をまたぐテスト）。ローカルの PostgreSQL に実際に接続する。
// 実行: npm run test:integration
import nextJest from 'next/jest.js'

const createJestConfig = nextJest({ dir: './' })

export default createJestConfig({
  testEnvironment: 'node',
  setupFiles: ['<rootDir>/jest.integration.setup.js'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
  },
  testMatch: ['**/__tests__/**/*.integration.test.ts'],
  testPathIgnorePatterns: ['/node_modules/', '/.next/', '/e2e/'],
  // 同じデータベースを使うので、ファイルを並列に流さない
  maxWorkers: 1,
})
