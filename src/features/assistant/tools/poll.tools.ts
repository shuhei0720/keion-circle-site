// 日程調整を調べる・答える道具。
import { ValidationError } from '@/lib/errors'
import { formatWallClock } from '@/lib/wallclock'
import { listActiveMembers } from '@/features/members/members.service'
import { displayName } from '@/features/members/members.types'
import { ownAnswer } from '@/features/polls/guests.logic'
import { POLL_STATUS_LABEL, allAnswers, isPastDeadline, parseAnswers, tallyPoll, waitingNames } from '@/features/polls/polls.logic'
import { answerPoll, getPoll, listPolls } from '@/features/polls/polls.service'
import type { AnswerValue, PollDetail, PollSummary } from '@/features/polls/polls.types'
import { KIND_LABEL, STATUS_MARK, isAttendanceStatus, schedulePath } from '@/features/schedule/schedule.logic'
import { ID_SCHEMA, optionalText, readTool, requiredText, type AssistantTool, type ToolInput } from './tool'

export const pollPath = (id: string) => `/polls/${id}`
export const optionLabel = (date: Date) => formatWallClock(date, 'full')
export const deadlineLabel = (deadline: Date | null) => (deadline ? formatWallClock(deadline, 'date') : '')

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

const marks = (poll: PollDetail, answers: Partial<Record<string, AnswerValue>>) =>
  poll.options.map((option) => {
    const value = answers[option.id]
    return `${formatWallClock(option.startsAt, 'short')} ${value ? STATUS_MARK[value] : '−'}`
  })

export const pollTools: AssistantTool[] = [
  readTool({
    name: 'list_polls',
    description: '日程調整（みんなの都合を ○△× で集めて日程を決めるもの）の一覧を調べる。',
    properties: { only_open: { type: 'boolean', description: 'true なら、回答受付中のものだけ' } },
    status: '日程調整を確認中',
    read: async ({ actor, now }, input) => {
      const polls = (await listPolls(actor)).filter((poll) => input.only_open !== true || poll.status === 'open')
      return { total: polls.length, polls: polls.slice(0, 30).map((poll) => describePoll(poll, now)) }
    },
  }),
  readTool({
    name: 'get_poll',
    description: '日程調整1件の詳しい内容を調べる。候補ごとの ○△× の数、だれがどう答えたか、いちばん都合のよい候補、まだ答えていない人（not_answered）、あとから足された候補だけ答えていない人（partly_answered）が分かる。without_login の人は、サイトにログインせずに、回答用のリンクから答えた人。',
    properties: { id: ID_SCHEMA },
    required: ['id'],
    status: '日程調整の回答を確認中',
    read: async ({ actor, now }, input) => {
      const poll = await getPoll(actor, requiredText(input, 'id'))
      const waiting = waitingNames(poll, await listActiveMembers(), now)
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
        options: tallyPoll(poll.options, allAnswers(poll)).map(({ option, counts, best }) => ({
          option_id: option.id,
          date: optionLabel(option.startsAt),
          yes: counts.yes,
          maybe: counts.maybe,
          no: counts.no,
          best,
          decided: option.id === poll.decidedOptionId,
        })),
        responses: [
          ...poll.responses.map((response) => ({ name: displayName(response.user), is_me: response.user.id === actor.id, answers: marks(poll, response.answers), comment: response.comment })),
          ...poll.guests.map((guest) => ({ name: guest.name, without_login: true, answers: marks(poll, guest.answers), comment: guest.comment })),
        ],
        not_answered: waiting.unanswered,
        partly_answered: poll.status !== 'open' ? null : waiting.partly,
        schedule: poll.schedule ? schedulePath(poll.schedule.kind, poll.schedule.id) : null,
      }
    },
  }),
  {
    name: 'answer_poll',
    description: '日程調整に、頼んだ人自身の都合を答える。候補の option_id は get_poll で調べる。指定しなかった候補は、前の回答のまま残る。何度でも変えられる。コメント（comment）を書くときと、ログインせずに入れてあった回答を引き継ぐときだけ、実行の前に画面で利用者の確認が入る。',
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
      comment: { type: 'string', description: 'みんなに見えるコメント（300文字まで）。利用者が書いてほしいと言ったときだけ指定する。省略すると前のまま' },
    },
    required: ['id', 'answers'],
    status: '日程調整に回答中',
    writes: true,
    prepare: async ({ actor }, input) => {
      const poll = await getPoll(actor, requiredText(input, 'id'))
      const mine = ownAnswer(poll, await listActiveMembers(), actor.id)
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
      const comment = before && before !== after ? `${before} → ${after || '（なし）'}` : after
      return {
        // コメントは全員に見える。利用者が AI にだけ話したことが、知らないうちに書かれないように確かめる。
        // ログインせずに自分の名前で入っている回答は、別の人が入れたものかもしれないので、引き継ぐ前に見せる
        confirm:
          before === after && !mine?.guest
            ? undefined
            : {
                title: `「${poll.title}」に回答する`,
                rows: [
                  { label: '回答', value: summary.join('\n') },
                  ...(comment ? [{ label: 'コメント', value: comment }] : []),
                ],
                warnings: [
                  ...(mine?.guest ? [`ログインせずに入力された「${mine.guest.name}」の回答を、自分の回答にします`] : []),
                  ...(after ? ['コメントは、メンバー全員と、回答用の URL を知っている人に見えます'] : []),
                ],
              },
        also: `「${poll.title}」に回答する（${summary.join('、')}）`,
        run: async () => {
          await answerPoll(actor, poll.id, answers, after)
          return { result: { ok: true, answers: summary }, done: { label: `「${poll.title}」に回答しました（${summary.join('、')}）`, href: pollPath(poll.id) } }
        },
      }
    },
  },
]
