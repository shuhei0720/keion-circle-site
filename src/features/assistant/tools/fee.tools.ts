// 集金の表を調べる・作る・「受け取った」を付ける道具。取り消し・変更・削除は渡さない（docs/adr/0006-assistant-never-deletes.md）。
import { ValidationError } from '@/lib/errors'
import { formatInstant } from '@/lib/wallclock'
import { isAdminRole } from '@/lib/roles'
import { DIRECTION_LABEL, SETTLED_LABEL, UNSETTLED_LABEL, canSettle, feeBalances, feeTotals, formatYen, isOverdue, ownUnsettled, settlerName } from '@/features/fees/fees.logic'
import { createFeeSheetAsAdmin, getFeeSheet, listFeeSheets, notifyFeeSheetCreated, readFeeSheetInput, settleFeeEntry } from '@/features/fees/fees.service'
import { FEE_DIRECTIONS, type FeeSheetSummary } from '@/features/fees/fees.types'
import { findMembersByName } from './member-names'
import { deadlineLabel } from './poll.tools'
import { ID_SCHEMA, readTool, requiredText, textList, type AssistantTool, type Prepared, type ToolContext, type ToolInput } from './tool'

export const feePath = (id: string) => `/fees/${id}`

export function describeFeeSheet(sheet: FeeSheetSummary, viewerId: string, now: Date) {
  const totals = feeTotals(sheet.entries)
  const own = ownUnsettled(sheet, viewerId)
  return {
    id: sheet.id,
    path: feePath(sheet.id),
    title: sheet.title,
    type: DIRECTION_LABEL[sheet.direction],
    deadline: sheet.deadline ? `${deadlineLabel(sheet.deadline)}${isOverdue(sheet, now) ? '（過ぎている）' : ''}` : null,
    people: sheet.entries.length,
    total: formatYen(totals.total),
    rest: totals.restCount === 0 ? '全員済み' : `${totals.restCount}名・${formatYen(totals.rest)}`,
    mine: own ? `${UNSETTLED_LABEL[sheet.direction]} ${formatYen(own.amount)}` : null,
  }
}

const nameAndAmount = (entry: { name: string; amount: number }) => `${entry.name} ${formatYen(entry.amount)}`

type NamedAmount = { name: string; amount: string }

/** `[{ name, amount }]` の形の指定を読む。金額が無ければ空文字 */
function namedAmounts(input: ToolInput, key: string): NamedAmount[] {
  const list = Array.isArray(input[key]) ? input[key] : []
  return list.map((item) => {
    const { name, amount } = (item ?? {}) as ToolInput
    if (typeof name !== 'string' || !name.trim()) throw new ValidationError(`${key} の name を指定してください`)
    return { name: name.trim(), amount: amount === undefined || amount === null ? '' : String(amount) }
  })
}

const PEOPLE_SCHEMA = (description: string) => ({
  type: 'array',
  description,
  items: { type: 'object', properties: { name: { type: 'string' }, amount: { type: 'integer', description: 'この人だけ金額が違うときだけ指定する（円）' } }, required: ['name'] },
})

export const feeTools: AssistantTool[] = [
  readTool({
    name: 'list_fee_sheets',
    description: '集金の表（スタジオ代などを集める表と、補助などをメンバーへ渡す表）の一覧と、まだ済んでいない人（not_settled）、人ごとの残りの合計を調べる。mine は、頼んだ人がまだ済んでいない分（表に入っていないか、済んでいれば null）。',
    properties: { only_open: { type: 'boolean', description: 'true なら、まだ済んでいない人がいる表だけ' } },
    status: '集金の表を確認中',
    read: async ({ actor, now }, input) => {
      const all = await listFeeSheets(actor)
      const sheets = input.only_open === true ? all.filter((sheet) => feeTotals(sheet.entries).restCount > 0) : all
      return {
        total: sheets.length,
        // 表が多いと後ろが切れるので、合計を先に書く
        rest_by_person: feeBalances(all).map(({ name, toPay, toReceive }) => ({ name, to_pay: formatYen(toPay), to_receive: formatYen(toReceive) })),
        fee_sheets: sheets.slice(0, 30).map((sheet) => ({ ...describeFeeSheet(sheet, actor.id, now), not_settled: sheet.entries.filter((entry) => !entry.settledAt).map(nameAndAmount) })),
      }
    },
  }),
  readTool({
    name: 'get_fee_sheet',
    description: '集金の表1件の中身（だれがいくらで、済んでいるかと、払い方などのメモ）を調べる。',
    properties: { id: ID_SCHEMA },
    required: ['id'],
    status: '集金の表を確認中',
    read: async ({ actor, now }, input) => {
      const sheet = await getFeeSheet(actor, requiredText(input, 'id'))
      return {
        ...describeFeeSheet(sheet, actor.id, now),
        note: sheet.note,
        entries: sheet.entries.map((entry) => ({
          name: entry.name,
          amount: formatYen(entry.amount),
          state: entry.settledAt ? `${SETTLED_LABEL[sheet.direction]}（${formatInstant(entry.settledAt, 'date')}、${settlerName(entry)} が記録）` : UNSETTLED_LABEL[sheet.direction],
        })),
        edit_path: isAdminRole(actor.role) ? `${feePath(sheet.id)}/edit` : null,
      }
    },
  }),
  {
    name: 'create_fee_sheet',
    description:
      '集金の表を作る。作ると、表に入れたメンバーに、自分の金額の書かれたお知らせメールが届く。作った表を直すのは、表の編集画面から（道具では直せない）。予定に参加した人から集めるときは、get_schedule で参加の人の名前を調べて members に入れる。実行の前に、画面で利用者の確認が入る。',
    properties: {
      title: { type: 'string', description: '100文字まで。例: 1月のスタジオ代' },
      direction: { type: 'string', enum: FEE_DIRECTIONS, description: 'collect = メンバーから集める、pay = メンバーへ渡す（補助など）' },
      amount: { type: 'integer', description: '円。1人あたりの金額か、合計。全員に別の金額を指定したときは要らない' },
      amount_is_total: { type: 'boolean', description: 'true なら、amount を合計として、人数で割る（10円単位で切り上げ、渡すときは切り捨て）。省略すると1人あたり' },
      members: PEOPLE_SCHEMA('メンバーの名前。list_members か get_schedule で調べた名前のとおりに書く'),
      guests: PEOPLE_SCHEMA('サイトに登録していない人の名前。いるときだけ'),
      deadline: { type: 'string', description: '期限の日。例: 2027-01-05。集めるときは、前日に未払いの人へメールが届く' },
      note: { type: 'string', description: '払い方など。利用者が言ったときだけ' },
    },
    required: ['title', 'direction'],
    adminOnly: true,
    status: '集金の表を準備中',
    writes: true,
    prepare: async (ctx, input) => {
      const members = namedAmounts(input, 'members')
      const people = await findMembersByName(members.map(({ name }) => name))
      const raw = {
        title: input.title,
        direction: input.direction,
        note: input.note,
        deadline: input.deadline,
        amountMode: input.amount_is_total === true ? 'split' : 'each',
        amount: input.amount === undefined ? '' : String(input.amount),
        members: people.map((person, i) => ({ userId: person.id, amount: members[i].amount })),
        guests: namedAmounts(input, 'guests'),
      }
      const sheet = await readFeeSheetInput(ctx.actor, raw)
      const total = formatYen(feeTotals(sheet.entries.map((entry) => ({ ...entry, settledAt: null }))).total)
      return {
        confirm: {
          title: '集金の表を作る',
          rows: [
            { label: '種類', value: sheet.direction === 'collect' ? 'メンバーから集める' : 'メンバーへ渡す' },
            { label: '題名', value: sheet.title },
            { label: '人と金額', value: sheet.entries.map((entry) => `${entry.name}${entry.userId ? '' : '（登録なし）'} ${formatYen(entry.amount)}`).join('\n') },
            { label: '合計', value: total },
            { label: '期限', value: deadlineLabel(sheet.deadline) || '（なし）' },
            ...(sheet.note ? [{ label: '説明', value: sheet.note }] : []),
          ],
          warnings: ['表に入れたメンバーにお知らせメールが届きます'],
        },
        run: async () => {
          const id = await createFeeSheetAsAdmin(ctx.actor, raw)
          ctx.defer('fee.notifyCreated', () => notifyFeeSheetCreated(ctx.actor.id, id))
          return { result: { ok: true, id, path: feePath(id), edit_path: `${feePath(id)}/edit`, entries: sheet.entries.map(nameAndAmount), total }, done: { label: `集金の表「${sheet.title}」を作りました`, href: feePath(id) } }
        },
      }
    },
  },
  {
    name: 'settle_fee',
    description:
      '集金の表で、お金を受け取った人に「受け取った」の印を付ける。集める表では、受け取った管理者だけが付けられる。渡す表では、受け取った本人も自分の分に付けられる。names は get_fee_sheet の名前のとおりに書く。印を取り消すことはできない（表の画面から）。実行の前に、画面で利用者の確認が入る。',
    properties: { id: ID_SCHEMA, names: { type: 'array', items: { type: 'string' }, description: '印を付ける人の名前' } },
    required: ['id', 'names'],
    status: '受け取りの記録を準備中',
    writes: true,
    prepare: prepareSettle,
  },
]

async function prepareSettle(ctx: ToolContext, input: ToolInput): Promise<Prepared> {
  const sheet = await getFeeSheet(ctx.actor, requiredText(input, 'id'))
  const names = [...new Set(textList(input, 'names') ?? [])]
  if (names.length === 0) throw new ValidationError('印を付ける人の名前を指定してください')
  const entries = names.map((name) => {
    const found = sheet.entries.filter((entry) => entry.name === name)
    if (found.length === 0) throw new ValidationError(`「${name}」はこの表にいません。get_fee_sheet で名前を調べてください`)
    if (found.length > 1) throw new ValidationError(`「${name}」という名前の人が${found.length}人いて、見分けられません。表の画面で押すように伝えてください`)
    if (found[0].settledAt) throw new ValidationError(`${name} さんは、もう済んでいます`)
    if (!canSettle({ id: ctx.actor.id, isAdmin: isAdminRole(ctx.actor.role) }, sheet.direction, found[0], true)) {
      throw new ValidationError(sheet.direction === 'collect' ? '集めるお金の印は、受け取った管理者だけが付けられます' : 'ほかの人の分の印は、管理者だけが付けられます')
    }
    return found[0]
  })
  return {
    confirm: {
      title: `「${sheet.title}」に「受け取った」を付ける`,
      rows: [{ label: '人と金額', value: entries.map(nameAndAmount).join('\n') }],
      warnings: [],
    },
    run: async () => {
      for (const entry of entries) await settleFeeEntry(ctx.actor, { sheetId: sheet.id, entryId: entry.id, amount: entry.amount }, true, ctx.now)
      const rest = sheet.entries.filter((entry) => !entry.settledAt && !entries.includes(entry))
      return { result: { ok: true, path: feePath(sheet.id), not_settled: rest.map(nameAndAmount) }, done: { label: `「${sheet.title}」の${entries.length}名を${SETTLED_LABEL[sheet.direction]}にしました`, href: feePath(sheet.id) } }
    },
  }
}
