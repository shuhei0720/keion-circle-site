import { buildCalendarWeeks, isCurrentSection, isMonthKey, shiftMonth } from '../shell.logic'

describe('buildCalendarWeeks', () => {
  it('2027年1月は金曜始まりで、6週になる', () => {
    const weeks = buildCalendarWeeks('2027-01')
    expect(weeks).toHaveLength(6)
    expect(weeks[0].map((c) => c?.day ?? null)).toEqual([null, null, null, null, null, 1, 2])
    expect(weeks[5].map((c) => c?.day ?? null)).toEqual([31, null, null, null, null, null, null])
  })

  it('日曜始まりで28日の月（2026年2月）は、ちょうど4週で空きマスが無い', () => {
    const weeks = buildCalendarWeeks('2026-02')
    expect(weeks).toHaveLength(4)
    expect(weeks.flat().every((c) => c !== null)).toBe(true)
  })

  it('うるう年の2月は29日まである', () => {
    const days = buildCalendarWeeks('2028-02').flat().filter(Boolean)
    expect(days).toHaveLength(29)
    expect(days.at(-1)).toEqual({ day: 29, key: '2028-02-29' })
  })

  it('どの週も7マス', () => {
    expect(buildCalendarWeeks('2026-12').every((w) => w.length === 7)).toBe(true)
  })
})

describe('shiftMonth', () => {
  it('年をまたいで前後の月を返す', () => {
    expect(shiftMonth('2027-01', -1)).toBe('2026-12')
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2026-06', 0)).toBe('2026-06')
  })
})

describe('isMonthKey', () => {
  it.each(['2026-12', '2027-01'])('%s は年月', (v) => expect(isMonthKey(v)).toBe(true))
  it.each(['2026-13', '2026-00', '2026-1', '202612', '', null, undefined, 202612])('%p は年月ではない', (v) => expect(isMonthKey(v)).toBe(false))
})

describe('isCurrentSection', () => {
  it('ホームは完全一致のときだけ', () => {
    expect(isCurrentSection('/', '/')).toBe(true)
    expect(isCurrentSection('/posts', '/')).toBe(false)
  })

  it('下の階層にいても、その項目を現在地にする', () => {
    expect(isCurrentSection('/posts/abc/edit', '/posts')).toBe(true)
    expect(isCurrentSection('/polls/new', '/polls')).toBe(true)
  })

  it('前方一致だけでは現在地にしない（/postscript は /posts ではない）', () => {
    expect(isCurrentSection('/postscript', '/posts')).toBe(false)
  })

  it('予定の個別ページ（活動・イベント）は「予定」を現在地にする', () => {
    expect(isCurrentSection('/activity-schedules/a1', '/schedule')).toBe(true)
    expect(isCurrentSection('/events/e1/edit', '/schedule')).toBe(true)
    expect(isCurrentSection('/schedule', '/schedule')).toBe(true)
  })
})
