// 道具（AI が使える操作）の形と、書くときの小さな補助。
import { ValidationError } from '@/lib/errors'
import type { Actor } from '@/lib/session'
import type { ChatFile, Confirmation } from '../assistant.types'

export type ToolInput = Record<string, unknown>

export type ToolContext = {
  /** 頼んだ人。どの操作も、この人の権限で行う */
  actor: Actor
  now: Date
  /** 会話の中で選ばれた写真と動画 */
  files: ChatFile[]
  /** 待たずに進めてよい処理（お知らせメールなど）を預ける */
  defer: (name: string, task: () => Promise<void>) => void
}

export type ToolOutcome = {
  /** AI に返す結果 */
  result: unknown
  /** 画面に出す「行ったこと」。調べただけのときは無し */
  done?: { label: string; href: string | null }
}

export type Prepared = {
  /** 実行する前に利用者へ見せる内容。保存される項目は、すべてここに出す。無ければ、確かめずに実行する */
  confirm?: Confirmation
  /** 確認の要らない書き込みの説明。確認の要る操作と一緒に選ばれたとき、枠に「一緒に実行する操作」として出す */
  also?: string
  run: () => Promise<ToolOutcome>
}

export type AssistantTool = {
  name: string
  description: string
  /** 入力の形（JSON Schema） */
  properties: Record<string, unknown>
  required?: string[]
  /** 管理者だけに渡す道具。渡さないだけでは守りにならないので、service でも必ず確かめる */
  adminOnly?: boolean
  /** サイト管理者だけに渡す道具 */
  siteAdminOnly?: boolean
  /** 画面に出す「いましていること」 */
  status: string
  /** データを書き換えるか（二重に実行しないように守る） */
  writes: boolean
  /** 入力を確かめて、実行の準備をする。ここでは書き込まない */
  prepare: (ctx: ToolContext, input: ToolInput) => Promise<Prepared>
}

/** 調べるだけの道具を作る */
export function readTool(tool: Omit<AssistantTool, 'writes' | 'prepare'> & { read: (ctx: ToolContext, input: ToolInput) => Promise<unknown> }): AssistantTool {
  const { read, ...rest } = tool
  return { ...rest, writes: false, prepare: async (ctx, input) => ({ run: async () => ({ result: await read(ctx, input) }) }) }
}

/** 空でない文字列として取り出す */
export function requiredText(input: ToolInput, name: string): string {
  const value = input[name]
  if (typeof value !== 'string' || !value.trim()) throw new ValidationError(`${name} を指定してください`)
  return value.trim()
}

/** 指定があるときだけ文字列として取り出す。null は「空にする」 */
export function optionalText(input: ToolInput, name: string): string | undefined {
  const value = input[name]
  if (value === null) return ''
  return typeof value === 'string' ? value : undefined
}

export function textList(input: ToolInput, name: string): string[] | undefined {
  const value = input[name]
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : undefined
}

/** 変わる項目だけを「前 → 後」で並べる */
export function changedRows(rows: { label: string; before: string; after: string }[]): { label: string; value: string }[] {
  return rows.filter((row) => row.before !== row.after).map((row) => ({ label: row.label, value: `${row.before || '（なし）'} → ${row.after || '（なし）'}` }))
}

/** 時刻まで指定された日時かどうかを確かめる（時刻が無いと 0:00 になり、間違ったまま全員に知らせてしまう） */
export function assertDateTimes(values: unknown[]): void {
  if (!values.every((value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value))) {
    throw new ValidationError('日時は 2027-01-11T19:00 の形で、時刻まで指定してください。時刻が分からなければ、利用者に聞いてください')
  }
}

/** コメントの本文を取り出す（書ける長さは、画面から書くときと同じ） */
export function commentText(input: ToolInput): string {
  const content = requiredText(input, 'content')
  if (content.length > 1000) throw new ValidationError('コメントは1000文字以内で入力してください')
  return content
}

export const MAIL_WARNING = 'メンバー全員にお知らせメールが届きます'

// ---------- 入力の形でよく使うもの ----------
export const KIND_SCHEMA = { type: 'string', enum: ['activity', 'event'], description: 'activity = 活動（練習など）、event = イベント（ライブ・合宿など）' }
export const ID_SCHEMA = { type: 'string', description: '対象の id。調べる道具の結果にある値を使う' }
export const DATETIME_SCHEMA = { type: 'string', description: '日本時間の日時。例: 2027-01-11T19:00' }
