// サイト管理者を作る（すでにいる利用者なら、サイト管理者にしてパスワードを入れ替える）。
//
//   node scripts/create-admin.js <メールアドレス> <パスワード> [名前]
//
// ローカル以外のデータベースに対しては、接続先のホスト名を --confirm-host で指定しないと実行しない
// （手元の設定が本番を指したまま、うっかり実行するのを防ぐ）。指定した名前と違えば、ローカルでも止まる。
//   node scripts/create-admin.js <メールアドレス> <パスワード> [名前] --confirm-host=<DATABASE_URL のホスト名>
import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'
import { confirmDatabase } from './lib/assert-local-database.js'

const CONFIRM = '--confirm-host='
const options = process.argv.slice(2).filter((arg) => arg.startsWith('--'))
const [email, password, nameArg] = process.argv.slice(2).filter((arg) => !arg.startsWith('--'))
const name = nameArg || 'Admin User'

if (!email || !password || options.some((arg) => !arg.startsWith(CONFIRM))) {
  console.error('使い方: node scripts/create-admin.js <メールアドレス> <パスワード> [名前] [--confirm-host=<ホスト名>]')
  process.exit(1)
}

const database = confirmDatabase(process.env.DATABASE_URL, options[0]?.slice(CONFIRM.length) ?? null)
console.log(`データベース: ${database}`)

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
