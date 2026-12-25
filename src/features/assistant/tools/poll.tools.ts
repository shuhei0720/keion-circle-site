// 日程調整の道具。
import { ForbiddenError, ValidationError } from '@/lib/errors'
import { dayKey, formatWallClock, isPastDay, toWallClockInput } from '@/lib/wallclock'
import { listActiveMembers } from '@/features/members/members.service'
import { displayName } from '@/features/members/members.types'
import { POLL_STATUS_LABEL, canManagePoll, isPastDeadline, parseAnswers, parsePollInput, tallyPoll, unansweredMembers } from '@/features/polls/polls.logic'
import {
  answerPoll,
  cancelPoll,
  createPollAsMember,
  decidePoll,
  deletePollAsManager,
  getPoll,
  listPolls,
  notifyPollCreated,
  notifyPollDecided,
  reopenPoll,
  updatePollAsManager,
  withdrawAnswer,
} from '@/features/polls/polls.service'
import type { PollDetail, PollInput, PollSummary } from '@/features/polls/polls.types'
import { KIND_LABEL, STATUS_LABEL, STATUS_MARK, isAttendanceStatus, isScheduleKind, schedulePath } from '@/features/schedule/schedule.logic'
import {
  ID_SCHEMA,
  KIND_SCHEMA,
  MAIL_WARNING,
  UNDO_WARNING,
  assertDateTimes, changedRows,
  optionalText,
  readTool,
  requiredText,
  textList,
  type AssistantTool,
  type ToolContext,
  type ToolInput,
} from './tool'

const pollPath = (id: string) => `/polls/${id}`
const optionLabel = (date: Date) => formatWallClock(date, 'full')
const deadlineLabel = (deadline: Date | null) => (deadline ? formatWallClock(deadline, 'date') : '')
const optionsText = (options: Date[]) => options.map(optionLabel).join('\n')

export function describePoll(poll: PollSummary, now: Date) {
  return {
    id: poll.id,
    path: pollPath(poll.id),
    title: poll.title,
    status: POLL_STATUS_LABEL[poll.status],
    deadline: poll.deadline ? `${deadlineLabel(poll.deadline)}${isPastDeadline(poll.deadline, now) ? '（過ぎている）' : ''}` : null,
    options: poll.optionCount,
    answered: poll.responseCount,
    answered_by_me: poll.answeredByViewer,
    decided: poll.decidedAt ? optionLabel(poll.decidedAt) : null,
    schedule: poll.schedule ? schedulePath(poll.schedule.kind, poll.schedule.id) : null,
  }
}

/** @param mapUrl 地図の URL が指定されたかどうか（自動で付く地図のリンクは出さない） */
function inputRows(input: PollInput, mapUrl: boolean) {
  return [
    { label: '題名', value: input.title },
    { label: '候補', value: optionsText(input.options) },
    { label: '締切', value: deadlineLabel(input.deadline) },
    { label: '決まったら', value: `「${KIND_LABEL[input.kind]}」の予定にする` },
    { label: '場所', value: input.location ?? '' },
    { label: '地図の URL', value: mapUrl ? (input.locationUrl ?? '') : '' },
    { label: '説明', value: input.description ?? '' },
  ].filter((row) => row.value)
}

function pastWarnings(input: PollInput, now: Date): string[] {
  const past = input.options.filter((date) => isPastDay(date, now)).length
  return [...(past > 0 ? [`候補のうち${past}件は、過ぎた日付です`] : []), ...(input.deadline && isPastDeadline(input.deadline, now) ? ['締切が、過ぎた日付です'] : [])]
}

/** 変更・確定・中止できる人かどうかを、確認の枠を出す前に確かめる（実行するときは service がもう一度確かめる） */
async function managedPoll({ actor }: ToolContext, input: ToolInput): Promise<PollDetail> {
  const poll = await getPoll(actor, requiredText(input, 'id'))
  if (!canManagePoll(actor, poll)) throw new ForbiddenError('この日程調整を変更できるのは、作った人と管理者だけです')
  return poll
}

const OPTIONS_SCHEMA = { type: 'array', items: { type: 'string' }, description: '候補の日時（日本時間）。例: ["2027-01-11T19:00", "2027-01-12T13:00"]。30個まで' }
const DEADLINE_SCHEMA = { type: 'string', description: '回答の締切の日。例: 2027-01-05' }

export const pollTools: AssistantTool[] = [
  readTool({
    name: 'list_polls',
    description: '日程調整（みんなの都合を ○△× で集めて日程を決めるもの）の一覧を調べる。',
    properties: { only_open: { type: 'boolean', description: 'true なら、回答受付中のものだけ' } },
    status: '日程調整を調べています',
    read: async ({ actor, now }, input) => {
      const polls = (await listPolls(actor)).filter((poll) => input.only_open !== true || poll.status === 'open')
      return { total: polls.length, polls: polls.slice(0, 30).map((poll) => describePoll(poll, now)) }
    },
  }),
  readTool({
    name: 'get_poll',
    description: '日程調整1件の詳しい内容を調べる。候補ごとの ○△× の数、だれがどう答えたか、いちばん都合のよい候補、まだ答えていない人が分かる。',
    properties: { id: ID_SCHEMA },
    required: ['id'],
    status: '日程調整の回答を調べています',
    read: async ({ actor }, input) => {
      const poll = await getPoll(actor, requiredText(input, 'id'))
      const members = await listActiveMembers()
      return {
        id: poll.id,
        path: pollPath(poll.id),
        title: poll.title,
        status: POLL_STATUS_LABEL[poll.status],
        description: poll.description,
        location: poll.location,
        becomes: KIND_LABEL[poll.kind],
        deadline: deadlineLabel(poll.deadline) || null,
        created_by: displayName(poll.createdBy),
        options: tallyPoll(poll.options, poll.responses).map(({ option, counts, best }) => ({
          option_id: option.id,
          date: optionLabel(option.startsAt),
          yes: counts.yes,
          maybe: counts.maybe,
          no: counts.no,
          best,
          decided: option.id === poll.decidedOptionId,
        })),
        responses: poll.responses.map((response) => ({
          name: displayName(response.user),
          is_me: response.user.id === actor.id,
          answers: poll.options.map((option) => {
            const value = response.answers[option.id]
            return `${formatWallClock(option.startsAt, 'short')} ${value ? STATUS_MARK[value] : '−'}`
          }),
          comment: response.comment,
        })),
        not_answered: unansweredMembers(members, poll.responses).map(displayName),
        schedule: poll.schedule ? schedulePath(poll.schedule.kind, poll.schedule.id) : null,
      }
    },
  }),
  {
    name: 'answer_poll',
    description: '日程調整に、頼んだ人自身の都合を答える。候補の option_id は get_poll で調べる。指定しなかった候補は、前の回答のまま残る。何度でも変えられる。ひとこと（comment）を書くときだけ、実行の前に画面で利用者の確認が入る。',
    properties: {
      id: ID_SCHEMA,
      answers: {
        type: 'array',
        items: {
          type: 'object',
          properties: { option_id: { type: 'string' }, value: { type: 'string', enum: ['yes', 'maybe', 'no'], description: 'yes = ○、maybe = △、no = ×' } },
          required: ['option_id', 'value'],
        },
      },
      comment: { type: 'string', description: 'みんなに見えるひとこと（300文字まで）。利用者が書いてほしいと言ったときだけ指定する。省略すると前のまま' },
    },
    required: ['id', 'answers'],
    status: '日程調整に回答しています',
    writes: true,
    prepare: async ({ actor }, input) => {
      const poll = await getPoll(actor, requiredText(input, 'id'))
      const mine = poll.responses.find((response) => response.user.id === actor.id)
      const answers: Record<string, unknown> = { ...mine?.answers }
      if (!Array.isArray(input.answers)) throw new ValidationError('answers は、候補ごとの回答の一覧で指定してください')
      for (const answer of input.answers as ToolInput[]) {
        const option = poll.options.find((o) => o.id === answer?.option_id)
        if (!option || !isAttendanceStatus(answer.value)) throw new ValidationError('候補か回答の指定が正しくありません。get_poll で候補の option_id を調べてください')
        answers[option.id] = answer.value
      }
      const parsed = parseAnswers(answers, poll.options.map((o) => o.id), optionalText(input, 'comment') ?? mine?.comment)
      const summary = poll.options.map((o) => `${formatWallClock(o.startsAt, 'short')} ${parsed.answers[o.id] ? STATUS_MARK[parsed.answers[o.id]] : '−'}`)
      const before = mine?.comment ?? ''
      const after = parsed.comment ?? ''
      return {
        // ひとことは全員に見える。利用者が AI にだけ話したことが、知らないうちに書かれないように確かめる
        confirm:
          before === after
            ? undefined
            : {
                title: `「${poll.title}」に回答する`,
                rows: [
                  { label: '回答', value: summary.join('\n') },
                  { label: 'ひとこと', value: before ? `${before} → ${after || '（なし）'}` : after },
                ],
                warnings: ['ひとことは、メンバー全員に見えます'],
              },
        also: `「${poll.title}」に回答する（${summary.join('、')}）`,
        run: async () => {
          await answerPoll(actor, poll.id, answers, after)
          return { result: { ok: true, answers: summary }, done: { label: `「${poll.title}」に回答しました（${summary.join('、')}）`, href: pollPath(poll.id) } }
        },
      }
    },
  },
  {
    name: 'withdraw_poll_answer',
    description: '日程調整への、頼んだ人自身の回答を取り消して、未回答に戻す。',
    properties: { id: ID_SCHEMA },
    required: ['id'],
    status: '回答を取り消しています',
    writes: true,
    prepare: async ({ actor }, input) => {
      const poll = await getPoll(actor, requiredText(input, 'id'))
      return {
        also: `「${poll.title}」への回答を取り消す`,
        run: async () => {
          await withdrawAnswer(actor, poll.id)
          return { result: { ok: true }, done: { label: `「${poll.title}」への回答を取り消しました`, href: pollPath(poll.id) } }
        },
      }
    },
  },
  {
    name: 'create_poll',
    description:
      '日程調整を作る。作るとメンバー全員にお知らせメールが届く。同じ用件の候補日は、1つの日程調整にまとめる。作った人も、あとで自分の都合を答える必要がある。実行の前に、画面で利用者の確認が入る。',
    properties: {
      title: { type: 'string', description: '100文字まで' },
      options: OPTIONS_SCHEMA,
      kind: { ...KIND_SCHEMA, description: '日程が決まったときに作る予定の種類。activity = 活動（練習など）、event = イベント（ライブ・合宿など）' },
      deadline: DEADLINE_SCHEMA,
      location: { type: 'string' },
      location_url: { type: 'string', description: '地図やお店のページの URL を指定されたときだけ' },
      description: { type: 'string' },
    },
    required: ['title', 'options', 'kind'],
    status: '日程調整を準備しています',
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
      '受付中の日程調整を変える（作った人と管理者だけ）。変える項目だけを指定する。options を指定するときは、残す候補も含めてすべて並べる（外した候補への回答は消える）。実行の前に、画面で利用者の確認が入る。',
    properties: { id: ID_SCHEMA, title: { type: 'string' }, options: OPTIONS_SCHEMA, kind: KIND_SCHEMA, deadline: DEADLINE_SCHEMA, location: { type: 'string' }, location_url: { type: 'string' }, description: { type: 'string' } },
    required: ['id'],
    status: '日程調整の変更を準備しています',
    writes: true,
    prepare: async (ctx, input) => {
      const poll = await managedPoll(ctx, input)
      if (poll.status !== 'open') throw new ValidationError('受付中の日程調整だけ編集できます')
      const before = poll.options.map((option) => option.startsAt)
      if (input.options !== undefined) assertDateTimes(textList(input, 'options') ?? [null])
      const raw = {
        title: optionalText(input, 'title') ?? poll.title,
        description: optionalText(input, 'description') ?? poll.description ?? '',
        kind: input.kind ?? poll.kind,
        location: optionalText(input, 'location') ?? poll.location ?? '',
        locationUrl: optionalText(input, 'location_url') ?? poll.locationUrl ?? '',
        deadline: optionalText(input, 'deadline') ?? (poll.deadline ? dayKey(poll.deadline) : ''),
        options: textList(input, 'options') ?? before.map(toWallClockInput),
      }
      const next = parsePollInput(raw)
      const rows = changedRows([
        { label: '題名', before: poll.title, after: next.title },
        { label: '候補', before: optionsText(before), after: optionsText(next.options) },
        { label: '締切', before: deadlineLabel(poll.deadline), after: deadlineLabel(next.deadline) },
        { label: '予定の種類', before: KIND_LABEL[poll.kind], after: KIND_LABEL[next.kind] },
        { label: '場所', before: poll.location ?? '', after: next.location ?? '' },
        { label: '地図の URL', before: input.location_url === undefined ? '' : (poll.locationUrl ?? ''), after: input.location_url === undefined ? '' : (next.locationUrl ?? '') },
        { label: '説明', before: poll.description ?? '', after: next.description ?? '' },
      ])
      if (rows.length === 0) throw new ValidationError('変わるところがありません')
      const kept = new Set(next.options.map((date) => date.getTime()))
      const lost = before.some((date) => !kept.has(date.getTime())) && poll.responses.length > 0
      return {
        confirm: { title: `日程調整「${poll.title}」を変更する`, rows, warnings: [...(lost ? ['外した候補への回答は消えます'] : []), ...pastWarnings(next, ctx.now)] },
        run: async () => {
          await updatePollAsManager(ctx.actor, poll.id, raw)
          return { result: { ok: true, path: pollPath(poll.id) }, done: { label: `日程調整「${next.title}」を変更しました`, href: pollPath(poll.id) } }
        },
      }
    },
  },
  {
    name: 'decide_poll',
    description:
      '日程調整の日程を決める（作った人と管理者だけ）。選んだ候補の日時で予定ができ、みんなの回答が出欠として入り、全員にお知らせメールが届く。option_id は get_poll で調べる。実行の前に、画面で利用者の確認が入る。',
    properties: {
      id: ID_SCHEMA,
      option_id: { type: 'string', description: '決める候補' },
      title: { type: 'string', description: '予定の題名。省略すると日程調整の題名のまま' },
      location: { type: 'string', description: '予定の場所。省略すると日程調整の場所のまま' },
      kind: KIND_SCHEMA,
    },
    required: ['id', 'option_id'],
    status: '日程の確定を準備しています',
    writes: true,
    prepare: async (ctx, input) => {
      const poll = await managedPoll(ctx, input)
      if (poll.status !== 'open') throw new ValidationError('この日程調整は、すでに受付を終了しています')
      const tally = tallyPoll(poll.options, poll.responses).find((t) => t.option.id === input.option_id)
      if (!tally) throw new ValidationError('決める候補が正しくありません。get_poll で候補の option_id を調べてください')
      const { counts } = tally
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
          warnings: [...(isPastDay(tally.option.startsAt, ctx.now) ? ['過ぎた日付です'] : []), MAIL_WARNING, '決めたあとは、回答を受け付けなくなります'],
        },
        run: async () => {
          const schedule = await decidePoll(ctx.actor, poll.id, { optionId: tally.option.id, kind, title, location })
          ctx.defer('poll.notifyDecided', () => notifyPollDecided(ctx.actor.id, poll.id))
          const path = schedulePath(schedule.kind, schedule.id)
          return { result: { ok: true, kind: schedule.kind, id: schedule.id, path }, done: { label: `「${title}」を ${optionLabel(tally.option.startsAt)} に決めて、予定を作りました`, href: path } }
        },
      }
    },
  },
  {
    name: 'change_poll_status',
    description: '日程調整を中止する（cancel）、中止したものの受付を再開する（reopen）、削除する（delete）。作った人と管理者だけ。実行の前に、画面で利用者の確認が入る。',
    properties: { id: ID_SCHEMA, action: { type: 'string', enum: ['cancel', 'reopen', 'delete'] } },
    required: ['id', 'action'],
    status: '日程調整の操作を準備しています',
    writes: true,
    prepare: async (ctx, input) => {
      const poll = await managedPoll(ctx, input)
      const action = {
        cancel: { label: '中止', run: cancelPoll, from: 'open' },
        reopen: { label: '受付を再開', run: reopenPoll, from: 'canceled' },
        delete: { label: '削除', run: deletePollAsManager, from: null },
      }[String(input.action)]
      if (!action) throw new ValidationError('action は cancel・reopen・delete のどれかで指定してください')
      if (action.from && poll.status !== action.from) throw new ValidationError(`この日程調整は「${POLL_STATUS_LABEL[poll.status]}」なので、${action.label}できません`)
      const deleting = input.action === 'delete'
      return {
        confirm: {
          title: `日程調整を${action.label}する`,
          rows: [
            { label: '題名', value: poll.title },
            { label: '回答', value: `${poll.responses.length}名` },
          ],
          warnings: deleting ? ['集まった回答も消えます', UNDO_WARNING] : [],
        },
        run: async () => {
          await action.run(ctx.actor, poll.id)
          return { result: { ok: true }, done: { label: `日程調整「${poll.title}」を${action.label}しました`, href: deleting ? null : pollPath(poll.id) } }
        },
      }
    },
  },
]
