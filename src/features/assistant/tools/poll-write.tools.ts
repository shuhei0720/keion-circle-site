// 日程調整を作る・変える・決める道具。どれも、実行の前に利用者の確認が入る。
import { ForbiddenError, ValidationError } from '@/lib/errors'
import { dayKey, isPastDay, toWallClockInput } from '@/lib/wallclock'
import { listActiveMembers } from '@/features/members/members.service'
import { earlyAnswerNote } from '@/features/polls/guests.logic'
import { MAX_OPTIONS, POLL_STATUS_LABEL, allAnswers, canManagePoll, isPastDeadline, parsePollInput, tallyPoll } from '@/features/polls/polls.logic'
import {
  cancelPoll,
  createPollAsMember,
  decidePoll,
  getPoll,
  notifyPollCreated,
  notifyPollDecided,
  reopenPoll,
  updatePollAsManager,
} from '@/features/polls/polls.service'
import type { PollDetail, PollInput } from '@/features/polls/polls.types'
import { KIND_LABEL, STATUS_LABEL, isScheduleKind, schedulePath } from '@/features/schedule/schedule.logic'
import { deadlineLabel, optionLabel, pollPath } from './poll.tools'
import {
  ID_SCHEMA,
  KIND_SCHEMA,
  MAIL_WARNING,
  WHOLE_TEXT_SCHEMA,
  assertDateTimes,
  changedRows,
  listRow,
  optionalText,
  requiredText,
  textList,
  type AssistantTool,
  type ToolContext,
  type ToolInput,
} from './tool'

const optionsText = (options: Date[]) => options.map(optionLabel).join('\n')

/** @param mapUrl 地図の URL が指定されたかどうか（自動で付く地図のリンクは出さない） */
function inputRows(input: PollInput, mapUrl: boolean) {
  return [
    { label: '題名', value: input.title },
    { label: '候補', value: optionsText(input.options) },
    { label: '締切', value: deadlineLabel(input.deadline) || '（なし）' },
    { label: '決まったら', value: `「${KIND_LABEL[input.kind]}」の予定にする` },
    { label: '場所', value: input.location || '（なし）' },
    { label: '地図の URL', value: mapUrl ? (input.locationUrl ?? '') : '' },
    { label: '説明', value: input.description ?? '' },
  ].filter((row) => row.value)
}

function pastWarnings(input: PollInput, now: Date): string[] {
  const past = input.options.filter((date) => isPastDay(date, now)).length
  return [...(past > 0 ? [`候補のうち${past}件は過ぎた日付です`] : []), ...(input.deadline && isPastDeadline(input.deadline, now) ? ['締切が過ぎた日付です'] : [])]
}

/** 変更・確定・中止できる人かどうかを、確認の枠を出す前に確かめる（実行するときは service がもう一度確かめる） */
async function managedPoll({ actor }: ToolContext, input: ToolInput): Promise<PollDetail> {
  const poll = await getPoll(actor, requiredText(input, 'id'))
  if (!canManagePoll(actor, poll)) throw new ForbiddenError('この日程調整を変更できるのは作った人と管理者だけです')
  return poll
}

const OPTIONS_SCHEMA = { type: 'array', items: { type: 'string' }, description: `候補の日時（日本時間）。例: ["2027-01-11T19:00", "2027-01-12T13:00"]。${MAX_OPTIONS}個まで` }
const DEADLINE_SCHEMA = { type: 'string', description: '回答の締切の日。例: 2027-01-05' }

export const pollWriteTools: AssistantTool[] = [
  {
    name: 'create_poll',
    description:
      '日程調整を作る。作るとメンバー全員にお知らせメールが届く。同じ用件の候補日は、1つの日程調整にまとめる。作った人も、あとで自分の都合を答える必要がある。実行の前に、画面で利用者の確認が入る。',
    properties: {
      title: { type: 'string', description: '100文字まで。例: 1月の練習。受付中のほかの日程調整と、同じ題名にしない' },
      options: OPTIONS_SCHEMA,
      kind: { ...KIND_SCHEMA, description: '日程が決まったときに作る予定の種類。activity = 練習（合宿・ゲネプロも）、event = ライブ' },
      deadline: DEADLINE_SCHEMA,
      location: { type: 'string' },
      location_url: { type: 'string', description: '地図やお店のページの URL を指定されたときだけ' },
      description: { type: 'string' },
    },
    required: ['title', 'options', 'kind'],
    status: '日程調整を準備中',
    writes: true,
    prepare: async ({ actor, now, defer }, input) => {
      assertDateTimes(Array.isArray(input.options) ? input.options : [null])
      const raw = {
        title: input.title,
        description: input.description,
        kind: input.kind,
        location: input.location,
        locationUrl: input.location_url,
        deadline: input.deadline,
        options: input.options,
      }
      const parsed = parsePollInput(raw)
      return {
        confirm: { title: '日程調整を作る', rows: inputRows(parsed, Boolean(input.location_url)), warnings: [...pastWarnings(parsed, now), MAIL_WARNING] },
        run: async () => {
          const id = await createPollAsMember(actor, raw, now)
          defer('poll.notifyCreated', () => notifyPollCreated(actor.id, id))
          return { result: { ok: true, id, path: pollPath(id) }, done: { label: `日程調整「${parsed.title}」を作りました`, href: pollPath(id) } }
        },
      }
    },
  },
  {
    name: 'update_poll',
    description:
      '受付中の日程調整を変える（作った人と管理者だけ）。変える項目だけを指定する。options を指定するときは、残す候補も含めてすべて並べる。回答が集まっているときは、候補を足せるが、外せない。お知らせメールは届かないので、候補を足したら、答えてもらうように利用者から知らせる必要がある。実行の前に、画面で利用者の確認が入る。',
    properties: { id: ID_SCHEMA, title: { type: 'string' }, options: OPTIONS_SCHEMA, kind: KIND_SCHEMA, deadline: DEADLINE_SCHEMA, location: { type: 'string' }, location_url: { type: 'string' }, description: WHOLE_TEXT_SCHEMA },
    required: ['id'],
    status: '日程調整の変更を準備中',
    writes: true,
    prepare: async (ctx, input) => {
      const poll = await managedPoll(ctx, input)
      if (poll.status !== 'open') throw new ValidationError('受付中の日程調整だけ編集できます')
      const before = poll.options.map((option) => option.startsAt)
      if (input.options !== undefined) assertDateTimes(textList(input, 'options') ?? [null])
      const location = optionalText(input, 'location') ?? poll.location ?? ''
      // 場所だけを変えたら、前の場所の地図は残さない
      const keptMap = location === (poll.location ?? '') ? (poll.locationUrl ?? '') : ''
      const raw = {
        title: optionalText(input, 'title') ?? poll.title,
        description: optionalText(input, 'description') ?? poll.description ?? '',
        kind: input.kind ?? poll.kind,
        location,
        locationUrl: optionalText(input, 'location_url') ?? keptMap,
        deadline: optionalText(input, 'deadline') ?? (poll.deadline ? dayKey(poll.deadline) : ''),
        options: textList(input, 'options') ?? before.map(toWallClockInput),
      }
      const next = parsePollInput(raw)
      const optionItems = (options: Date[]) => options.map((date) => ({ text: optionLabel(date) }))
      const rows = [
        ...listRow('候補', optionItems(before), optionItems(next.options)),
        ...changedRows([
          { label: '題名', before: poll.title, after: next.title },
          { label: '締切', before: deadlineLabel(poll.deadline), after: deadlineLabel(next.deadline) },
          { label: '予定の種類', before: KIND_LABEL[poll.kind], after: KIND_LABEL[next.kind] },
          { label: '場所', before: poll.location ?? '', after: next.location ?? '' },
          { label: '地図の URL', before: input.location_url === undefined ? '' : (poll.locationUrl ?? ''), after: input.location_url === undefined ? '' : (next.locationUrl ?? '') },
          { label: '説明', before: poll.description ?? '', after: next.description ?? '' },
        ]),
      ]
      if (rows.length === 0) throw new ValidationError('変わるところがありません')
      const kept = new Set(next.options.map((date) => date.getTime()))
      // 外した候補への回答は消えて戻せない。AI には行わせず、編集画面に任せる
      if (allAnswers(poll).length > 0 && before.some((date) => !kept.has(date.getTime()))) {
        throw new ValidationError(`回答が集まっているので、候補は外せません。外すと回答が消えます。編集画面（${pollPath(poll.id)}/edit）で行うように、利用者に伝えてください`)
      }
      return {
        confirm: { title: `日程調整「${poll.title}」を変更する`, rows, warnings: pastWarnings(next, ctx.now) },
        run: async () => {
          await updatePollAsManager(ctx.actor, poll.id, raw, poll.version)
          return { result: { ok: true, path: pollPath(poll.id) }, done: { label: `日程調整「${next.title}」を変更しました`, href: pollPath(poll.id) } }
        },
      }
    },
  },
  {
    name: 'decide_poll',
    description:
      '日程調整の日程を決める（作った人と管理者だけ）。選んだ候補の日時で予定ができ、メンバーの回答が出欠として入り（登録していない人は、予定のページに名前だけ出る）、全員にお知らせメールが届く。option_id は get_poll で調べる。日を言われていなければ、いちばん都合のよい候補（best）にする（同点なら、どの日か聞く）。実行の前に、画面で利用者の確認が入る。',
    properties: {
      id: ID_SCHEMA,
      option_id: { type: 'string', description: '決める候補' },
      title: { type: 'string', description: '予定の題名。省略すると日程調整の題名のまま' },
      location: { type: 'string', description: '予定の場所。省略すると日程調整の場所のまま' },
      kind: KIND_SCHEMA,
    },
    required: ['id', 'option_id'],
    status: '日程の確定を準備中',
    writes: true,
    prepare: async (ctx, input) => {
      const poll = await managedPoll(ctx, input)
      if (poll.status !== 'open') throw new ValidationError('この日程調整は受付を終了しています')
      const tally = tallyPoll(poll.options, allAnswers(poll)).find((t) => t.option.id === input.option_id)
      if (!tally) throw new ValidationError('決める候補が正しくありません。get_poll で候補の option_id を調べてください')
      const { counts } = tally
      const early = earlyAnswerNote(await listActiveMembers(), poll)
      const kind = isScheduleKind(input.kind) ? input.kind : poll.kind
      const title = optionalText(input, 'title')?.trim() || poll.title
      if (title.length > 100) throw new ValidationError('題名は100文字以内で入力してください')
      const location = optionalText(input, 'location') ?? poll.location ?? ''
      return {
        confirm: {
          title: `「${poll.title}」の日程を決める`,
          rows: [
            { label: '日時', value: optionLabel(tally.option.startsAt) },
            { label: '回答', value: `${STATUS_LABEL.yes} ${counts.yes}名、${STATUS_LABEL.maybe} ${counts.maybe}名、${STATUS_LABEL.no} ${counts.no}名` },
            { label: '作る予定', value: `${title}（${KIND_LABEL[kind]}）` },
            ...(location ? [{ label: '場所', value: location }] : []),
          ],
          warnings: [...(isPastDay(tally.option.startsAt, ctx.now) ? ['過ぎた日付です'] : []), ...(early ? [early] : []), MAIL_WARNING, '決めると回答の受付を終了します'],
        },
        run: async () => {
          const schedule = await decidePoll(ctx.actor, poll.id, { optionId: tally.option.id, kind, title, location }, poll.version)
          ctx.defer('poll.notifyDecided', () => notifyPollDecided(ctx.actor.id, poll.id))
          const path = schedulePath(schedule.kind, schedule.id)
          return { result: { ok: true, kind: schedule.kind, id: schedule.id, path }, done: { label: `「${title}」を ${optionLabel(tally.option.startsAt)} に決めて予定を作りました`, href: path } }
        },
      }
    },
  },
  {
    name: 'change_poll_status',
    description: '日程調整を中止する（cancel）、中止したものの受付を再開する（reopen）。作った人と管理者だけ。お知らせメールは届かない。実行の前に、画面で利用者の確認が入る。',
    properties: { id: ID_SCHEMA, action: { type: 'string', enum: ['cancel', 'reopen'] } },
    required: ['id', 'action'],
    status: '日程調整の操作を準備中',
    writes: true,
    prepare: async (ctx, input) => {
      const poll = await managedPoll(ctx, input)
      const action = {
        cancel: { title: '日程調整を中止する', did: 'を中止しました', refusal: '中止できません', run: cancelPoll, from: 'open' },
        reopen: { title: '日程調整の受付を再開する', did: 'の受付を再開しました', refusal: '受付を再開できません', run: reopenPoll, from: 'canceled' },
      }[String(input.action)]
      if (!action) throw new ValidationError('action は cancel か reopen で指定してください')
      if (poll.status !== action.from) throw new ValidationError(`この日程調整は「${POLL_STATUS_LABEL[poll.status]}」なので、${action.refusal}`)
      return {
        confirm: {
          title: action.title,
          rows: [
            { label: '題名', value: poll.title },
            { label: '回答', value: `${allAnswers(poll).length}名` },
          ],
          warnings: [],
        },
        run: async () => {
          await action.run(ctx.actor, poll.id)
          return { result: { ok: true }, done: { label: `日程調整「${poll.title}」${action.did}`, href: pollPath(poll.id) } }
        },
      }
    },
  },
]
