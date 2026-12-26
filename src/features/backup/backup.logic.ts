// バックアップの名前の付け方と、古い分の整理の判定（純粋関数）。
import { dayKey, instantToWallClock, monthKey } from '@/lib/wallclock'
import type { BackupEntry, BackupKind, TableDump } from './backup.types'

/** 保存先の中の置き場所 */
export const BACKUP_PREFIX = 'db/'
/** ファイルの形の版。復元の道具（scripts/lib/restore-backup.js）と合わせる */
export const BACKUP_FORMAT = 'bold-keion-backup/1'

/** この日数以内の分は、すべて残す */
export const KEEP_DAYS = 30
/** それより古い分は、月ごとに1つだけ、この月数まで残す */
export const KEEP_MONTHS = 12
/** どんなに古くても残す数（保存が長く止まったあとに、全部消えてしまわないように） */
export const KEEP_LATEST = 7
/** 最後の保存から、この時間を過ぎたら「止まっている」とみなす（毎日の実行は、1時間ほど前後する） */
const STALE_MS = 50 * 60 * 60 * 1000

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * 保存する名前（`db/2026-12-25T19-03-21Z-auto-0123456789abcdef.json.gz`）。
 * 最後の random（16進16桁）は、バケットを誤って公開にしても、名前を言い当てて取り出せないようにするため
 */
export function backupKey(takenAt: Date, kind: BackupKind, random: string): string {
  return `${BACKUP_PREFIX}${takenAt.toISOString().slice(0, 19).replace(/:/g, '-')}Z-${kind}-${random}.json.gz`
}

/** 保存先にある名前から、いつの分かを読み取る。このサイトが作ったものでなければ null（消す対象にもしない） */
export function parseBackupKey(key: string): Pick<BackupEntry, 'kind' | 'takenAt'> | null {
  const match = /^db\/(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})Z-(auto|manual)-[0-9a-f]{16}\.json\.gz$/.exec(key)
  if (!match) return null
  const [, day, hour, minute, second, kind] = match
  const takenAt = new Date(`${day}T${hour}:${minute}:${second}Z`)
  if (Number.isNaN(takenAt.getTime())) return null
  return { kind: kind as BackupKind, takenAt }
}

/** 新しい順に並べる */
export function sortNewestFirst(entries: BackupEntry[]): BackupEntry[] {
  return [...entries].sort((a, b) => b.takenAt.getTime() - a.takenAt.getTime())
}

/** 消してよい古い分を選ぶ。月ごとに残す1つは、その月（日本時刻）でいちばん早く保存したもの */
export function expiredBackups(entries: BackupEntry[], now: Date): BackupEntry[] {
  const sorted = sortNewestFirst(entries)
  const recentFrom = now.getTime() - KEEP_DAYS * DAY_MS
  const firstOfMonth = new Map<string, string>()
  for (const entry of sorted) firstOfMonth.set(monthKey(instantToWallClock(entry.takenAt)), entry.key)
  const today = instantToWallClock(now)
  const oldestMonth = monthKey(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - KEEP_MONTHS, 1)))
  return sorted.filter((entry, index) => {
    if (index < KEEP_LATEST || entry.takenAt.getTime() >= recentFrom) return false
    const month = monthKey(instantToWallClock(entry.takenAt))
    return month < oldestMonth || firstOfMonth.get(month) !== entry.key
  })
}

/**
 * 毎日の自動の保存が動いているか。手動の分では判断しない（手動で保存できても、自動が止まっていることに気づけなくなる）。
 * 'waiting' は、はじめて保存した直後で、まだ1回目の時刻が来ていないとみられるとき
 */
export function autoBackupState(entries: BackupEntry[], now: Date): 'running' | 'waiting' | 'stopped' {
  const isRecent = (entry: BackupEntry | undefined) => entry !== undefined && now.getTime() - entry.takenAt.getTime() <= STALE_MS
  const sorted = sortNewestFirst(entries)
  const latestAuto = sorted.find((entry) => entry.kind === 'auto')
  if (latestAuto) return isRecent(latestAuto) ? 'running' : 'stopped'
  return entries.length === 0 || isRecent(sorted.at(-1)) ? 'waiting' : 'stopped'
}

/** テーブルの中身を1つのファイルの内容にまとめる。行の JSON は読み直さずに、そのままつなぐ */
export function buildBackupDocument(tables: TableDump[], takenAt: Date): string {
  const head = JSON.stringify({ format: BACKUP_FORMAT, takenAt: takenAt.toISOString(), day: dayKey(instantToWallClock(takenAt)) })
  const body = tables.map((table) => `{"name":${JSON.stringify(table.name)},"columns":${JSON.stringify(table.columns)},"count":${table.count},"rows":${table.rows}}`)
  return `${head.slice(0, -1)},"tables":[\n${body.join(',\n')}\n]}`
}

/** 親のテーブルが先に来るように並べる（復元のとき、参照先の無い行を作らないため） */
export function sortByReference(names: string[], references: { child: string; parent: string }[]): string[] {
  const waiting = new Map(names.map((name) => [name, new Set(references.filter((r) => r.child === name && r.parent !== name && names.includes(r.parent)).map((r) => r.parent))]))
  const sorted: string[] = []
  while (waiting.size > 0) {
    const ready = [...waiting].filter(([, parents]) => parents.size === 0).map(([name]) => name)
    // 互いに参照し合うテーブルがあると終わらない。残りをまとめて出し、止まらないようにする
    const next = ready.length > 0 ? ready : [...waiting.keys()]
    for (const name of next) {
      sorted.push(name)
      waiting.delete(name)
    }
    for (const parents of waiting.values()) next.forEach((name) => parents.delete(name))
  }
  return sorted
}

/** 大きさを読みやすくする（`128 KB`） */
export function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}
