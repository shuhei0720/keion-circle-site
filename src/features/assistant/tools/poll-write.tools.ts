// 日程調整を作る・変える・決める道具。どれも、実行の前に利用者の確認が入る。
import { ForbiddenError, ValidationError } from '@/lib/errors'
import { dayKey, isPastDay, toWallClockInput } from '@/lib/wallclock'
import { listActiveMembers } from '@/features/members/members.service'
import { BOOKING_CHOICES, BOOKING_LABEL, asksBooking, parseBooking } from '@/features/polls/booking.logic'
import { earlyAnswerNote } from '@/features/polls/guests.logic'
import { MAX_OPTIONS, POLL_STATUS_LABEL, allAnswers, canManagePoll, isPastDeadline, parsePollInput, periodValue, tallyPoll } from '@/features/polls/polls.logic'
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
import type { PollDetail, PollInput, PollPeriod } from '@/features/polls/polls.types'
import { afterPartyLabel, afterPartyState, parseAfterParty } from '@/features/schedule/after-party.logic'
import { KIND_LABEL, STATUS_LABEL, isScheduleKind, schedulePath } from '@/features/schedule/schedule.logic'
import { deadlineLabel, optionLabel, pollPath } from './poll.tools'
import {
  AFTER_PARTY_SCHEMA,
  ID_SCHEMA,
  KIND_SCHEMA,
  MAIL_WARNING,
  WHOLE_TEXT_SCHEMA,
  afterPartyInput,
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

const optionsText = (options: PollPeriod[]) => options.map(optionLabel).join('\n')

/** ここから再開できるのは、中止したものだけ。決めたものを受付中に戻すのは、日程調整の画面で行う */
const reopenCanceled: typeof cancelPoll = (actor, id) => reopenPoll(actor, id, { canceledOnly: true })

/** @param mapUrl 地図の URL が指定されたかどうか（自動で付く地図のリンクは出さない） */
function inputRows(input: PollInput, mapUrl: boolean) {
  return [
    { label: '題名', value: input.title },
    { label: '候補', value: optionsText(input.options) },
    { label: '締切', value: deadlineLabel(input.deadline) || '（なし）' },
    { label: '決まったら', value: `「${KIND_LABEL[input.kind]}」の予定にする` },
    { label: '場所', value: input.location || '（なし）' },
    { label: '地図の URL', value: mapUrl ? (input.locationUrl ?? '') : '' },
    { label: '懇親会', value: afterPartyLabel(input.afterParty) },
    { label: '説明', value: input.description ?? '' },
  ].filter((row) => row.value)
}

function pastWarnings(input: PollInput, now: Date): string[] {
  const past = input.options.filter(({ startsAt }) => isPastDay(startsAt, now)).length
  return [...(past > 0 ? [`候補のうち${past}件は過ぎた日付です`] : []), ...(input.deadline && isPastDeadline(input.deadline, now) ? ['締切が過ぎた日付です'] : [])]
}

function bookingInput(input: ToolInput) {
  if (input.studio_booking === undefined) throw new ValidationError(`${BOOKING_LABEL}が「これから」か「済み」かが分かりません。利用者に聞いてから、studio_booking を付けて呼び直してください`)
  return parseBooking(input.studio_booking)
}

/** 変更・確定・中止できる人かどうかを、確認の枠を出す前に確かめる（実行するときは service がもう一度確かめる） */
async function managedPoll({ actor }: ToolContext, input: ToolInput): Promise<PollDetail> {
  const poll = await getPoll(actor, requiredText(input, 'id'))
  if (!canManagePoll(actor, poll)) throw new ForbiddenError('この日程調整を変更できるのは作った人と管理者だけです')
  return poll
}

/** 候補の始まりの部分（終わりは、parsePollInput が確かめる） */
export const startsOf = (options: unknown[]) => options.map((option) => (typeof option === 'string' ? option.split('/')[0] : option))

const OPTIONS_SCHEMA = { type: 'array', items: { type: 'string' }, description: `候補の日時（日本時間）。「始まり/終わりの時刻」で書く。例: ["2027-01-11T19:00/21:00", "2027-01-12T13:00/17:00"]。終わりを言われていなければ、始まりだけを書く（例: "2027-01-11T19:00"）。${MAX_OPTIONS}個まで` }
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
      after_party: AFTER_PARTY_SCHEMA,
      description: { type: 'string' },
    },
    required: ['title', 'options', 'kind'],
    status: '日程調整を準備中',
    writes: true,
    prepare: async ({ actor, now, defer }, input) => {
      assertDateTimes(startsOf(Array.isArray(input.options) ? input.options : [null]))
      const raw = {
        title: input.title,
        description: input.description,
        kind: input.kind,
        location: input.location,
        locationUrl: input.location_url,
        afterParty: afterPartyInput(input),
        deadline: input.deadline,
        options: input.options,
      }
      // 過ぎた締切・候補は、確認の枠を出す前に断る（確認させてから、保存で断らない）
      const parsed = parsePollInput(raw, { now, current: null })
      return {
        confirm: { title: '日程調整を作る', rows: inputRows(parsed, Boolean(input.location_url)), warnings: [MAIL_WARNING] },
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
      '受付中の日程調整を変える（作った人と管理者だけ）。変える項目だけを指定する。options を指定するときは、残す候補も含めてすべて並べる（残す候補は、いまの終わりの時刻も付けたまま書く）。回答が集まっているときは、候補を足せるが、外せない（始まりの時刻を変えるのも、外すのと同じ。終わりだけなら変えられる）。お知らせメールは届かないので、候補を足したら、答えてもらうように利用者から知らせる必要がある。実行の前に、画面で利用者の確認が入る。',
    properties: { id: ID_SCHEMA, title: { type: 'string' }, options: OPTIONS_SCHEMA, kind: KIND_SCHEMA, deadline: { ...DEADLINE_SCHEMA, description: `${DEADLINE_SCHEMA.description}。省くと、いまの締切のまま。無くすときは空文字` }, location: { type: 'string' }, location_url: { type: 'string' }, after_party: AFTER_PARTY_SCHEMA, description: WHOLE_TEXT_SCHEMA },
    required: ['id'],
    status: '日程調整の変更を準備中',
    writes: true,
    prepare: async (ctx, input) => {
      const poll = await managedPoll(ctx, input)
      if (poll.status !== 'open') throw new ValidationError('受付中の日程調整だけ編集できます')
      if (input.options !== undefined) assertDateTimes(startsOf(Array.isArray(input.options) ? input.options : [null]))
      const location = optionalText(input, 'location') ?? poll.location ?? ''
      // 場所だけを変えたら、前の場所の地図は残さない
      const keptMap = location === (poll.location ?? '') ? (poll.locationUrl ?? '') : ''
      const raw = {
        title: optionalText(input, 'title') ?? poll.title,
        description: optionalText(input, 'description') ?? poll.description ?? '',
        kind: input.kind ?? poll.kind,
        location,
        locationUrl: optionalText(input, 'location_url') ?? keptMap,
        afterParty: afterPartyInput(input) ?? poll.afterParty,
        deadline: optionalText(input, 'deadline') ?? (poll.deadline ? dayKey(poll.deadline) : ''),
        options: textList(input, 'options') ?? poll.options.map(periodValue),
      }
      // 過ぎた日へ変える締切と、足す過ぎた候補は、確認の枠を出す前に断る。前からある過ぎた候補と、変えていない締切は通る
      const next = parsePollInput(raw, { now: ctx.now, current: poll })
      // 終わりだけを変える候補を「外す」と「足す」に分けずに、「変える」と出す
      const optionItems = (options: PollPeriod[]) => options.map((option) => ({ key: toWallClockInput(option.startsAt), text: optionLabel(option) }))
      const rows = [
        ...listRow('候補', optionItems(poll.options), optionItems(next.options)),
        ...changedRows([
          { label: '題名', before: poll.title, after: next.title },
          { label: '締切', before: deadlineLabel(poll.deadline), after: deadlineLabel(next.deadline) },
          { label: '予定の種類', before: KIND_LABEL[poll.kind], after: KIND_LABEL[next.kind] },
          { label: '場所', before: poll.location ?? '', after: next.location ?? '' },
          { label: '地図の URL', before: input.location_url === undefined ? '' : (poll.locationUrl ?? ''), after: input.location_url === undefined ? '' : (next.locationUrl ?? '') },
          { label: '懇親会', before: afterPartyState(poll.afterParty), after: afterPartyState(next.afterParty) },
          { label: '説明', before: poll.description ?? '', after: next.description ?? '' },
        ]),
      ]
      if (rows.length === 0) throw new ValidationError('変わるところがありません')
      const kept = new Set(next.options.map(({ startsAt }) => startsAt.getTime()))
      // 外した候補への回答は消えて戻せない。AI には行わせず、編集画面に任せる
      if (allAnswers(poll).length > 0 && poll.options.some(({ startsAt }) => !kept.has(startsAt.getTime()))) {
        throw new ValidationError(`回答が集まっているので、候補は外せません。外すと回答が消えます。編集画面（${pollPath(poll.id)}/edit）で行うように、利用者に伝えてください`)
      }
      return {
        confirm: { title: `日程調整「${poll.title}」を変更する`, rows, warnings: pastWarnings(next, ctx.now) },
        run: async () => {
          await updatePollAsManager(ctx.actor, poll.id, raw, poll.version, ctx.now)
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
      after_party: { ...AFTER_PARTY_SCHEMA, description: `${AFTER_PARTY_SCHEMA.description}。省略すると日程調整のまま` },
      studio_booking: {
        type: 'string',
        enum: BOOKING_CHOICES.map(({ value }) => value),
        description: '練習で場所が決まっているときは必須（ライブと、過ぎた日のときは要らない）。スタジオの予約がこれから（todo）か、済み（done）か。推測せず、利用者に聞く。todo なら、頼んだ人が担当の準備「スタジオの予約」が、予定と一緒にできる（結果の booking_task が true のときだけ。要らないときに渡しても、準備はできない）',
      },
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
      const afterParty = parseAfterParty(afterPartyInput(input) ?? poll.afterParty)
      const isPast = isPastDay(tally.option.startsAt, ctx.now)
      const booking = asksBooking({ kind, location, isPast }) ? bookingInput(input) : null
      return {
        confirm: {
          title: `「${poll.title}」の日程を決める`,
          rows: [
            { label: '日時', value: optionLabel(tally.option) },
            { label: '回答', value: `${STATUS_LABEL.yes} ${counts.yes}名、${STATUS_LABEL.maybe} ${counts.maybe}名、${STATUS_LABEL.no} ${counts.no}名` },
            { label: '作る予定', value: `${title}（${KIND_LABEL[kind]}）` },
            ...(location ? [{ label: '場所', value: location }] : []),
            ...(booking ? [{ label: BOOKING_LABEL, value: BOOKING_CHOICES.find(({ value }) => value === booking)!.label }] : []),
            ...(afterParty === null ? [] : [{ label: '懇親会', value: afterPartyLabel(afterParty) }]),
          ],
          warnings: [...(isPast ? ['過ぎた日付です'] : []), ...(early ? [early] : []), MAIL_WARNING, '決めると回答の受付を終了します'],
        },
        run: async () => {
          const schedule = await decidePoll(ctx.actor, poll.id, { optionId: tally.option.id, kind, title, location, afterParty, booking }, { baseVersion: poll.version, now: ctx.now })
          ctx.defer('poll.notifyDecided', () => notifyPollDecided(ctx.actor.id, poll.id))
          const path = schedulePath(schedule.kind, schedule.id)
          return { result: { ok: true, kind: schedule.kind, id: schedule.id, path, booking_task: booking === 'todo' }, done: { label: `「${title}」を ${optionLabel(tally.option)} に決めて予定を作りました`, href: path } }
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
        reopen: { title: '日程調整の受付を再開する', did: 'の受付を再開しました', refusal: '受付を再開できません', run: reopenCanceled, from: 'canceled' },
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
