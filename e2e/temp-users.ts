// テストの中で作る、使い捨ての利用者。後始末は e2e/global-teardown.ts（メールアドレスの末尾で見分ける）。
import { createHash, randomBytes } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { withDatabase } from './database'
import { E2E_PASSWORD, E2E_SIGNUP_DOMAIN } from './users'

export type TempUser = { email: string; name: string }

async function createTempUser(options: { registered: boolean; role?: 'member' | 'admin'; link?: { kind: 'verify' | 'reset'; token: string } }): Promise<TempUser> {
  const tag = randomBytes(5).toString('hex')
  const email = `e2e-temp-${tag}${E2E_SIGNUP_DOMAIN}`
  const name = `使い捨て${tag}`
  await withDatabase(async (prisma) => {
    const user = await prisma.user.create({
      data: {
        email,
        name,
        role: options.role ?? 'member',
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
  })
  return { email, name }
}

/**
 * 登録済みのメンバーを作る。パスワードは E2E_PASSWORD。
 * 1人あたりの回数に上限のある操作（日程調整の作成は1日5件まで）を試すときに使う。
 * 固定の利用者で試すと、ブラウザの種類ぶんの実行とやり直しで、上限に当たって落ちる。
 */
export function createTempMember(role: 'member' | 'admin' = 'member'): Promise<TempUser> {
  return createTempUser({ registered: true, role })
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
