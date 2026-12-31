// 集金の表の純粋関数（金額の読み方・割り方・直すときの差分・合計・文面）。
import { parseDeadline, type DeadlineCheck } from '@/lib/deadline'
import { ValidationError } from '@/lib/errors'
import { cutText, evenWidth, oneLine } from '@/lib/text'
import { formatWallClock, isPastDay } from '@/lib/wallclock'
import { displayName } from '@/features/members/members.types'
import { FEE_DIRECTIONS, type FeeDirection, type FeeEntry, type FeeEntryChanges, type FeePerson, type FeeSheetInput, type FeeSheetSummary } from './fees.types'

export const DIRECTION_LABEL: Record<FeeDirection, string> = { collect: '集める', pay: '渡す' }
/** 行の状態。集めるときは払う人、渡すときは受け取る人の側から書く */
export const SETTLED_LABEL: Record<FeeDirection, string> = { collect: '支払い済み', pay: '受け取り済み' }
export const UNSETTLED_LABEL: Record<FeeDirection, string> = { collect: '未払い', pay: '未受け取り' }

export const MAX_AMOUNT = 1_000_000
export const MAX_ENTRIES = 100
const MAX_NAME = 40
const MAX_GUEST_LINE = 100
/** 割り切れないときは、この単位に丸める（現金で渡しやすいように） */
export const SPLIT_UNIT = 10

export const formatYen = (amount: number) => `${amount.toLocaleString('ja-JP')}円`

export const isFeeDirection = (value: unknown): value is FeeDirection => FEE_DIRECTIONS.some((direction) => direction === value)
export const toFeeDirection = (value: string): FeeDirection => (isFeeDirection(value) ? value : 'collect')

// ---------- 金額 ----------
/** 「3,000円」「３０００」のような金額を読む。空なら null、読めなければ undefined */
export function parseYen(value: unknown): number | null | undefined {
  // 「円」の前の空白は、あとの trim で取る（ここで `\s*円$` と探すと、空白が何万個も続く文字で、長さの2乗の時間がかかる）
  const text = evenWidth(oneLine(value)).replace(/^[¥\\]|円$/g, '').trim()
  if (!text) return null
  if (!/^(\d+|\d{1,3}(,\d{3})+)$/.test(text)) return undefined
  const amount = Number(text.replaceAll(',', ''))
  return amount <= MAX_AMOUNT ? amount : undefined
}

function requiredYen(value: unknown, what: string): number {
  const amount = parseYen(value)
  if (amount === undefined || amount === 0) throw new ValidationError(`${what}は、1円から${formatYen(MAX_AMOUNT)}までの数字で入力してください`)
  if (amount === null) throw new ValidationError(`${what}を入力してください`)
  return amount
}

/**
 * 合計を人数で割る。金額の決まっている人の分を先に引いて、残りをほかの人で割る。
 * 割り切れないときは、集めるなら足りるように切り上げ、渡すなら合計を超えないように切り捨てる
 * @param fixed 金額の決まっている人の、金額の合計
 * @param count 割る人数
 */
export function splitAmount(total: number, fixed: number, count: number, direction: FeeDirection): number {
  const round = direction === 'collect' ? Math.ceil : Math.floor
  return round((total - fixed) / count / SPLIT_UNIT) * SPLIT_UNIT
}

// ---------- 入力 ----------
type RawFeeSheet = {
  title: unknown
  direction: unknown
  note: unknown
  deadline: unknown
  /** each = 1人あたり、split = 合計を人数で割る */
  amountMode: unknown
  amount: unknown
  /** 選んだメンバーと、その人だけの金額（空なら、みんなと同じ） */
  members: { person: FeePerson; amount: unknown }[]
  /** サイトに登録していない人 */
  guests: NamedAmount[]
}
type NamedAmount = { name: unknown; amount: unknown }
type PersonAmount = FeePerson & { amount: number }

/** 「名前 3000」の行を、名前と金額に分ける。金額が無ければ、名前だけ */
function readGuestLine(line: string): NamedAmount {
  const [, name, amount] = /^(.*?\S)[\s:：、]+([¥￥\\]?\s*[\d０-９][\d０-９,，]*\s*円?)$/.exec(line) ?? [null, line, '']
  return { name, amount }
}

/** 画面の「登録していない人」の欄を読む。1行に1人 */
export function readGuestLines(text: string): NamedAmount[] {
  // 人数の上限を超えた分は読まない（1人でも超えれば、あとで断る）
  const lines = text.split(/\r\n|\r|\n/).map(oneLine).filter(Boolean).slice(0, MAX_ENTRIES + 1)
  // 長い行を金額の形と見比べると、とても時間がかかることがある
  if (lines.some((line) => line.length > MAX_GUEST_LINE)) throw new ValidationError('登録していない人は、1行に1人ずつ入力してください')
  return lines.map(readGuestLine)
}

/** 編集の画面に入れる、登録していない人の1行。名前の終わりが数字のときは、それを金額と読まないように、必ず金額を付ける */
export const guestLine = ({ name, amount }: { name: string; amount: number }, isCommonAmount: boolean) => (isCommonAmount && !readGuestLine(name).amount ? name : `${name} ${amount}`)

/** 名前だけを書いても、名前と読めるか。終わりが数字の名前（「友達 2」）は、金額と読まれる */
export const isPlainGuest = (name: string) => !readGuestLine(name).amount

/** 「登録していない人」の欄に、まだ書いていない人だけを足す */
export function addGuestNames(text: string, names: string[]): string {
  const lines = text.split(/\r\n|\r|\n/).filter((line) => line.trim())
  const written = new Set(lines.map(oneLine).map((line) => (line.length > MAX_GUEST_LINE ? line : readGuestLine(line).name)))
  return [...lines, ...names.filter((name) => !written.has(name))].join('\n')
}

/** 名前の終わりの空白と区切りは落とす（編集の画面に戻したときに、金額との区切りと見分けられないため） */
const guestName = (rawName: unknown) => cutText(oneLine(rawName), MAX_NAME).replace(/[\s:：、,，]+$/, '')

function guestPerson(rawName: unknown): FeePerson {
  const name = guestName(rawName)
  if (!name) throw new ValidationError('登録していない人の名前を入力してください')
  return { userId: null, name }
}

const personKey = ({ userId, name }: FeePerson) => (userId ? `user:${userId}` : `name:${name}`)

/** 版に入っている、済んだ行の ID。版は、表の更新時刻と、済んだ行の ID を、空白でつないだもの */
const settledIdsIn = (version: string) => version.split(' ').slice(1)

/**
 * 編集画面を開いたあとに表が変わっていて、古い画面からは直せないか。
 * 「受け取った」が付いただけなら、直せる（付いた行は動かさない）。表が直されたときと、「受け取った」が取り消されたとき（その人が、古い画面の入力に無い）は、直せない
 * @param baseVersion 編集画面を開いたときの版
 * @param version いまの版
 */
export function isStaleFeeEdit(baseVersion: string, version: string): boolean {
  const settled = settledIdsIn(version)
  return baseVersion.split(' ')[0] !== version.split(' ')[0] || settledIdsIn(baseVersion).some((id) => !settled.includes(id))
}

/**
 * 古い画面から届いた「登録していない人」から、編集画面を開いたあとに済んだ人を外す。
 * 済んだ行は動かさないので、同じ名前の人が2人いる扱いにしない。外すのは、済んだ1行につき1人だけ（同じ名前を書き足していたら、残して断る）
 * @param input 古い画面の入力。memberIds は、選ばれていたメンバー
 * @param entries いまの表の行
 * @returns 古い画面からは直せないときは null。開いたあとに済んだ人が入力に無く、表にいない人が入力にあるとき。
 *   済んだ人の名前を直した・登録していない人をメンバーに選び直した（その逆も）のかもしれず、通すと、済んだ行と未払いの行で同じ人が2行になる
 */
export function guestsStillWaiting(
  { guests, memberIds }: { guests: NamedAmount[]; memberIds: string[] },
  baseVersion: string,
  entries: (FeePerson & { id: string; settledAt: Date | null })[]
): NamedAmount[] | null {
  const opened = settledIdsIn(baseVersion)
  // 表の行の名前も、入力と同じ形にして比べる（退会したメンバーの行は、表示名のまま残っている）
  const rows = entries.map((entry) => ({ ...entry, name: guestName(entry.name) }))
  const waiting = [...guests]
  let isMissing = false
  for (const { userId, name } of rows.filter((entry) => entry.settledAt && !opened.includes(entry.id))) {
    const found = userId ? -1 : waiting.findIndex((guest) => guestName(guest.name) === name)
    if (found !== -1) waiting.splice(found, 1)
    else if (!userId || !memberIds.includes(userId)) isMissing = true
  }
  const known = new Set(rows.map(personKey))
  const isAdded = [...memberIds.map((userId) => ({ userId, name: '' })), ...waiting.map((guest) => ({ userId: null, name: guestName(guest.name) }))].some((person) => !known.has(personKey(person)))
  return isMissing && isAdded ? null : waiting
}

/**
 * 入力を確かめて、人ごとの金額まで決める
 * @param settled 直すときの、もう済んでいる人。動かさないので結果には入れないが、合計を割るときには数える
 * @param check 渡すと、過ぎた期限を断る（直すときに、変えていない期限は通す）。保存するときは必ず渡す
 */
export function parseFeeSheetInput(raw: RawFeeSheet, settled: PersonAmount[] = [], check?: DeadlineCheck): FeeSheetInput {
  const title = oneLine(raw.title)
  if (!title) throw new ValidationError('題名を入力してください')
  if (title.length > 100) throw new ValidationError('題名は100文字以内で入力してください')
  if (!isFeeDirection(raw.direction)) throw new ValidationError('「集める」か「渡す」を選んでください')
  const note = typeof raw.note === 'string' ? raw.note.trim() : ''
  if (note.length > 2000) throw new ValidationError('説明は2000文字以内で入力してください')
  const deadline = parseDeadline(raw.deadline, '期限', check)

  const members = raw.members.map(({ person, amount }) => ({ person: { ...person, name: cutText(person.name, MAX_NAME) }, amount }))
  const guests = raw.guests.map(({ name, amount }) => ({ person: guestPerson(name), amount }))
  const seen = new Set(settled.flatMap(({ userId, name }) => (userId ? [] : [name])))
  for (const { person } of guests) {
    if (seen.has(person.name)) throw new ValidationError(`「${person.name}」が2人います。見分けられる名前にしてください`)
    seen.add(person.name)
  }
  const people = [...members, ...guests]
  if (people.length + settled.length === 0) throw new ValidationError('人を1人以上選んでください')
  if (people.length + settled.length > MAX_ENTRIES) throw new ValidationError(`1つの表に入れられるのは${MAX_ENTRIES}人までです`)
  const settledTotal = settled.reduce((total, { amount }) => total + amount, 0)
  return { title, direction: raw.direction, note: note || null, deadline, entries: withAmounts(people, raw.direction, raw.amountMode, raw.amount, settledTotal) }
}

/** 金額の決まっていない人に、1人あたりの金額か、合計を割った金額を入れる */
function withAmounts(people: { person: FeePerson; amount: unknown }[], direction: FeeDirection, mode: unknown, rawAmount: unknown, settledTotal: number): PersonAmount[] {
  const own = people.map(({ person, amount }) => (parseYen(amount) === null ? null : requiredYen(amount, `${person.name} さんの金額`)))
  const rest = own.filter((amount) => amount === null).length
  const fixed = own.reduce<number>((total, amount) => total + (amount ?? 0), settledTotal)
  const same = rest === 0 ? 0 : mode === 'split' ? splitShare(requiredYen(rawAmount, '合計'), fixed, rest, direction) : requiredYen(rawAmount, '金額')
  return people.map(({ person }, i) => ({ ...person, amount: own[i] ?? same }))
}

function splitShare(total: number, fixed: number, count: number, direction: FeeDirection): number {
  if (fixed >= total) throw new ValidationError(`金額の決まっている人の分が${formatYen(fixed)}で、合計の${formatYen(total)}に届いています。金額を確かめてください`)
  const share = splitAmount(total, fixed, count, direction)
  if (share === 0) throw new ValidationError('合計を人数で割ると、1人の分が0円になります。金額を確かめてください')
  return share
}

// ---------- 直す ----------
/** いまの行（済んだ人を除く）と、入力された行の違い */
export function feeEntryChanges(current: Pick<FeeEntry, 'id' | 'userId' | 'name' | 'amount'>[], next: PersonAmount[]): FeeEntryChanges {
  const wanted = new Map(next.map((entry) => [personKey(entry), entry]))
  const changes: FeeEntryChanges = { add: [], update: [], removeIds: [] }
  for (const entry of current) {
    const after = wanted.get(personKey(entry))
    // 同じ名前の行が2つあるとき（同じ名前のメンバーを消したあと）に、1つの入力を2行で使わない
    wanted.delete(personKey(entry))
    if (!after) changes.removeIds.push(entry.id)
    else if (after.amount !== entry.amount || after.name !== entry.name) changes.update.push({ id: entry.id, name: after.name, amount: after.amount })
  }
  return { ...changes, add: [...wanted.values()] }
}

/** 編集の画面に入れておく、みんなの金額。まだ済んでいない人の中で、いちばん多い金額（全員済んでいれば、全員の中で） */
export function commonAmount(entries: CountedEntry[]): number | null {
  const waiting = unsettled(entries)
  const counts = new Map<number, number>()
  for (const { amount } of waiting.length > 0 ? waiting : entries) counts.set(amount, (counts.get(amount) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
}

// ---------- 合計 ----------
type CountedEntry = Pick<FeeEntry, 'amount' | 'settledAt'>
const sum = (entries: CountedEntry[]) => entries.reduce((total, entry) => total + entry.amount, 0)
const unsettled = <T extends CountedEntry>(entries: T[]) => entries.filter((entry) => !entry.settledAt)

/** 表の合計と、済んだ額・残りの額と人数 */
export function feeTotals(entries: CountedEntry[]): { total: number; settled: number; rest: number; restCount: number } {
  const waiting = unsettled(entries)
  const [total, rest] = [sum(entries), sum(waiting)]
  return { total, settled: total - rest, rest, restCount: waiting.length }
}

export type FeeBalance = { key: string; name: string; toPay: number; toReceive: number }

/** 人ごとの、まだ済んでいない額の合計。残っている人だけ。額の多い順 */
export function feeBalances(sheets: Pick<FeeSheetSummary, 'direction' | 'entries'>[]): FeeBalance[] {
  const balances = new Map<string, FeeBalance>()
  for (const { direction, entries } of sheets) {
    for (const entry of unsettled(entries)) {
      const key = personKey(entry)
      const balance = balances.get(key) ?? { key, name: entry.name, toPay: 0, toReceive: 0 }
      balance[direction === 'collect' ? 'toPay' : 'toReceive'] += entry.amount
      balances.set(key, balance)
    }
  }
  return [...balances.values()].sort((a, b) => b.toPay + b.toReceive - (a.toPay + a.toReceive) || a.name.localeCompare(b.name, 'ja'))
}

/** 見ている人の、まだ済んでいない行。無ければ undefined */
export const ownUnsettled = <T extends Pick<FeeSheetSummary, 'entries'>>(sheet: T, viewerId: string) => sheet.entries.find((entry) => entry.userId === viewerId && !entry.settledAt)

/** 期限を過ぎても、払っていない人が残っている集金か */
export const isOverdue = (sheet: Pick<FeeSheetSummary, 'direction' | 'deadline' | 'entries'>, now: Date) =>
  sheet.direction === 'collect' && sheet.deadline !== null && isPastDay(sheet.deadline, now) && unsettled(sheet.entries).length > 0

/**
 * 「受け取った」を付けられるか・取り消せるか。集めるときは、受け取る側の管理者だけ。
 * 渡すときは、受け取る本人も付けられる。取り消せるのは、自分で付けた印だけ（管理者が付けた記録を消さない）
 */
export const canSettle = (viewer: { id: string; isAdmin: boolean }, direction: FeeDirection, entry: Pick<FeeEntry, 'userId' | 'settledBy'>, settled: boolean) =>
  viewer.isAdmin || (direction === 'pay' && entry.userId === viewer.id && (settled || entry.settledBy?.id === viewer.id))

/** 「受け取った」を押した人。消されたメンバーは名前が残らない */
export const settlerName = ({ settledBy }: Pick<FeeEntry, 'settledBy'>) => (settledBy ? displayName(settledBy) : '退会した人')

// ---------- お知らせの文面 ----------
type FeeHeadline = Pick<FeeSheetSummary, 'title' | 'deadline'>
const deadlineLines = ({ deadline }: FeeHeadline) => (deadline ? [`期限: ${formatWallClock(deadline, 'shortDate')}`] : [])

/** 1人分の、題名・金額・期限 */
export const feeHeadline = (sheet: FeeHeadline, amount: number) => [sheet.title, `金額: ${formatYen(amount)}`, ...deadlineLines(sheet)].join('\n')

/** 表に入っているメンバーだけに絞って、その人の金額の入った本文を付ける */
export function feeRecipients<T extends { id: string }>(members: T[], entries: Pick<FeeEntry, 'userId' | 'amount'>[], lines: (amount: number) => string[]): (T & { lines: string[] })[] {
  const amounts = new Map(entries.map(({ userId, amount }) => [userId, amount]))
  return members.flatMap((member) => {
    const amount = amounts.get(member.id)
    return amount === undefined ? [] : [{ ...member, lines: lines(amount) }]
  })
}

/**
 * まだ済んでいない人への、催促の文面
 * @param senderId 文面を送る人。本人の行は書かない（自分あての催促にしない）
 */
export function buildFeeReminderText(sheet: FeeHeadline & Pick<FeeSheetSummary, 'direction' | 'entries'>, url: string, senderId: string): string {
  return [
    `【${sheet.direction === 'collect' ? '集金' : 'お金の受け取り'}】${sheet.title}`,
    '',
    sheet.direction === 'collect' ? '未払いの方は支払いをお願いします。' : '未受け取りの方は声をかけてください。',
    ...unsettled(sheet.entries).filter((entry) => entry.userId !== senderId).map((entry) => `${entry.name}さん ${formatYen(entry.amount)}`),
    ...deadlineLines(sheet),
    '',
    url,
  ].join('\n')
}
