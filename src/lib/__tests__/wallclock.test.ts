import {
  addDays,
  dayKey,
  daysUntil,
  endOf,
  formatInstant,
  formatPeriod,
  formatWallClock,
  happenedWithinDays,
  hasPassed,
  instantToWallClock,
  isPastDay,
  isPastYear,
  monthKey,
  parseWallClock,
  startOfDay,
  toTimeInput,
  toWallClockInput,
  wallClockToInstant,
} from '@/lib/wallclock'

describe('parseWallClock', () => {
  it('入力欄の値を、数字をそのまま UTC とした値にする', () => {
    expect(parseWallClock('2027-01-11T18:00')?.toISOString()).toBe('2027-01-11T18:00:00.000Z')
  })

  it('日付だけなら 0:00 にする', () => {
    expect(parseWallClock('2027-01-11')?.toISOString()).toBe('2027-01-11T00:00:00.000Z')
  })

  it('ISO 形式（秒・Z つき）も同じ数字として読む', () => {
    expect(parseWallClock('2027-01-11T18:00:30.000Z')?.toISOString()).toBe('2027-01-11T18:00:30.000Z')
  })

  it.each(['', null, undefined, 'あした', '2027/01/11 18:00', '2027-02-30T10:00', '2027-13-01T10:00', '2027-01-11T24:00', '2027-01-11T10:60'])(
    '読めない値 %p は null',
    (input) => {
      expect(parseWallClock(input)).toBeNull()
    }
  )
})

describe('toWallClockInput', () => {
  it('保存値を入力欄の値に戻す（往復で変わらない）', () => {
    const saved = parseWallClock('2027-01-05T09:05')!
    expect(toWallClockInput(saved)).toBe('2027-01-05T09:05')
  })
})

describe('formatWallClock', () => {
  const date = new Date('2027-01-11T18:05:00.000Z')

  it.each([
    ['full', '2027年1月11日(月) 18:05'],
    ['date', '2027年1月11日(月)'],
    ['short', '1月11日(月) 18:05'],
    ['shortDate', '1月11日(月)'],
    ['slash', '1/11(月) 18:05'],
    ['slashDate', '1/11(月)'],
    ['dots', '2027.1.11'],
    ['time', '18:05'],
  ] as const)('%s の表記', (style, expected) => {
    expect(formatWallClock(date, style)).toBe(expected)
  })

  it('実行環境のタイムゾーンに左右されない（保存値の数字をそのまま使う）', () => {
    expect(formatWallClock(new Date('2027-01-11T23:30:00.000Z'), 'full')).toBe('2027年1月11日(月) 23:30')
  })
})

describe('本来の時刻との変換', () => {
  it('本来の時刻を壁時計時刻に直すと 9 時間進む', () => {
    expect(instantToWallClock(new Date('2026-12-25T16:00:00.000Z')).toISOString()).toBe('2026-12-26T01:00:00.000Z')
  })

  it('壁時計時刻を本来の時刻に直すと 9 時間戻る', () => {
    expect(wallClockToInstant(new Date('2027-01-11T18:00:00.000Z')).toISOString()).toBe('2027-01-11T09:00:00.000Z')
  })

  it('作成日時は日本時刻で表記する', () => {
    expect(formatInstant(new Date('2026-12-25T16:00:00.000Z'), 'full')).toBe('2026年12月26日(土) 1:00')
  })
})

describe('日付の計算', () => {
  it('dayKey / monthKey', () => {
    const date = new Date('2027-01-05T23:59:00.000Z')
    expect(dayKey(date)).toBe('2027-01-05')
    expect(monthKey(date)).toBe('2027-01')
  })

  it('startOfDay はその日の 0:00', () => {
    expect(startOfDay(new Date('2027-01-05T23:59:00.000Z')).toISOString()).toBe('2027-01-05T00:00:00.000Z')
  })

  it('addDays は月をまたげる', () => {
    expect(addDays(new Date('2027-01-31T10:00:00.000Z'), 1).toISOString()).toBe('2027-02-01T10:00:00.000Z')
  })
})

describe('今日・過去の判定（日本時刻の日付で切り替わる）', () => {
  // 12月23日 19:00 開始の予定
  const schedule = parseWallClock('2026-12-23T19:00')!

  it('日本時刻で当日の 23:59 は「今日」で、まだ過去の日ではない', () => {
    const now = new Date('2026-12-23T14:59:00.000Z') // JST 12/23 23:59
    expect(daysUntil(schedule, now)).toBe(0)
    expect(isPastDay(schedule, now)).toBe(false)
  })

  it('日本時刻で翌日の 0:00 になったら過去の日', () => {
    const now = new Date('2026-12-23T15:00:00.000Z') // JST 12/24 0:00
    expect(daysUntil(schedule, now)).not.toBe(0)
    expect(isPastDay(schedule, now)).toBe(true)
  })

  it('前日はまだ今日でも過去でもない', () => {
    const now = new Date('2026-12-22T14:59:00.000Z') // JST 12/22 23:59
    expect(daysUntil(schedule, now)).not.toBe(0)
    expect(isPastDay(schedule, now)).toBe(false)
  })

  it('hasPassed は開始時刻ちょうどで true になる', () => {
    expect(hasPassed(schedule, new Date('2026-12-23T09:59:59.000Z'))).toBe(false) // JST 18:59:59
    expect(hasPassed(schedule, new Date('2026-12-23T10:00:00.000Z'))).toBe(true) // JST 19:00
  })

  it('happenedWithinDays は、ちょうど days 日前を含む', () => {
    const now = new Date('2027-02-21T10:00:00.000Z') // JST 2/21 19:00（予定の60日後）
    expect(happenedWithinDays(schedule, now, 60)).toBe(true)
    expect(happenedWithinDays(schedule, new Date(now.getTime() + 1000), 60)).toBe(false)
    expect(happenedWithinDays(schedule, now, 59)).toBe(false)
  })
})

describe('isPastYear', () => {
  it('日本時刻で年が変わるまでは、今年の予定として扱う', () => {
    const date = parseWallClock('2026-12-31T23:00')!
    expect(isPastYear(date, new Date('2026-12-31T14:59:00Z'))).toBe(false)
    expect(isPastYear(date, new Date('2026-12-31T15:00:00Z'))).toBe(true)
    expect(isPastYear(parseWallClock('2028-01-01T10:00')!, new Date('2026-12-31T15:00:00Z'))).toBe(false)
  })
})

describe('daysUntil', () => {
  // 日本時刻 2026-12-25 23:30（UTC では 14:30）
  const now = new Date('2026-12-25T14:30:00Z')
  it.each([
    ['2026-12-25T00:00', 0],
    ['2026-12-26T00:00', 1],
    ['2026-12-28T23:59', 3],
    ['2027-01-01T10:00', 7],
    ['2026-12-24T23:59', -1],
  ])('時刻ではなく、日付の差で数える: %s', (value, days) => expect(daysUntil(parseWallClock(value)!, now)).toBe(days))
})

describe('何時から何時', () => {
  const at = (value: string) => parseWallClock(value)!

  it.each([
    ['2027-02-07T13:00', '17:00', '2027年2月7日(日) 13:00〜17:00'],
    ['2027-02-07T22:00', '01:00', '2027年2月7日(日) 22:00〜翌1:00'],
    ['2027-02-07T18:00', '00:00', '2027年2月7日(日) 18:00〜翌0:00'],
    ['2027-02-28T23:00', '02:00', '2027年2月28日(日) 23:00〜翌2:00'],
  ])('%s に始まって %s に終わる', (start, end, expected) => {
    expect(formatPeriod(at(start), endOf(at(start), end))).toBe(expected)
  })

  it('終わりが無ければ、いままでと同じ表記', () => {
    expect(formatPeriod(at('2027-02-07T13:00'), null)).toBe(formatWallClock(at('2027-02-07T13:00'), 'full'))
  })

  it('一覧や表では、短い表記にする', () => {
    const [start, end] = [at('2027-02-07T13:00'), at('2027-02-07T17:00')]
    expect(formatPeriod(start, end, 'time')).toBe('13:00〜17:00')
    expect(formatPeriod(start, end, 'short')).toBe('2月7日(日) 13:00〜17:00')
    expect(formatPeriod(start, end, 'slash')).toBe('2/7(日) 13:00〜17:00')
  })

  it('始まりと同じ時刻は、同じ日のまま。1分でも早ければ次の日', () => {
    const start = at('2027-02-07T13:00')
    expect(endOf(start, '13:00')).toEqual(start)
    expect(endOf(start, '12:59')).toEqual(at('2027-02-08T12:59'))
    expect(endOf(start, '13:01')).toEqual(at('2027-02-07T13:01'))
  })

  it.each(['', '17', '25:00', '13:60', '2027-02-07T17:00', '午後5時'])('時刻でないもの（%s）は読まない', (value) => {
    expect(endOf(at('2027-02-07T13:00'), value)).toBeNull()
  })

  it('入力欄の値と行き来できる', () => {
    expect(toTimeInput(endOf(at('2027-02-07T22:00'), '01:05'))).toBe('01:05')
    expect(toTimeInput(null)).toBe('')
  })
})
