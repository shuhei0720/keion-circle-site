import type { PollSummary } from '@/features/polls/polls.types'
import type { ScheduleSummary } from '@/features/schedule/schedule.types'
import type { OpenTask } from '@/features/schedule/tasks.types'
import type { FeeSheetSummary } from '@/features/fees/fees.types'
import type { SongPollSummary } from '@/features/songs/songs.types'
import { buildHomeView, todoCount } from '../home.logic'

/** 予定の日時（日本時刻の数字を、そのまま UTC として持つ値） */
const at = (iso: string) => new Date(`${iso}:00.000Z`)
/** 現在の本来の時刻。日本時刻で書く */
const jst = (iso: string) => new Date(`${iso}:00+09:00`)
// 日本時刻 2027-01-10 12:00
const now = jst('2027-01-10T12:00')
const member = { id: 'viewer', isAdmin: false }
const admin = { id: 'viewer', isAdmin: true }

const schedule = (over: Partial<ScheduleSummary> = {}): ScheduleSummary => ({
  kind: 'activity',
  id: 's1',
  title: '定期練習',
  date: at('2027-01-15T19:00'),
  endsAt: null,
  location: null,
  locationUrl: null,
  counts: { yes: 0, maybe: 0, no: 0 },
  myStatus: null,
  myAnsweredAt: null,
  commentCount: 0,
  reportPostId: null,
  draftPostId: null,
  ...over,
})

const poll = (over: Partial<PollSummary> = {}): PollSummary => ({
  id: 'p1',
  title: '2月の練習',
  status: 'open',
  deadline: null,
  createdAt: at('2027-01-01T00:00'),
  createdBy: null,
  optionCount: 3,
  lastOptionAt: at('2027-02-20T19:00'),
  responseCount: 0,
  answeredByViewer: false,
  decided: null,
  schedule: null,
  scheduleDeleted: false,
  ...over,
})

describe('buildHomeView', () => {
  it('出欠を答えていない、これからの予定を「やること」に出す（近い順）', () => {
    const view = buildHomeView(
      [schedule({ id: 'later', date: at('2027-01-20T19:00') }), schedule({ id: 'soon', date: at('2027-01-12T19:00') }), schedule({ id: 'answered', myStatus: 'yes' })],
      [],
      member,
      now
    )
    expect(view.todo.schedulesToAnswer.map((s) => s.id)).toEqual(['soon', 'later'])
  })

  it('答えたばかりの予定は、ほかに未回答がある間は同じ場所に残す（下の行がせり上がって、押し間違えないように）。件数には数えない', () => {
    const answered = (minutes: number) => schedule({ id: 'answered', date: at('2027-01-12T19:00'), myStatus: 'yes', myAnsweredAt: new Date(now.getTime() - minutes * 60 * 1000) })
    const waiting = schedule({ id: 'waiting', date: at('2027-01-13T19:00') })
    const kept = buildHomeView([answered(9), waiting], [], member, now)
    expect(kept.todo.schedulesToAnswer.map((s) => s.id)).toEqual(['answered', 'waiting'])
    expect(kept.next).toEqual([])
    expect(todoCount(kept.todo)).toBe(1)

    const later = buildHomeView([answered(10), waiting], [], member, now)
    expect(later.todo.schedulesToAnswer.map((s) => s.id)).toEqual(['waiting'])
    expect(later.next.map((s) => s.id)).toEqual(['answered'])

    // 未回答が無くなったら、次の予定に移る
    const done = buildHomeView([answered(1)], [], member, now)
    expect(done.todo.schedulesToAnswer).toEqual([])
    expect(done.next.map((s) => s.id)).toEqual(['answered'])
  })

  it('もう始まった今日の予定は、出欠の催促に出さない', () => {
    const view = buildHomeView([schedule({ id: 'started', date: at('2027-01-10T10:00') }), schedule({ id: 'tonight', date: at('2027-01-10T19:00') })], [], member, now)
    expect(view.todo.schedulesToAnswer.map((s) => s.id)).toEqual(['tonight'])
  })

  it('まだ答えていない、受付中の日程調整だけを出す', () => {
    const view = buildHomeView([], [poll({ id: 'todo' }), poll({ id: 'answered', answeredByViewer: true }), poll({ id: 'decided', status: 'decided' }), poll({ id: 'canceled', status: 'canceled' })], member, now)
    expect(view.todo.pollsToAnswer.map((p) => p.id)).toEqual(['todo'])
  })

  it('候補の日がすべて過ぎた日程調整は、回答の催促に出さない（最後の候補の当日までは出す）', () => {
    const polls = [poll({ id: 'over', lastOptionAt: at('2027-01-09T19:00') }), poll({ id: 'today', lastOptionAt: at('2027-01-10T10:00') })]
    expect(buildHomeView([], polls, member, now).todo.pollsToAnswer.map((p) => p.id)).toEqual(['today'])
  })

  it('管理者には、活動報告がまだの終わった予定を出す（新しい順）', () => {
    const schedules = [
      schedule({ id: 'old', date: at('2026-12-20T19:00'), myStatus: 'yes' }),
      schedule({ id: 'recent', date: at('2027-01-08T19:00'), myStatus: 'yes' }),
      schedule({ id: 'reported', date: at('2027-01-05T19:00'), myStatus: 'yes', reportPostId: 'post1' }),
    ]
    expect(buildHomeView(schedules, [], admin, now).todo.reportsToWrite.map((s) => s.id)).toEqual(['recent', 'old'])
  })

  it('今日の予定でも、始まる時刻を過ぎていれば報告を書ける', () => {
    const view = buildHomeView([schedule({ id: 'today', date: at('2027-01-10T10:00'), myStatus: 'yes' })], [], admin, now)
    expect(view.todo.reportsToWrite.map((s) => s.id)).toEqual(['today'])
  })

  it('メンバーには、報告の催促を出さない', () => {
    const view = buildHomeView([schedule({ date: at('2027-01-08T19:00'), myStatus: 'yes' })], [], member, now)
    expect(view.todo.reportsToWrite).toEqual([])
  })

  it('60日より前に終わった予定は、報告の催促に出さない（昔の予定で埋まらないように）', () => {
    const view = buildHomeView([schedule({ date: at('2026-10-01T19:00'), myStatus: 'yes' })], [], admin, now)
    expect(view.todo.reportsToWrite).toEqual([])
  })

  it('下書きがあっても、公開するまでは「やること」に残す', () => {
    const view = buildHomeView([schedule({ date: at('2027-01-08T19:00'), myStatus: 'yes', draftPostId: 'draft1' })], [], admin, now)
    expect(view.todo.reportsToWrite).toHaveLength(1)
  })

  it('夕方になっても、今夜の予定は「これから」のまま（現在時刻を二重に日本時刻へ直さない）', () => {
    const tonight = schedule({ id: 'tonight', date: at('2027-01-10T19:00') })
    for (const clock of ['2027-01-10T15:00', '2027-01-10T16:30', '2027-01-10T18:59']) {
      const view = buildHomeView([tonight], [], admin, jst(clock))
      expect(view.todo.schedulesToAnswer.map((s) => s.id)).toEqual(['tonight'])
      expect(view.todo.reportsToWrite).toEqual([])
    }
    // 始まったら、出欠の催促から外れて、報告待ちになる
    const started = buildHomeView([tonight], [], admin, jst('2027-01-10T19:00'))
    expect(started.todo.schedulesToAnswer).toEqual([])
    expect(started.todo.reportsToWrite.map((s) => s.id)).toEqual(['tonight'])
  })

  it('日本時刻で日付が変わるまでは、前日の夜の予定を「終わった」にしない', () => {
    const lastNight = schedule({ id: 'night', date: at('2027-01-10T23:30'), myStatus: 'yes' })
    expect(buildHomeView([lastNight], [], member, jst('2027-01-10T23:59')).next.map((s) => s.id)).toEqual(['night'])
    expect(buildHomeView([lastNight], [], member, jst('2027-01-11T00:00')).next).toEqual([])
  })

  it('次の予定は、近い順に3件まで', () => {
    const schedules = ['05', '02', '04', '03', '01'].map((d) => schedule({ id: d, date: at(`2027-02-${d}T19:00`), myStatus: 'yes' }))
    expect(buildHomeView(schedules, [], member, now).next.map((s) => s.id)).toEqual(['01', '02', '03'])
  })

  it('次の予定には、「やること」に出した予定を重ねて出さない（その先の回答済みの予定を出す）', () => {
    const schedules = [
      schedule({ id: 'ask1', date: at('2027-01-12T19:00') }),
      schedule({ id: 'ask2', date: at('2027-01-13T19:00') }),
      schedule({ id: 'ask3', date: at('2027-01-14T19:00') }),
      schedule({ id: 'going', date: at('2027-01-20T19:00'), myStatus: 'yes' }),
    ]
    const view = buildHomeView(schedules, [], member, now)
    expect(view.todo.schedulesToAnswer.map((s) => s.id)).toEqual(['ask1', 'ask2', 'ask3'])
    expect(view.next.map((s) => s.id)).toEqual(['going'])
  })

  it('始まった今日の予定を答えていない人には、次の予定に出す（その日のうちは答えられる）', () => {
    const view = buildHomeView([schedule({ id: 'started', date: at('2027-01-10T10:00') })], [], member, now)
    expect(view.todo.schedulesToAnswer).toEqual([])
    expect(view.next.map((s) => s.id)).toEqual(['started'])
  })

  it('締切を過ぎた受付中の日程調整を、決められる人（作成者と管理者）に出す', () => {
    const overdue = poll({ id: 'overdue', deadline: at('2027-01-09T00:00'), createdBy: { id: 'someone', name: '作成者', avatarUrl: null } })
    const polls = [overdue, poll({ id: 'today', deadline: at('2027-01-10T00:00') }), poll({ id: 'none' }), poll({ id: 'decided', status: 'decided', deadline: at('2027-01-01T00:00') })]
    expect(buildHomeView([], polls, admin, now).todo.pollsToDecide.map((p) => p.id)).toEqual(['overdue'])
    expect(buildHomeView([], polls, member, now).todo.pollsToDecide).toEqual([])
    expect(buildHomeView([], polls, { id: 'someone', isAdmin: false }, now).todo.pollsToDecide.map((p) => p.id)).toEqual(['overdue'])
  })

  it('曲の投票は、1票も入れていない人に出す。締切を過ぎたら、管理者に決めるよう出す。候補が無くても出す', () => {
    const songPoll = (over: Partial<SongPollSummary>): SongPollSummary => ({
      id: 'song',
      title: '春のライブの曲',
      status: 'open',
      deadline: null,
      createdAt: at('2027-01-01T00:00'),
      candidateCount: 0,
      voterCount: 0,
      votedByViewer: false,
      chosenTitles: [],
      event: null,
      ...over,
    })
    const songPolls = [songPoll({ id: 'todo', deadline: at('2027-01-10T23:59') }), songPoll({ id: 'overdue', deadline: at('2027-01-09T23:59'), votedByViewer: true }), songPoll({ id: 'decided', status: 'decided', deadline: at('2027-01-09T23:59') })]
    // 演奏するライブが終わった投票は、決めないままでも出さない
    const played = (date: string) => songPoll({ id: date, deadline: at('2027-01-09T23:59'), event: { id: 'event', title: 'ライブ', date: at(date) } })
    const { todo: afterEvent } = buildHomeView([], [], admin, now, [played('2027-01-09T18:00'), played('2027-01-10T00:00')])
    expect([afterEvent.songPollsToVote, afterEvent.songPollsToDecide].map((polls) => polls.map((p) => p.id))).toEqual([['2027-01-10T00:00'], ['2027-01-10T00:00']])
    const { todo } = buildHomeView([], [], admin, now, songPolls)
    expect(todo.songPollsToVote.map((p) => p.id)).toEqual(['todo'])
    expect(todo.songPollsToDecide.map((p) => p.id)).toEqual(['overdue'])
    expect(todoCount(todo)).toBe(2)
    expect(buildHomeView([], [], member, now, songPolls).todo.songPollsToDecide).toEqual([])
  })

  it('やることの件数を数える', () => {
    const view = buildHomeView([schedule(), schedule({ id: 'done', date: at('2027-01-08T19:00'), myStatus: 'yes' })], [poll()], admin, now)
    expect(todoCount(view.todo)).toBe(3)
    expect(todoCount(buildHomeView([], [], admin, now).todo)).toBe(0)
  })

  it('集金は、自分がまだ払っていない分・受け取っていない分を出す。期限を過ぎたら、管理者に残りを出す', () => {
    const sheet = (id: string, over: Partial<FeeSheetSummary>, userId = 'viewer', settledAt: Date | null = null): FeeSheetSummary => ({
      id,
      title: id,
      direction: 'collect',
      deadline: null,
      createdAt: at('2027-01-01T00:00'),
      entries: [{ id: `${id}-entry`, userId, name: '名前', amount: 1000, settledAt }],
      ...over,
    })
    const fees = [
      sheet('pay', {}),
      sheet('paid', { deadline: at('2027-01-09T23:59') }, 'viewer', now),
      sheet('receive', { direction: 'pay' }),
      sheet('others', { deadline: at('2027-01-10T23:59') }, 'other'),
      sheet('overdue', { deadline: at('2027-01-09T23:59') }, 'other'),
    ]
    const ids = (viewer: typeof member) => {
      const { todo } = buildHomeView([], [], viewer, now, [], fees)
      return { count: todoCount(todo), pay: todo.feesToPay.map((f) => f.id), receive: todo.feesToReceive.map((f) => f.id), overdue: todo.feesOverdue.map((f) => f.id) }
    }
    expect(ids(member)).toEqual({ count: 2, pay: ['pay'], receive: ['receive'], overdue: [] })
    expect(ids(admin)).toEqual({ count: 3, pay: ['pay'], receive: ['receive'], overdue: ['overdue'] })
  })

  it('準備は、自分が担当の残りを日時の近い順に出す。担当のいないものは、これからの予定ごとにまとめて管理者に出す', () => {
    const task = (id: string, assigneeId: string | null, date: Date | null, scheduleId = id): OpenTask => ({ id, title: id, assigneeId, schedule: { kind: 'activity', id: scheduleId, title: '練習', date } })
    const tasks = [
      task('日時未定', 'viewer', null),
      task('来週', 'viewer', at('2027-01-17T19:00')),
      task('60日前', 'viewer', at('2026-11-11T12:00')),
      task('61日前', 'viewer', at('2026-11-11T11:59')),
      task('ほかの人の分', 'other', at('2027-01-17T19:00')),
      task('空き2', null, at('2027-01-17T19:00'), 's2'),
      task('空き1', null, at('2027-01-10T09:00'), 's1'),
      task('空き3', null, at('2027-01-17T19:00'), 's2'),
      task('終わった予定の空き', null, at('2027-01-09T19:00')),
    ]
    const view = (viewer: typeof member) => {
      const { todo } = buildHomeView([], [], viewer, now, [], [], tasks)
      return { count: todoCount(todo), mine: todo.tasksToDo.map((t) => t.id), free: todo.tasksToAssign.map(({ schedule, titles }) => [schedule.id, ...titles]) }
    }
    expect(view(member)).toEqual({ count: 3, mine: ['60日前', '来週', '日時未定'], free: [] })
    expect(view(admin)).toEqual({ count: 5, mine: ['60日前', '来週', '日時未定'], free: [['s1', '空き1'], ['s2', '空き2', '空き3']] })
  })

  it('過ぎた日のスタジオの予約は、済みにし忘れていても出さない', () => {
    const booking = (day: string): OpenTask => ({ id: day, title: 'スタジオの予約', assigneeId: 'viewer', schedule: { kind: 'activity', id: day, title: '練習', date: at(`${day}T19:00`) } })
    const { todo } = buildHomeView([], [], member, now, [], [], [booking('2027-01-09'), booking('2027-01-10')])
    expect(todo.tasksToDo.map((t) => t.id)).toEqual(['2027-01-10'])
  })
})
