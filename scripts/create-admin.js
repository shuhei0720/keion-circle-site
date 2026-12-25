// サイト管理者を作る（すでにいる利用者なら、サイト管理者にしてパスワードを入れ替える）。
//
//   node scripts/create-admin.js <メールアドレス> <パスワード> [名前]
//
// ローカル以外のデータベースに対しては、接続先のホスト名を --confirm-host で指定しないと実行しない
// （手元の設定が本番を指したまま、うっかり実行するのを防ぐ）。
//   node scripts/create-admin.js <メールアドレス> <パスワード> [名前] --confirm-host=<DATABASE_URL のホスト名>
import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'
import { isLocalDatabaseUrl } from './lib/assert-local-database.js'

const confirmArg = process.argv.slice(2).find((arg) => arg.startsWith('--confirm-host='))
const [email, password, nameArg] = process.argv.slice(2).filter((arg) => !arg.startsWith('--'))
const name = nameArg || 'Admin User'

if (!email || !password) {
  console.error('使い方: node scripts/create-admin.js <メールアドレス> <パスワード> [名前] [--confirm-host=<ホスト名>]')
  process.exit(1)
}

const databaseHost = (() => {
  try {
    return new URL(process.env.DATABASE_URL ?? '').hostname
  } catch {
    return ''
  }
})()
if (!databaseHost) {
  console.error('DATABASE_URL が設定されていません')
  process.exit(1)
}
console.log(`データベース: ${databaseHost}`)
if (!isLocalDatabaseUrl(process.env.DATABASE_URL) && confirmArg !== `--confirm-host=${databaseHost}`) {
  console.error(`ローカル以外のデータベースです。実行するには --confirm-host=${databaseHost} を付けてください`)
  process.exit(1)
}

const prisma = new PrismaClient()

async function main() {
  const hashedPassword = await bcrypt.hash(password, 10)
  const existingUser = await prisma.user.findUnique({ where: { email }, select: { id: true } })

  if (existingUser) {
    await prisma.user.update({
      where: { id: existingUser.id },
      // パスワードを入れ替えるので、それより前のログインは無効にする
      data: { password: hashedPassword, role: 'site_admin', emailVerified: new Date(), passwordChangedAt: new Date() },
    })
    console.log(`✅ ユーザー ${email} をsite_admin(サイト管理者)に更新しました`)
  } else {
    await prisma.user.create({
      data: { email, password: hashedPassword, name, role: 'site_admin', emailVerified: new Date() },
    })
    console.log(`✅ site_admin(サイト管理者)ユーザー ${email} を作成しました`)
  }
}

main()
  .catch((e) => {
    console.error('エラー:', e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
