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

// 本番では、最初の問い合わせを待たせないように、先につないでおく
if (process.env.NODE_ENV === 'production') prisma.$connect()
