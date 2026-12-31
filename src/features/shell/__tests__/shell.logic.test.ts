import { buildCalendarWeeks, calendarMonth, isCurrentSection, isMonthKey, shiftMonth, THEME_BOOT_SCRIPT, THEME_STORAGE_KEY, themeFromStored } from '../shell.logic'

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
  it.each(['2026-12', '2027-01', '1900-01', '2099-12'])('%s は年月', (v) => expect(isMonthKey(v)).toBe(true))
  it.each(['2026-13', '2026-00', '2026-1', '202612', '0000-01', '1899-12', '2100-01', '9999-12', '', null, undefined, 202612])('%p は年月ではない', (v) => expect(isMonthKey(v)).toBe(false))
})

describe('calendarMonth（サイドバーのカレンダーに出す月）', () => {
  const month = (pathname: string, asked: string[], page: string | null = null) => calendarMonth(pathname, { asked, page, current: '2026-12' })

  it('月ごとの予定を見ている間は、その月', () => {
    expect(month('/schedule', ['2027-02'])).toBe('2027-02')
    expect(month('/schedule', ['2026-12'])).toBe('2026-12')
    // ページが前の月を出したままでも、URL の月を先に使う（月を移った直後）
    expect(month('/schedule', ['2027-02'], '2027-01')).toBe('2027-02')
  })

  it('月の指定が無い・読めないときは、今月', () => {
    for (const asked of [[], [''], ['2027-13'], ['2027-2'], ['abc']]) expect(month('/schedule', asked)).toBe('2026-12')
  })

  it('月の指定が無い・読めない・2つあるときは、ページが出している月に合わせる（開いたまま月をまたいだときも、本文とずれない）', () => {
    for (const asked of [[], ['abc'], ['2027-02', '2027-03']]) expect(month('/schedule', asked, '2027-01')).toBe('2027-01')
    // ページの月がまだ分からなければ、今月
    expect(month('/schedule', ['2027-02', '2027-03'])).toBe('2026-12')
  })

  it('ほかのページでは、URL に month があっても今月（活動報告の月別など）', () => {
    for (const pathname of ['/', '/posts', '/schedule/x', '/events']) expect(month(pathname, ['2027-02'], '2027-02')).toBe('2026-12')
  })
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

  it.each([
    ['/activity-schedules/a1', '/activity-schedules'],
    ['/events/e1/edit', '/events'],
    // 練習とライブの両方が並ぶ画面
    ['/schedule', null],
  ])('%s では、%s だけを現在地にする', (pathname, current) => {
    expect(['/activity-schedules', '/events'].filter((href) => isCurrentSection(pathname, href))).toEqual(current ? [current] : [])
  })
})

describe('themeFromStored', () => {
  it('「紫」を覚えていれば、紫の配色', () => expect(themeFromStored('purple')).toBe('purple'))
  it.each(['light', '', 'dark', 'PURPLE', null, undefined])('%p は標準の配色', (value) => expect(themeFromStored(value)).toBe('light'))
})

describe('THEME_BOOT_SCRIPT（ページを描く前に配色を反映する）', () => {
  const run = () => new Function(THEME_BOOT_SCRIPT)()

  afterEach(() => {
    localStorage.clear()
    delete document.documentElement.dataset.theme
    jest.restoreAllMocks()
  })

  it('紫を覚えていれば、<html> に紫の印を付ける', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'purple')
    run()
    expect(document.documentElement.dataset.theme).toBe('purple')
  })

  it('何も覚えていなければ、印を付けない（標準の配色）', () => {
    run()
    expect(document.documentElement.dataset.theme).toBeUndefined()
  })

  it('標準を覚えていれば、印を付けない', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'light')
    run()
    expect(document.documentElement.dataset.theme).toBeUndefined()
  })

  it('保存先が使えない端末でも、エラーにせず標準の配色のままにする', () => {
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('保存先が使えません')
    })
    expect(run).not.toThrow()
    expect(document.documentElement.dataset.theme).toBeUndefined()
  })
})
