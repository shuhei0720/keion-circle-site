// 集金の表のデータベースの読み書き。
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { PERSON_SELECT } from '@/features/members/members.types'
import { toFeeDirection } from './fees.logic'
import type { FeeEntry, FeeEntryChanges, FeeSheetDetail, FeeSheetInput, FeeSheetSummary } from './fees.types'

/** トランザクションの中でも外でも使えるようにする */
type FeeTx = Prisma.TransactionClient

/** 入れた順に並べる */
const ENTRY_ORDER = [{ createdAt: 'asc' }, { id: 'asc' }] satisfies Prisma.FeeEntryOrderByWithRelationInput[]
const SUMMARY_ENTRY = { id: true, userId: true, name: true, amount: true, settledAt: true } as const
const SUMMARY_SELECT = { id: true, title: true, direction: true, deadline: true, createdAt: true, entries: { orderBy: ENTRY_ORDER, select: SUMMARY_ENTRY } } as const

export async function findFeeSheets(limit = 200): Promise<FeeSheetSummary[]> {
  const rows = await prisma.feeSheet.findMany({ orderBy: { createdAt: 'desc' }, take: limit, select: SUMMARY_SELECT })
  return rows.map((row) => ({ ...row, direction: toFeeDirection(row.direction) }))
}

/** 登録していない人がいる、いちばん新しい表の、その人たちの名前 */
export async function findLastGuests(): Promise<string[]> {
  const sheet = await prisma.feeSheet.findFirst({ where: { entries: { some: { userId: null } } }, orderBy: { createdAt: 'desc' }, select: { entries: { where: { userId: null }, orderBy: ENTRY_ORDER, select: { name: true } } } })
  return sheet?.entries.map((entry) => entry.name) ?? []
}

/** 期限が期間内の、集める表（before は含まない） */
export async function findCollectionsDue({ from, before }: { from: Date; before: Date }) {
  const rows = await prisma.feeSheet.findMany({ where: { direction: 'collect', deadline: { gte: from, lt: before } }, orderBy: { deadline: 'asc' }, select: SUMMARY_SELECT })
  return rows.map((row) => ({ ...row, deadline: row.deadline! }))
}

export async function findFeeSheet(id: string, tx: FeeTx = prisma): Promise<FeeSheetDetail | null> {
  const row = await tx.feeSheet.findUnique({
    where: { id },
    select: { ...SUMMARY_SELECT, note: true, updatedAt: true, user: { select: PERSON_SELECT }, entries: { orderBy: ENTRY_ORDER, select: { ...SUMMARY_ENTRY, settledBy: { select: PERSON_SELECT } } } },
  })
  if (!row) return null
  const { updatedAt, user, ...sheet } = row
  // 「受け取った」は表の更新時刻を変えないので、済んだ人も版に入れる。古い画面から直せるかは isStaleFeeEdit が決める（取り消された人を、古い画面から消さないように）
  const version = [updatedAt.toISOString(), ...sheet.entries.filter((entry) => entry.settledAt).map((entry) => entry.id)].join(' ')
  return { ...sheet, version, direction: toFeeDirection(sheet.direction), createdBy: user }
}

/** 入れた順に並ぶように、1ミリ秒ずつずらす */
const inOrder = (entries: FeeSheetInput['entries']) => {
  const start = Date.now()
  return entries.map((entry, i) => ({ ...entry, createdAt: new Date(start + i) }))
}

export async function createFeeSheet({ entries, ...sheet }: FeeSheetInput, userId: string): Promise<string> {
  const { id } = await prisma.feeSheet.create({ data: { ...sheet, userId, entries: { create: inOrder(entries) } }, select: { id: true } })
  return id
}

/**
 * 表の行を押さえてから、中身を読んで処理する。
 * 「直す」と「受け取った」が同時に来たときに、1つずつ順番に行うため（済んだ人を外してしまうのを防ぐ）。
 */
export function withLockedFeeSheet<T>(id: string, run: (tx: FeeTx, sheet: FeeSheetDetail | null) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "FeeSheet" WHERE "id" = ${id} FOR UPDATE`
    return run(tx, await findFeeSheet(id, tx))
  })
}

export async function updateFeeSheet(tx: FeeTx, id: string, sheet: Omit<FeeSheetInput, 'entries'>, { add, update, removeIds }: FeeEntryChanges): Promise<void> {
  await tx.feeSheet.update({ where: { id }, data: sheet })
  await tx.feeEntry.deleteMany({ where: { sheetId: id, id: { in: removeIds } } })
  for (const { id: entryId, name, amount } of update) await tx.feeEntry.update({ where: { id: entryId }, data: { name, amount } })
  if (add.length > 0) await tx.feeEntry.createMany({ data: inOrder(add).map((entry) => ({ ...entry, sheetId: id })) })
}

export async function setEntrySettled(tx: FeeTx, entryId: FeeEntry['id'], settled: { at: Date; byId: string } | null): Promise<void> {
  await tx.feeEntry.update({ where: { id: entryId }, data: { settledAt: settled?.at ?? null, settledById: settled?.byId ?? null } })
}

export async function deleteFeeSheet(id: string): Promise<void> {
  await prisma.feeSheet.deleteMany({ where: { id } })
}
