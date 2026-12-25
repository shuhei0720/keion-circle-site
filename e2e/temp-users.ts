// テストの中で作る、使い捨ての利用者。後始末は e2e/global-teardown.ts（メールアドレスの末尾で見分ける）。
import { createHash, randomBytes } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'
import dotenv from 'dotenv'
import path from 'node:path'
import { assertLocalDatabase } from '../scripts/lib/assert-local-database.js'
import { E2E_PASSWORD, E2E_SIGNUP_DOMAIN } from './users'

dotenv.config({ path: path.resolve(process.cwd(), '.env.local'), quiet: true })

export type TempUser = { email: string; name: string }

async function createTempUser(options: { registered: boolean; link?: { kind: 'verify' | 'reset'; token: string } }): Promise<TempUser> {
  assertLocalDatabase(process.env.DATABASE_URL)
  const tag = randomBytes(5).toString('hex')
  const email = `e2e-temp-${tag}${E2E_SIGNUP_DOMAIN}`
  const name = `使い捨て${tag}`
  const prisma = new PrismaClient()
  try {
    const user = await prisma.user.create({
      data: {
        email,
        name,
        role: 'member',
        password: options.registered ? await bcrypt.hash(E2E_PASSWORD, 10) : null,
        emailVerified: options.registered ? new Date() : null,
        emailNotifications: false,
      },
      select: { id: true },
    })
    if (options.link) {
      await prisma.verificationToken.create({
        data: {
          identifier: `${options.link.kind}:${user.id}`,
          token: createHash('sha256').update(options.link.token).digest('hex'),
          expires: new Date(Date.now() + 60 * 60 * 1000),
        },
      })
    }
  } finally {
    await prisma.$disconnect()
  }
  return { email, name }
}

/**
 * 登録済みのメンバーを作る。パスワードは E2E_PASSWORD。
 * 1人あたりの回数に上限のある操作（日程調整の作成は1日5件まで）を試すときに使う。
 * 固定の利用者で試すと、ブラウザの種類ぶんの実行とやり直しで、上限に当たって落ちる。
 */
export function createTempMember(): Promise<TempUser> {
  return createTempUser({ registered: true })
}

/**
 * メールのリンクを1つ持った利用者を作る。リンクは1回しか使えないので、テストの中で毎回作る。
 * 実際のリンクの値はメールにしか書かれず、データベースには SHA-256 しか残らない。テストからは読み取れないので、ここで直接入れる。
 * @param kind `verify`: 登録の途中の人と、登録を完了するリンク / `reset`: 登録済みの人と、パスワードを再設定するリンク
 * @returns token: リンクの `token` の値
 */
export async function createLinkUser(kind: 'verify' | 'reset'): Promise<TempUser & { token: string }> {
  const token = randomBytes(32).toString('hex')
  return { ...(await createTempUser({ registered: kind === 'reset', link: { kind, token } })), token }
}
