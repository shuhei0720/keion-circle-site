import { PrismaClient } from '@prisma/client'

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : [],
    // 接続は1つのサーバーに1本。回答が同時に重なったときに、2秒（既定）で諦めて失敗にしない
    transactionOptions: { maxWait: 10_000 },
    datasources: {
      db: {
        url: process.env.DATABASE_URL,
      },
    },
  })

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma

// 読み込まれたときには、つなぎに行かない（最初の問い合わせでつなぐ）。問い合わせを投げて温めておくのも同じ。
// Vercel は、関数を起動だけして止めることがある。つなぐ途中で止まると、相手が時間切れで切り、
// 動き出したあとの最初の問い合わせが失敗する（.claude/plans/078-no-eager-db-connect.md）
