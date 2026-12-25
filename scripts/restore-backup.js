// バックアップから、消えたデータを戻す。手順は docs/dbrestore/README.md。
//
// 使い方:
//   node scripts/restore-backup.js <ファイル>                 戻せる行を数えるだけ（何も変更しない）
//   node scripts/restore-backup.js <ファイル> --apply         消えた行を足す（いまある行は書き換えない）
//   node scripts/restore-backup.js <ファイル> --env <ファイル>  読み込む環境変数ファイルを変える
//
// ローカル以外のデータベースに対しては、数えるだけでも --confirm-host=<データベースのホスト名> が必要
// （接続先を取り違えたまま実行しないため。本番への実行は人が行う）。
import fs from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { PrismaClient } from '@prisma/client'
import dotenv from 'dotenv'
import { isLocalDatabaseUrl } from './lib/assert-local-database.js'
import { readBackupDocument, restoreBackup } from './lib/restore-backup.js'

function parseArgs(argv) {
  const args = { file: null, apply: false, env: '.env.local', confirmHost: null }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--apply') args.apply = true
    else if (arg === '--env') args.env = argv[++i]
    else if (arg.startsWith('--confirm-host=')) args.confirmHost = arg.slice('--confirm-host='.length)
    else if (!arg.startsWith('--') && !args.file) args.file = arg
    else throw new Error(`知らない引数です: ${arg}`)
  }
  if (!args.file) throw new Error('バックアップのファイルを指定してください')
  return args
}

const args = parseArgs(process.argv.slice(2))
dotenv.config({ path: args.env, quiet: true })
const host = URL.canParse(process.env.DATABASE_URL ?? '') ? new URL(process.env.DATABASE_URL).hostname : ''
if (!host) throw new Error(`${args.env} に DATABASE_URL が必要です`)
if (!isLocalDatabaseUrl(process.env.DATABASE_URL) && args.confirmHost !== host) {
  throw new Error(`データベース（${host}）はローカルではありません。実行するには --confirm-host=${host} を付けてください`)
}

const raw = fs.readFileSync(args.file)
const text = (args.file.endsWith('.gz') ? gunzipSync(raw) : raw).toString('utf8')
console.log(`データベース: ${host}`)
console.log(`バックアップ: ${readBackupDocument(text).takenAt} の内容`)
console.log(args.apply ? 'モード: 消えた行を足す（--apply）' : 'モード: 数えるだけ（何も変更しません。実行するには --apply）')

const prisma = new PrismaClient()
try {
  const report = await restoreBackup(prisma, text, { apply: args.apply })
  console.table(report.map(({ table, inBackup, restored, note }) => ({ テーブル: table, 控えの行数: inBackup, [args.apply ? '足した行' : '足せる行']: restored, 備考: note ?? '' })))
} finally {
  await prisma.$disconnect()
}
