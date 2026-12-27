// データベースの中身をまるごと読み出す（バックアップ専用）。
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { sortByReference } from './backup.logic'
import type { TableDump } from './backup.types'

/**
 * 入れないもの。短い間だけ使うもの（ログインの状態、メールのリンクの合い言葉、回数制限）と、
 * いまのサイトが使っていない Google 連携の鍵（Account）、YouTube の鍵（つなぎ直せば済む）、通知の送り先（ログアウトなどで止めたものまで戻ってしまう）、Prisma の管理用。復元しても意味が無く、残すと危ない
 */
const SKIPPED_TABLES = ['Session', 'VerificationToken', 'RateLimit', 'Account', 'YouTubeConnection', 'PushDevice', '_prisma_migrations']

/**
 * すべてのテーブルを、同じ時点の内容で読む。
 * テーブル名は並べて書かず、データベースから調べる（あとで足したテーブルが漏れないように）。
 */
export async function dumpTables(): Promise<TableDump[]> {
  return prisma.$transaction(
    async (tx) => {
      const tables = await tx.$queryRaw<{ name: string; ident: string; columns: string[] }[]>`
        SELECT c.relname::text AS name,
               format('%I.%I', n.nspname, c.relname) AS ident,
               (SELECT array_agg(a.attname::text ORDER BY a.attnum) FROM pg_attribute a
                 WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped) AS columns
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind = 'r'
          AND c.relname::text NOT IN (${Prisma.join(SKIPPED_TABLES)})`
      const references = await tx.$queryRaw<{ child: string; parent: string }[]>`
        SELECT child.relname::text AS child, parent.relname::text AS parent
        FROM pg_constraint k JOIN pg_class child ON child.oid = k.conrelid JOIN pg_class parent ON parent.oid = k.confrelid
        WHERE k.contype = 'f' AND k.connamespace = 'public'::regnamespace`
      const byName = new Map(tables.map((table) => [table.name, table]))
      const dumps: TableDump[] = []
      for (const name of sortByReference([...byName.keys()].sort(), references)) {
        const { ident, columns } = byName.get(name)!
        // ident は、データベースが引用符まで付けて返した名前（利用者の入力は入らない）
        const [row] = await tx.$queryRawUnsafe<{ rows: string; count: number }[]>(
          `SELECT coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb)::text AS rows, count(*)::int AS count FROM ${ident} t`
        )
        dumps.push({ name, columns, count: row.count, rows: row.rows })
      }
      return dumps
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, maxWait: 10_000, timeout: 30_000 }
  )
}
