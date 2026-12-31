// 集金の表に関するユースケース（手順と認可）。
import { assertAdmin } from '@/lib/authorize'
import { ForbiddenError, NotFoundError, UpdatedSinceOpenedError, ValidationError } from '@/lib/errors'
import { log } from '@/lib/logging/logger'
import { sendNotice } from '@/lib/notifications'
import { isAdminRole } from '@/lib/roles'
import type { Actor } from '@/lib/session'
import { listActiveMembers, listNotificationRecipients } from '@/features/members/members.service'
import { displayName } from '@/features/members/members.types'
import { canSettle, feeEntryChanges, feeHeadline, feeRecipients, formatYen, guestsStillWaiting, isPlainGuest, isStaleFeeEdit, parseFeeSheetInput, readGuestLines } from './fees.logic'
import { createFeeSheet, deleteFeeSheet, findFeeSheet, findFeeSheets, findLastGuests, setEntrySettled, updateFeeSheet, withLockedFeeSheet } from './fees.repository'
import type { FeeSheetDetail, FeeSheetInput, FeeSheetSummary } from './fees.types'

type FeeSheetFields = Parameters<typeof parseFeeSheetInput>[0]
/** 画面から届く値。members は、選んだメンバーの ID と、その人だけの金額。guests は、欄に書かれたままの文字でもよい */
type RawFeeSheet = Omit<FeeSheetFields, 'members' | 'guests'> & { members: { userId: string; amount: unknown }[]; guests: FeeSheetFields['guests'] | string }

const MISSING = '集金の表が見つかりませんでした'

function present(sheet: FeeSheetDetail | null): FeeSheetDetail {
  if (!sheet) throw new NotFoundError(MISSING)
  return sheet
}

export function listFeeSheets(_viewer: Actor): Promise<FeeSheetSummary[]> {
  return findFeeSheets()
}

export async function getFeeSheet(_viewer: Actor, id: string): Promise<FeeSheetDetail> {
  return present(await findFeeSheet(id))
}

/** 前回の表に入れた、登録していない人の名前。そのあとメンバーになった人と、名前だけでは金額と読まれる人は除く */
export async function listLastGuests(actor: Actor): Promise<string[]> {
  assertAdmin(actor)
  const members = new Set((await listActiveMembers()).map(displayName))
  return (await findLastGuests()).filter((name) => !members.has(name) && isPlainGuest(name))
}

/**
 * 選んだメンバーを、いまの名前にして読む。同じ人が2回届いても1行にする
 * @param now 過ぎた期限を断るための、現在の時刻
 * @param sheet 直すときの、いまの表。期限を変えていなければ、過ぎていても通す
 */
function readInput(raw: RawFeeSheet, activeMembers: Awaited<ReturnType<typeof listActiveMembers>>, now: Date, sheet?: FeeSheetDetail): FeeSheetInput {
  const members = new Map(activeMembers.map((member) => [member.id, member]))
  const settled = (sheet?.entries ?? []).filter((entry) => entry.settledAt)
  const settledIds = new Set(settled.map((entry) => entry.userId))
  const chosen = new Map(raw.members.filter(({ userId }) => !settledIds.has(userId)).map((member) => [member.userId, member]))
  const input = parseFeeSheetInput(
    {
      ...raw,
      guests: typeof raw.guests === 'string' ? readGuestLines(raw.guests) : raw.guests,
      members: [...chosen.values()].map(({ userId, amount }) => {
        const member = members.get(userId)
        if (!member) throw new ValidationError('選んだメンバーが見つかりません。ページを読み込み直してください')
        return { person: { userId, name: displayName(member) }, amount }
      }),
    },
    settled,
    { now, current: sheet?.deadline ?? null }
  )
  // メンバーを名前で足すと、本人のホームにもメールにも出ない。すでに表にいる人は、あとから同じ名前のメンバーが増えただけなので断らない
  const memberNames = new Set(activeMembers.map(displayName))
  const known = new Set((sheet?.entries ?? []).flatMap((entry) => (entry.userId ? [] : [entry.name])))
  const mistaken = input.entries.find((entry) => !entry.userId && memberNames.has(entry.name) && !known.has(entry.name))
  if (mistaken) throw new ValidationError(`「${mistaken.name}」はメンバーにいます。メンバーの中から選んでください（別の人なら、見分けられる名前にしてください）`)
  return input
}

/** 保存する前に、入力を確かめて、人ごとの金額まで決める */
export async function readFeeSheetInput(actor: Actor, raw: RawFeeSheet, now: Date = new Date()): Promise<FeeSheetInput> {
  assertAdmin(actor)
  return readInput(raw, await listActiveMembers(), now)
}

export async function createFeeSheetAsAdmin(actor: Actor, raw: RawFeeSheet, now: Date = new Date()): Promise<string> {
  return createFeeSheet(await readFeeSheetInput(actor, raw, now), actor.id)
}

/** 表を直す。済んだ人の行は動かさない（直すときは、先に取り消す） */
export async function updateFeeSheetAsAdmin(actor: Actor, id: string, raw: RawFeeSheet, baseVersion: string, now: Date = new Date()): Promise<void> {
  assertAdmin(actor)
  const members = await listActiveMembers()
  await withLockedFeeSheet(id, async (tx, found) => {
    const sheet = present(found)
    // 開いたあとに「受け取った」が付いただけなら、断らない（管理者の入力を、メンバーの操作で無駄にしない）
    if (isStaleFeeEdit(baseVersion, sheet.version)) throw new UpdatedSinceOpenedError('表')
    const memberIds = raw.members.map((member) => member.userId)
    const guests = guestsStillWaiting({ guests: typeof raw.guests === 'string' ? readGuestLines(raw.guests) : raw.guests, memberIds }, baseVersion, sheet.entries)
    // 済んだ人を、別の名前や別の選び方に直していたときは、どの行のことか分からない
    if (!guests) throw new UpdatedSinceOpenedError('表')
    const { entries, ...input } = readInput({ ...raw, guests }, members, now, sheet)
    const waiting = sheet.entries.filter((entry) => !entry.settledAt)
    if (sheet.direction !== input.direction && waiting.length < sheet.entries.length) {
      throw new ValidationError('済んだ人がいるので、「集める」と「渡す」を変えられません。先に、表のページで取り消してください')
    }
    await updateFeeSheet(tx, id, input, feeEntryChanges(waiting, entries))
  })
}

export async function deleteFeeSheetAsAdmin(actor: Actor, id: string): Promise<void> {
  assertAdmin(actor)
  const sheet = present(await findFeeSheet(id))
  await deleteFeeSheet(sheet.id)
  log.info('fee.delete', { sheetId: sheet.id, userId: actor.id })
}

/** 「受け取った」を付ける・取り消す相手。amount は画面に出ていた金額 */
type SettleTarget = { sheetId: string; entryId: string; amount: number }

/** 「受け取った」を付ける・取り消す。もう付いているときは、付けた人と時刻を変えない */
export async function settleFeeEntry(actor: Actor, { sheetId, entryId, amount }: SettleTarget, settled: boolean, now: Date): Promise<void> {
  await withLockedFeeSheet(sheetId, async (tx, found) => {
    const sheet = present(found)
    const entry = sheet.entries.find((row) => row.id === entryId)
    if (!entry) throw new NotFoundError('この人は表から外されました。ページを読み込み直してください')
    if (!canSettle({ id: actor.id, isAdmin: isAdminRole(actor.role) }, sheet.direction, entry, settled)) throw new ForbiddenError()
    if (settled === Boolean(entry.settledAt)) return
    // 開いている間に金額が直されていたら、受け取っていない額で済みにしない
    if (settled && entry.amount !== amount) throw new ValidationError(`${entry.name} さんの金額が${formatYen(entry.amount)}に変わっています。ページを読み込み直してください`)
    await setEntrySettled(tx, entryId, settled ? { at: now, byId: actor.id } : null)
    log.info(settled ? 'fee.settle' : 'fee.unsettle', { sheetId, entryId, userId: actor.id })
  })
}

// ---------- お知らせメール ----------

/** 作った表に入っている人へ、自分の金額を知らせる。作った本人には送らない */
export async function notifyFeeSheetCreated(actorId: string, id: string): Promise<void> {
  const sheet = await findFeeSheet(id)
  if (!sheet) return
  const collect = sheet.direction === 'collect'
  const hint = collect ? '払ったことは、受け取った管理者が付けます。' : '受け取ったら、ページで「受け取った」を押してください。'
  await sendNotice(
    feeRecipients(await listNotificationRecipients(actorId), sheet.entries, (amount) => [feeHeadline(sheet, amount), ...(sheet.note ? [sheet.note] : []), hint]),
    { subject: `【BOLD軽音】${collect ? '集金' : 'お金の受け取り'}「${sheet.title}」`, lines: [], linkLabel: '表を見る', path: `/fees/${id}` }
  )
}
