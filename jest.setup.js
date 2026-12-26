// 単体テストは、データベースにも外のサービスにもつながない。うっかり使ったときは、その場で落ちるようにする
jest.mock('@/lib/prisma', () => ({ prisma: {} }))

process.env.NEXTAUTH_URL = 'http://localhost:3000'
process.env.NEXTAUTH_SECRET = 'test-secret'
process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test'
