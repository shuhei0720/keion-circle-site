// 道具（AI が使える操作）の形と、書くときの小さな補助。
import { ValidationError } from '@/lib/errors'
import type { Actor } from '@/lib/session'
import { INSTRUMENT_NAME_MAX, SONG_INSTRUMENTS, instrumentName, partMark } from '@/features/schedule/schedule.logic'
import type { ChatFile, Confirmation } from '../assistant.types'
import type { Question } from '../questions.logic'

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
  /** 利用者への質問。答えが届くまで止まる */
  ask?: Question[]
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

/** 変わる項目だけを「前 → 後」で並べる。何行もある文章は、境目が読み取れないので、前と後を分ける */
export function changedRows(rows: { label: string; before: string; after: string }[]): { label: string; value: string }[] {
  return rows
    .filter((row) => row.before !== row.after)
    .flatMap((row) => {
      const [before, after] = [row.before || '（なし）', row.after || '（なし）']
      if (!`${before}${after}`.includes('\n')) return [{ label: row.label, value: `${before} → ${after}` }]
      return [{ label: `前の${row.label}`, value: before }, { label: `新しい${row.label}`, value: after }]
    })
}

/** 何行もあるもの（URL の付いた曲）は、→ でつなぐと境目が読み取れない */
const changedText = (before: string, after: string) => (`${before}${after}`.includes('\n') ? `変える前: ${before}\n変えた後: ${after}` : `変える: ${before} → ${after}`)

type ListItem = {
  /** 前と後で同じものかを見分けるもの（曲なら題名）。省略すると、文字の全部 */
  key?: string
  text: string
}

/**
 * 一覧の項目の変更を、足すもの・外すものだけで書く。前と後の全部を並べると、どれが変わるのか読み取れない。
 * 変わらなければ空（枠に出さない）
 * @param ordered 並び順に意味があるか（課題曲）。並びが変わるときは、後の並びも書く
 */
export function listRow(label: string, before: ListItem[], after: ListItem[], ordered = false): { label: string; value: string }[] {
  const keyOf = (item: ListItem) => item.key ?? item.text
  const [old, next] = [before, after].map((items) => new Map(items.map((item) => [keyOf(item), item.text])))
  // 見分けられないものが2つあるときは、書き分けられないので全部を並べる
  if (old.size < before.length || next.size < after.length) {
    const all = (items: ListItem[]) => items.map((item) => item.text).join('\n')
    return changedRows([{ label, before: all(before), after: all(after) }])
  }
  const added = after.filter((item) => !old.has(keyOf(item)))
  const removed = before.filter((item) => !next.has(keyOf(item)))
  const changed = after.filter((item) => old.has(keyOf(item)) && old.get(keyOf(item)) !== item.text)
  // 残るものを前の順に並べて、足すものを最後に付けた並び。これと違えば、並びも変わる
  const expected = [...before.filter((item) => next.has(keyOf(item))), ...added].map(keyOf)
  const order = after.map(keyOf)
  const lines = [
    // 枠の中は動かして読むので、見落とすと困るものを先に書く
    ...removed.map((item) => `外す: ${item.text}`),
    ...changed.map((item) => changedText(old.get(keyOf(item)) ?? '', item.text)),
    ...added.map((item) => `足す: ${item.text}`),
    ...(ordered && order.some((key, i) => key !== expected[i]) ? [`並び: ${order.join('、')}`] : []),
  ]
  return lines.length > 0 ? [{ label, value: lines.join('\n') }] : []
}

/** 時刻まで指定された日時かどうかを確かめる（時刻が無いと 0:00 になり、間違ったまま全員に知らせてしまう） */
export function assertDateTimes(values: unknown[]): void {
  if (!values.every((value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value))) {
    throw new ValidationError('日時は 2027-01-11T19:00 の形で、時刻まで指定してください。時刻が分からなければ、利用者に聞いてください')
  }
}

/** コメントの本文を取り出す（書ける長さは、画面から書くときと同じ） */
export function commentText(input: ToolInput): string {
  const content = requiredText(input, 'content')
  if (content.length > 1000) throw new ValidationError('コメントは1000文字以内で入力してください')
  return content
}

/** 変える道具の、文章の欄。書き足すつもりで一部だけを渡すと、前の文が消える */
export const WHOLE_TEXT_SCHEMA = { type: 'string', description: '文章の全体。書き足すときは、今の文を調べて、その文も含めて渡す' }

/** 担当に入る道具の説明に付ける。楽器を言い直されたとき、前の担当が残ることに気づけるようにする */
export const KEEPS_PARTS = '前に入った担当は残り、道具では外せない。結果の my_parts は、その曲で入っている担当の全部。楽器を言い直されて2つになったら、要らないほうを画面で外すように伝える'

export const MAIL_WARNING = 'メンバー全員にお知らせメールが届きます'

// ---------- 入力の形でよく使うもの ----------
export const KIND_SCHEMA = { type: 'string', enum: ['activity', 'event'], description: 'activity = 練習（合宿・ゲネプロも）、event = ライブ（「イベント」と言われたときも、これ）' }
/** 担当の楽器。結果に出る印（絵文字）と、画面での名前を並べる。一覧に無い楽器は、名前を書ける（保存の側の songInstrument が整える） */
export const INSTRUMENT_SCHEMA = {
  type: 'string',
  description: `次の値のどれか: ${SONG_INSTRUMENTS.map((key) => `${key} = ${partMark(key)}（${instrumentName(key)}）`).join('、')}。この中に無い楽器は、other にせず、楽器の名前をそのまま書く（${INSTRUMENT_NAME_MAX}文字まで。例: タンバリン）。何の楽器か分からないときだけ other`,
}
export const ID_SCHEMA = { type: 'string', description: '対象の id。調べる道具の結果にある値を使う' }
export const AFTER_PARTY_SCHEMA = { type: 'string', enum: ['yes', 'no', 'undecided'], description: '懇親会（打ち上げ・飲み会）があるか。yes = あり、no = なし、undecided = 未定に戻す。言われたときだけ書く' }

/** AFTER_PARTY_SCHEMA の値を取り出す。省かれたら undefined。知らない値を「未定」と読むと、言われた「あり」が消える */
export function afterPartyInput(input: ToolInput): string | undefined {
  const value = input.after_party
  if (value === undefined || value === null) return undefined
  if (typeof value === 'string' && AFTER_PARTY_SCHEMA.enum.includes(value)) return value
  throw new ValidationError('after_party は yes・no・undecided のどれかで指定してください')
}

export const DATETIME_SCHEMA = { type: 'string', description: '日本時間の日時。例: 2027-01-11T19:00' }
