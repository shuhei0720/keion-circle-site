// バックアップ（src/features/backup が作るファイル）から、消えた行を戻す。
// いまある行は書き換えない（同じ ID などの行があれば、飛ばす）。

export const BACKUP_FORMAT = 'bold-keion-backup/1'

const quote = (name) => `"${name.replace(/"/g, '""')}"`

/** 中身を読む。知らない形なら、何もせずに止める */
export function readBackupDocument(text) {
  const document = JSON.parse(text)
  if (document?.format !== BACKUP_FORMAT || !Array.isArray(document.tables)) throw new Error('このサイトのバックアップではないか、対応していない形です')
  return document
}

/**
 * 消えた行を足す。すべて成功したときだけ反映する（途中で失敗したら、何も変わらない）。
 * @param {import('@prisma/client').PrismaClient} prisma
 * @param {string} text バックアップの中身（JSON の文字列）
 * @param {{ apply: boolean }} options apply が false なら、足す行を数えるだけで元に戻す
 * @returns {Promise<{ table: string, inBackup: number, restored: number, note?: string }[]>}
 */
export async function restoreBackup(prisma, text, { apply }) {
  const { tables } = readBackupDocument(text)
  const report = []
  const undo = new Error('dry run')
  try {
    await prisma.$transaction(
      async (tx) => {
        // バックアップの中では、親のテーブルが先に並んでいる。その順に足す
        for (const [index, { name, columns, count }] of tables.entries()) {
          const existing = await tx.$queryRaw`
            SELECT column_name::text AS name FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = ${name}`
          const known = new Set(existing.map((column) => column.name))
          const shared = columns.filter((column) => known.has(column))
          if (shared.length === 0) {
            report.push({ table: name, inBackup: count, restored: 0, note: 'いまのデータベースに無いテーブルなので飛ばした' })
            continue
          }
          const list = shared.map(quote).join(', ')
          const target = `public.${quote(name)}`
          // 値の変換はデータベースに任せる（JavaScript で読み直すと、日時の細かい桁や大きな数が変わりうる）
          const restored = await tx.$executeRawUnsafe(
            `INSERT INTO ${target} (${list})
             SELECT ${list} FROM json_populate_recordset(null::${target}, ($1::json -> 'tables' -> ${Number(index)} -> 'rows'))
             ON CONFLICT DO NOTHING`,
            text
          )
          report.push({ table: name, inBackup: count, restored })
        }
        if (!apply) throw undo
      },
      { timeout: 120_000 }
    )
  } catch (err) {
    if (err !== undo) throw err
  }
  return report
}
