import type { PollSummary } from '@/features/polls/polls.types'
import type { ScheduleSummary } from '@/features/schedule/schedule.types'
import { buildHomeView, todoCount } from '../home.logic'

const at = (iso: string) => new Date(`${iso}:00.000Z`)
const now = at('2027-01-10T12:00')

const schedule = (over: Partial<ScheduleSummary> = {}): ScheduleSummary => ({
  kind: 'activity',
  id: 's1',
  title: '定期練習',
  date: at('2027-01-15T19:00'),
  location: null,
  locationUrl: null,
  counts: { yes: 0, maybe: 0, no: 0 },
  myStatus: null,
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
  responseCount: 0,
  answeredByViewer: false,
  decidedAt: null,
  schedule: null,
  ...over,
})

describe('buildHomeView', () => {
  it('出欠を答えていない、これからの予定を「やること」に出す（近い順）', () => {
    const view = buildHomeView(
      [schedule({ id: 'later', date: at('2027-01-20T19:00') }), schedule({ id: 'soon', date: at('2027-01-12T19:00') }), schedule({ id: 'answered', myStatus: 'yes' })],
      [],
      false,
      now
    )
    expect(view.todo.schedulesToAnswer.map((s) => s.id)).toEqual(['soon', 'later'])
  })

  it('もう始まった今日の予定は、出欠の催促に出さない', () => {
    const view = buildHomeView([schedule({ id: 'started', date: at('2027-01-10T10:00') }), schedule({ id: 'tonight', date: at('2027-01-10T19:00') })], [], false, now)
    expect(view.todo.schedulesToAnswer.map((s) => s.id)).toEqual(['tonight'])
  })

  it('まだ答えていない、受付中の日程調整だけを出す', () => {
    const view = buildHomeView([], [poll({ id: 'todo' }), poll({ id: 'answered', answeredByViewer: true }), poll({ id: 'decided', status: 'decided' }), poll({ id: 'canceled', status: 'canceled' })], false, now)
    expect(view.todo.pollsToAnswer.map((p) => p.id)).toEqual(['todo'])
  })

  it('管理者には、活動報告がまだの終わった予定を出す（新しい順）', () => {
    const schedules = [
      schedule({ id: 'old', date: at('2026-12-20T19:00'), myStatus: 'yes' }),
      schedule({ id: 'recent', date: at('2027-01-08T19:00'), myStatus: 'yes' }),
      schedule({ id: 'reported', date: at('2027-01-05T19:00'), myStatus: 'yes', reportPostId: 'post1' }),
    ]
    expect(buildHomeView(schedules, [], true, now).todo.reportsToWrite.map((s) => s.id)).toEqual(['recent', 'old'])
  })

  it('今日の予定でも、始まる時刻を過ぎていれば報告を書ける', () => {
    const view = buildHomeView([schedule({ id: 'today', date: at('2027-01-10T10:00'), myStatus: 'yes' })], [], true, now)
    expect(view.todo.reportsToWrite.map((s) => s.id)).toEqual(['today'])
  })

  it('メンバーには、報告の催促を出さない', () => {
    const view = buildHomeView([schedule({ date: at('2027-01-08T19:00'), myStatus: 'yes' })], [], false, now)
    expect(view.todo.reportsToWrite).toEqual([])
  })

  it('60日より前に終わった予定は、報告の催促に出さない（昔の予定で埋まらないように）', () => {
    const view = buildHomeView([schedule({ date: at('2026-10-01T19:00'), myStatus: 'yes' })], [], true, now)
    expect(view.todo.reportsToWrite).toEqual([])
  })

  it('下書きがあっても、公開するまでは「やること」に残す', () => {
    const view = buildHomeView([schedule({ date: at('2027-01-08T19:00'), myStatus: 'yes', draftPostId: 'draft1' })], [], true, now)
    expect(view.todo.reportsToWrite).toHaveLength(1)
  })

  it('次の予定は、近い順に3件まで（答えたかどうかは問わない）', () => {
    const schedules = ['05', '02', '04', '03', '01'].map((d) => schedule({ id: d, date: at(`2027-02-${d}T19:00`), myStatus: 'yes' }))
    expect(buildHomeView(schedules, [], false, now).upcoming.map((s) => s.id)).toEqual(['01', '02', '03'])
  })

  it('やることの件数を数える', () => {
    const view = buildHomeView([schedule(), schedule({ id: 'done', date: at('2027-01-08T19:00'), myStatus: 'yes' })], [poll()], true, now)
    expect(todoCount(view.todo)).toBe(3)
    expect(todoCount(buildHomeView([], [], true, now).todo)).toBe(0)
  })
})
