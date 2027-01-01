// 日程調整を調べる・答える道具。
import { ValidationError } from '@/lib/errors'
import { formatPeriod, formatWallClock } from '@/lib/wallclock'
import { listActiveMembers } from '@/features/members/members.service'
import { displayName } from '@/features/members/members.types'
import { ownAnswer } from '@/features/polls/guests.logic'
import { POLL_STATUS_LABEL, allAnswers, isBlankComment, isPastDeadline, parseAnswers, tallyPoll, waitingNames } from '@/features/polls/polls.logic'
import { answerPoll, getPoll, listPolls } from '@/features/polls/polls.service'
import type { AnswerValue, PollDetail, PollPeriod, PollSummary } from '@/features/polls/polls.types'
import { afterPartyState } from '@/features/schedule/after-party.logic'
import { KIND_LABEL, STATUS_MARK, isAttendanceStatus, schedulePath } from '@/features/schedule/schedule.logic'
import { ID_SCHEMA, optionalText, readTool, requiredText, type AssistantTool, type ToolInput } from './tool'

export const pollPath = (id: string) => `/polls/${id}`
export const optionLabel = ({ startsAt, endsAt }: PollPeriod) => formatPeriod(startsAt, endsAt)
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
    decided: poll.decided ? optionLabel(poll.decided) : null,
    schedule: poll.schedule ? schedulePath(poll.schedule.kind, poll.schedule.id) : null,
    schedule_deleted: poll.scheduleDeleted,
  }
}

const marks = (poll: PollDetail, answers: Partial<Record<string, AnswerValue>>) =>
  poll.options.map((option) => {
    const value = answers[option.id]
    return `${formatPeriod(option.startsAt, option.endsAt, 'short')} ${value ? STATUS_MARK[value] : '−'}`
  })

export const pollTools: AssistantTool[] = [
  readTool({
    name: 'list_polls',
    description: '日程調整（みんなの都合を ○△× で集めて日程を決めるもの）の一覧を調べる。schedule_deleted が true のものは、決めたあとで、作った予定が削除されている。',
    properties: { only_open: { type: 'boolean', description: 'true なら、回答受付中のものだけ' } },
    status: '日程調整を確認中',
    read: async ({ actor, now }, input) => {
      const polls = (await listPolls(actor)).filter((poll) => input.only_open !== true || poll.status === 'open')
      return { total: polls.length, polls: polls.slice(0, 30).map((poll) => describePoll(poll, now)) }
    },
  }),
  readTool({
    name: 'get_poll',
    description: '日程調整1件の詳しい内容を調べる。候補ごとの ○△× の数と名前（names）、いちばん都合のよい候補（best。同点なら2つ以上。答えた人が2人になるまでと、○ も △ も無いときは無い）、頼んだ人の回答（my_answers）、まだ答えていない人（not_answered）、あとから足された候補だけ答えていない人（partly_answered）が分かる。without_login は、サイトにログインせずに、回答用のリンクから答えた人。決まっていれば、decided が決まった日時（作った予定の日時を直していれば、予定のいまの日時）。schedule_deleted が true なら、作った予定は削除されている。',
    properties: { id: ID_SCHEMA },
    required: ['id'],
    status: '日程調整の回答を確認中',
    read: async ({ actor, now }, input) => {
      const poll = await getPoll(actor, requiredText(input, 'id'))
      const answered = [
        ...poll.responses.map(({ user, answers }) => ({ name: displayName(user), answers })),
        ...poll.guests.map(({ name, answers }) => ({ name, answers })),
      ]
      const namesOf = (optionId: string, value: AnswerValue) => answered.filter(({ answers }) => answers[optionId] === value).map(({ name }) => name)
      const mine = poll.responses.find(({ user }) => user.id === actor.id)
      const waiting = waitingNames(poll, await listActiveMembers(), now)
      return {
        id: poll.id,
        path: pollPath(poll.id),
        title: poll.title,
        status: POLL_STATUS_LABEL[poll.status],
        description: poll.description,
        location: poll.location,
        after_party: afterPartyState(poll.afterParty),
        becomes: KIND_LABEL[poll.kind],
        deadline: deadlineLabel(poll.deadline) || null,
        created_by: displayName(poll.createdBy),
        options: tallyPoll(poll.options, allAnswers(poll)).map(({ option, counts, best }) => ({
          option_id: option.id,
          date: optionLabel(option),
          yes: counts.yes,
          maybe: counts.maybe,
          no: counts.no,
          best,
          // 予定の日時を、あとで別の日時に直していたら、どの候補にも付かない（下の decided が、いまの日時）
          decided: poll.decided?.startsAt.getTime() === option.startsAt.getTime(),
        })),
        decided: poll.decided ? optionLabel(poll.decided) : null,
        not_answered: waiting.unanswered,
        partly_answered: poll.status !== 'open' ? null : waiting.partly,
        schedule: poll.schedule ? schedulePath(poll.schedule.kind, poll.schedule.id) : null,
        schedule_deleted: poll.scheduleDeleted,
        my_answers: mine ? marks(poll, mine.answers) : null,
        without_login: poll.guests.map(({ name }) => name),
        // 候補と人が多いと、長さの上限でうしろが切れる。名前とコメントは最後に置く
        names: poll.options.map((option) => ({ date: optionLabel(option), yes: namesOf(option.id, 'yes'), maybe: namesOf(option.id, 'maybe'), no: namesOf(option.id, 'no') })),
        comments: [...poll.responses.map(({ user, comment }) => ({ name: displayName(user), comment })), ...poll.guests.map(({ name, comment }) => ({ name, comment }))].filter(({ comment }) => comment),
      }
    },
  }),
  {
    name: 'answer_poll',
    description: '日程調整に、頼んだ人自身の都合を答える。候補の option_id は get_poll で調べる。利用者が言っていない候補が残るときは、その候補をどうするか聞いてから、まとめて答える。指定しなかった候補は、前の回答のまま残る。何度でも変えられる。もう答えた人がコメントだけを足す・直すときは、answers を省く（回答は前のまま残る）。ログインせずに自分の名前で入れてあった回答を、そのまま自分の回答にするときは、id だけを渡す。コメント（comment）を書くときと、ログインせずに入れてあった回答を引き継ぐときだけ、実行の前に画面で利用者の確認が入る。',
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
      comment: { type: 'string', description: 'みんなに見えるコメント（300文字まで）。利用者が書いてほしいと言ったときだけ指定する。省略すると前のまま。書き換えはできるが、前のコメントを空にする（消す）ことはできない。回答だけを変えるときは、省略する' },
    },
    required: ['id'],
    status: '日程調整に回答中',
    writes: true,
    prepare: async ({ actor }, input) => {
      const poll = await getPoll(actor, requiredText(input, 'id'))
      // 確認させてから、保存で断らない
      if (poll.status !== 'open') throw new ValidationError('この日程調整は受付を終了しています')
      const mine = ownAnswer(poll, await listActiveMembers(), actor.id)
      const answers: Record<string, unknown> = { ...mine?.answers }
      // null は、省いたのと同じに扱う（comment と同じ）
      if (input.answers !== undefined && input.answers !== null && !Array.isArray(input.answers)) throw new ValidationError('answers は、候補ごとの回答の一覧で指定してください')
      if (input.comment !== undefined && input.comment !== null && typeof input.comment !== 'string') throw new ValidationError('comment は、文字で指定してください')
      // ログインせずに入れた回答を引き継ぐだけの頼みは、何も指定しなくても通す
      if (!input.answers?.length && input.comment === undefined && !mine?.guest) throw new ValidationError('answers か comment を指定してください')
      for (const answer of (input.answers ?? []) as ToolInput[]) {
        const option = poll.options.find((o) => o.id === answer?.option_id)
        if (!option || !isAttendanceStatus(answer.value)) throw new ValidationError('候補か回答の指定が正しくありません。get_poll で候補の option_id を調べてください')
        answers[option.id] = answer.value
      }
      const asked = optionalText(input, 'comment')
      // コメントを消すのは、戻せないので、AI には行わせない。画面に出ない文字だけのコメントも、消すのと同じ
      const isEmptied = asked !== undefined && isBlankComment(asked)
      if (isEmptied && mine?.comment) {
        throw new ValidationError(`コメントを消すことは、ここではできません。日程調整のページ（${pollPath(poll.id)}）で消すように、利用者に伝えてください。回答だけを変えるなら、comment を省いて呼び直してください`)
      }
      const parsed = parseAnswers(answers, poll.options.map((o) => o.id), isEmptied ? '' : (asked ?? mine?.comment))
      const summary = poll.options.map((o) => `${formatPeriod(o.startsAt, o.endsAt, 'short')} ${parsed.answers[o.id] ? STATUS_MARK[parsed.answers[o.id]] : '−'}`)
      const before = mine?.comment ?? ''
      const after = parsed.comment ?? ''
      const comment = before && before !== after ? `${before} → ${after}` : after
      // 何も変わらない呼び出しに「回答しました」と返さない（ログインせずに入れた回答を引き継ぐときは、変わる）
      if (!input.answers?.length && before === after && !mine?.guest) throw new ValidationError('変わるところがありません。answers か、新しい comment を指定してください')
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
          return { result: { ok: true, answers: summary, comment: after || null }, done: { label: `「${poll.title}」に回答しました（${summary.join('、')}）`, href: pollPath(poll.id) } }
        },
      }
    },
  },
]
