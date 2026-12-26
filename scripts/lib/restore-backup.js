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

/** 参照先（親）が無いとき、その欄だけを空にして戻せる関係か（スキーマの onDelete: SetNull） */
const SET_NULL = 'n'

/**
 * 消えた行を足す。すべて成功したときだけ反映する（途中で失敗したら、何も変わらない）。
 *
 * - メンバー（User）は、withUsers を付けたときだけ戻す。わざと削除した人が、役割とパスワードごと戻ってしまわないように
 * - 参照先がもう無い行は戻さない（例: 答え直した日程調整の、前の回答）。1行のために全体が失敗しないように
 *
 * @param {import('@prisma/client').PrismaClient} prisma
 * @param {string} text バックアップの中身（JSON の文字列）
 * @param {{ apply: boolean, withUsers?: boolean, only?: string[] }} options apply が false なら、足す行を数えるだけで元に戻す。only は戻すテーブルの名前
 * @returns {Promise<{ tables: { table: string, inBackup: number, restored: number, note: string }[], missingUsers: { name: string | null, role: string, restored: boolean }[] }>} missingUsers は、控えにはいて、いまはいないメンバー
 */
export async function restoreBackup(prisma, text, { apply, withUsers = false, only }) {
  const { tables } = readBackupDocument(text)
  const unknown = (only ?? []).filter((name) => !tables.some((table) => table.name === name))
  if (unknown.length > 0) throw new Error(`バックアップに無いテーブルです: ${unknown.join(', ')}`)
  const report = []
  let missingUsers = []
  const undo = new Error('dry run')
  try {
    await prisma.$transaction(
      async (tx) => {
        const references = await tx.$queryRaw`
          SELECT child.relname::text AS child, a.attname::text AS "column", parent.relname::text AS parent, b.attname::text AS "parentColumn", k.confdeltype::text AS "onDelete"
          FROM pg_constraint k
          JOIN pg_class child ON child.oid = k.conrelid
          JOIN pg_class parent ON parent.oid = k.confrelid
          JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = k.conkey[1]
          JOIN pg_attribute b ON b.attrelid = k.confrelid AND b.attnum = k.confkey[1]
          WHERE k.contype = 'f' AND k.connamespace = 'public'::regnamespace AND k.conrelid <> k.confrelid AND array_length(k.conkey, 1) = 1`
        // バックアップの中では、親のテーブルが先に並んでいる。その順に足す
        for (const [index, { name, columns, count }] of tables.entries()) {
          const existing = await tx.$queryRaw`
            SELECT column_name::text AS name FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = ${name}`
          const known = new Set(existing.map((column) => column.name))
          const notes = []
          const dropped = columns.filter((column) => !known.has(column))
          const shared = columns.filter((column) => known.has(column))
          if (shared.length === 0) {
            report.push({ table: name, inBackup: count, restored: 0, note: 'いまのデータベースに無いテーブルなので飛ばした' })
            continue
          }
          const target = `public.${quote(name)}`
          // 値の変換はデータベースに任せる（JavaScript で読み直すと、日時の細かい桁や大きな数が変わりうる）
          const rows = `json_populate_recordset(null::${target}, ($1::json -> 'tables' -> ${Number(index)} -> 'rows')) AS r`
          if (name === 'User') {
            missingUsers = await tx.$queryRawUnsafe(`SELECT r.id, r.name, r.role FROM ${rows} WHERE NOT EXISTS (SELECT 1 FROM ${target} t WHERE t.id = r.id) ORDER BY r."createdAt"`, text)
            if (!withUsers) {
              report.push({ table: name, inBackup: count, restored: 0, note: 'メンバーは戻さない（戻すときは --with-users）' })
              continue
            }
          }
          if (only && !only.includes(name) && name !== 'User') continue
          if (dropped.length > 0) notes.push(`いまのデータベースに無い列は戻せない: ${dropped.join(', ')}`)

          const parents = references.filter((reference) => reference.child === name && shared.includes(reference.column))
          const hasParent = ({ column, parent, parentColumn }) => `EXISTS (SELECT 1 FROM public.${quote(parent)} p WHERE p.${quote(parentColumn)} = r.${quote(column)})`
          const values = shared.map((column) => {
            const optional = parents.find((reference) => reference.column === column && reference.onDelete === SET_NULL)
            return optional ? `CASE WHEN ${hasParent(optional)} THEN r.${quote(column)} END` : `r.${quote(column)}`
          })
          const complete = ['true', ...parents.filter((reference) => reference.onDelete !== SET_NULL).map((reference) => `(r.${quote(reference.column)} IS NULL OR ${hasParent(reference)})`)].join(' AND ')
          const [{ orphans }] = await tx.$queryRawUnsafe(`SELECT count(*)::int AS orphans FROM ${rows} WHERE NOT (${complete})`, text)
          const optional = parents.filter((reference) => reference.onDelete === SET_NULL)
          if (optional.length > 0) {
            const lost = optional.map((reference) => `(r.${quote(reference.column)} IS NOT NULL AND NOT ${hasParent(reference)})`).join(' OR ')
            const [{ emptied }] = await tx.$queryRawUnsafe(`SELECT count(*)::int AS emptied FROM ${rows} WHERE (${complete}) AND (${lost}) AND NOT EXISTS (SELECT 1 FROM ${target} t WHERE t.id = r.id)`, text)
            if (emptied > 0) notes.push(`${emptied}行は、作った人や元のイベントがもう無いので、その欄を空にして戻す（あとからでは直せない。一緒に戻すなら、同じ1回で指定する）`)
          }
          if (orphans > 0) notes.push(`${orphans}行は、参照先（メンバーや元の予定など）がもう無いので戻さない`)
          const restored = await tx.$executeRawUnsafe(`INSERT INTO ${target} (${shared.map(quote).join(', ')}) SELECT ${values.join(', ')} FROM ${rows} WHERE ${complete} ON CONFLICT DO NOTHING`, text)
          if (name === 'User') {
            // 同じメールアドレスで登録し直した人などは、足せずに飛ばされる
            const back = await tx.$queryRawUnsafe(`SELECT t.id FROM ${target} t WHERE t.id = ANY($1::text[])`, missingUsers.map((user) => user.id))
            missingUsers = missingUsers.map((user) => ({ ...user, restored: back.some((row) => row.id === user.id) }))
          }
          report.push({ table: name, inBackup: count, restored, note: notes.join('。') })
        }
        if (!apply) throw undo
      },
      { timeout: 120_000 }
    )
  } catch (err) {
    if (err !== undo) throw err
  }
  return { tables: report, missingUsers: missingUsers.map(({ name, role, restored = false }) => ({ name, role, restored })) }
}
