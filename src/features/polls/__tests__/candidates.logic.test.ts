import {
  areAllChosen,
  areChosen,
  busyDays,
  canRestore,
  candidateProblem,
  daysOfWeekday,
  hasRange,
  isFullFor,
  lostAnswers,
  parseCandidates,
  rangeLabel,
  rangeProblem,
  restore,
  setRange,
  toCandidates,
  toValues,
  toggleDays,
  toggleRanges,
  visibleMonths,
  type Candidate,
  type TimeRange,
} from '../candidates.logic'
import { MAX_OPTIONS } from '../polls.logic'

const picked = (...values: string[]) => toCandidates(values)
/** `13:00/17:00` の形から、時間を作る */
const range = (value: string): TimeRange => ({ start: value.slice(0, 5), end: value.slice(6) })
/** 全部の候補を、同じ時間に直す */
const allAt = (list: Candidate[], time: TimeRange) => list.reduce((next, { key }) => setRange(next, key, time), list)
const DAY = range('13:00/17:00')
const NIGHT = range('18:00/21:00')
/** 2027-01-01 から続く日 */
const daysFrom = (count: number) => Array.from({ length: count }, (_, i) => new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10))

describe('toggleDays', () => {
  it('押した日が、選んでいる時間で、日付の順に入る', () => {
    const list = toggleDays(toggleDays([], ['2027-01-16'], DAY), ['2027-01-11'], NIGHT)
    expect(toValues(list)).toEqual(['2027-01-11T18:00/21:00', '2027-01-16T13:00/17:00'])
  })

  it('もう一度押すと外れる。同じ日の、ほかの時間は残る', () => {
    const list = picked('2027-01-11T13:00/17:00', '2027-01-11T18:00/21:00', '2027-01-16T13:00/17:00')
    expect(toValues(toggleDays(list, ['2027-01-11'], NIGHT))).toEqual(['2027-01-11T13:00/17:00', '2027-01-16T13:00/17:00'])
  })

  it('時間を変えて同じ日を押すと、2つ目の時間として入る', () => {
    expect(toValues(toggleDays(picked('2027-01-11T18:00/21:00'), ['2027-01-11'], DAY))).toEqual(['2027-01-11T13:00/17:00', '2027-01-11T18:00/21:00'])
  })

  it('1日だけ押したとき、始まりが同じで終わりだけが違う候補があれば、足さずに終わりを直す', () => {
    const list = toggleDays(picked('2027-01-11T13:00/16:00', '2027-01-12T13:00'), ['2027-01-12'], DAY)
    expect(toValues(list)).toEqual(['2027-01-11T13:00/16:00', '2027-01-12T13:00/17:00'])
  })

  it('まとめて押したときは、1日だけ直した終わりを変えない', () => {
    const days = ['2027-01-09', '2027-01-16', '2027-01-23']
    const list = picked('2027-01-09T13:00/17:00', '2027-01-16T13:00/21:00')
    expect(areChosen(list, days, DAY)).toBe(false)
    const filled = toggleDays(list, days, DAY)
    expect(toValues(filled)).toEqual(['2027-01-09T13:00/17:00', '2027-01-16T13:00/21:00', '2027-01-23T13:00/17:00'])
    // もう一度押すと、まとめて入れた時間の分だけ外れる
    expect(areChosen(filled, days, DAY)).toBe(true)
    expect(toValues(toggleDays(filled, days, DAY))).toEqual(['2027-01-16T13:00/21:00'])
  })

  it('まとめて入れてから長さを変えて、もう一度まとめて押すと、終わりが変わる', () => {
    const days = ['2027-01-09', '2027-01-16']
    const list = toggleDays(picked('2027-01-10T13:00/16:00'), days, range('13:00/16:00'))
    expect(toValues(toggleDays(list, days, DAY))).toEqual(['2027-01-09T13:00/17:00', '2027-01-10T13:00/16:00', '2027-01-16T13:00/17:00'])
  })

  it('まとめて押すと、足りない日だけを足す', () => {
    const list = toggleDays(picked('2027-01-09T13:00/17:00'), ['2027-01-02', '2027-01-09', '2027-01-16'], DAY)
    expect(toValues(list)).toEqual(['2027-01-02T13:00/17:00', '2027-01-09T13:00/17:00', '2027-01-16T13:00/17:00'])
  })

  it('全部入っているときは、まとめて外す', () => {
    const list = picked('2027-01-02T13:00/17:00', '2027-01-09T13:00/17:00', '2027-01-09T18:00/21:00')
    expect(toValues(toggleDays(list, ['2027-01-02', '2027-01-09'], DAY))).toEqual(['2027-01-09T18:00/21:00'])
  })

  it('押せる日が無いときは、何も変えない', () => {
    const list = picked('2027-01-02T13:00/17:00')
    expect(toggleDays(list, [], DAY)).toEqual(list)
  })

  it('上限を超える分は足さない', () => {
    const days = daysFrom(MAX_OPTIONS + 1)
    const list = toggleDays([], days, NIGHT)
    expect(list).toHaveLength(MAX_OPTIONS)
    expect(list.at(-1)?.day).toBe(days[MAX_OPTIONS - 1])
  })

  it('どの候補にも、別の番号が付く', () => {
    const list = toggleDays(toggleDays(picked('2027-01-02T13:00/17:00', '2027-01-09T13:00/17:00'), ['2027-01-02'], DAY), ['2027-01-03', '2027-01-04'], DAY)
    expect(new Set(list.map((c) => c.key)).size).toBe(3)
  })
})

describe('toggleRanges', () => {
  const BOTH = [DAY, NIGHT]

  it('選んでいる時間が、押した日に全部入る。もう一度押すと、その時間だけが外れる', () => {
    const list = toggleRanges(picked('2027-01-11T10:00/12:00'), ['2027-01-11'], BOTH)
    expect(toValues(list)).toEqual(['2027-01-11T10:00/12:00', '2027-01-11T13:00/17:00', '2027-01-11T18:00/21:00'])
    expect(areAllChosen(list, ['2027-01-11'], BOTH)).toBe(true)
    expect(toValues(toggleRanges(list, ['2027-01-11'], BOTH))).toEqual(['2027-01-11T10:00/12:00'])
  })

  it('一部だけが入っている日を押すと、足りない時間が足される。入っているものは外れない', () => {
    const list = picked('2027-01-11T13:00/17:00')
    expect(areAllChosen(list, ['2027-01-11'], BOTH)).toBe(false)
    expect(toValues(toggleRanges(list, ['2027-01-11'], BOTH))).toEqual(['2027-01-11T13:00/17:00', '2027-01-11T18:00/21:00'])
  })

  it('ほかの時間を足すために押しても、1日だけ直した終わりは変わらない。もう一度押すと、足した分だけが外れる', () => {
    const list = picked('2027-01-16T13:00/16:00')
    const added = toggleRanges(list, ['2027-01-16'], BOTH)
    expect(toValues(added)).toEqual(['2027-01-16T13:00/16:00', '2027-01-16T18:00/21:00'])
    expect(areAllChosen(added, ['2027-01-16'], BOTH)).toBe(true)
    expect(toValues(toggleRanges(added, ['2027-01-16'], BOTH))).toEqual(['2027-01-16T13:00/16:00'])
  })

  it('足す時間が無く、終わりだけが違うときは、選んでいる時間に直す', () => {
    const list = picked('2027-01-16T13:00/16:00', '2027-01-16T18:00')
    expect(areAllChosen(list, ['2027-01-16'], BOTH)).toBe(false)
    expect(toValues(toggleRanges(list, ['2027-01-16'], BOTH))).toEqual(['2027-01-16T13:00/17:00', '2027-01-16T18:00/21:00'])
  })

  it('まとめて押すと、どの日にも全部の時間がそろう。もう一度押すと、まとめて外れる', () => {
    const days = ['2027-01-09', '2027-01-16']
    const list = toggleRanges(picked('2027-01-09T18:00/21:00'), days, BOTH)
    expect(toValues(list)).toEqual(['2027-01-09T13:00/17:00', '2027-01-09T18:00/21:00', '2027-01-16T13:00/17:00', '2027-01-16T18:00/21:00'])
    expect(toValues(toggleRanges(list, days, BOTH))).toEqual([])
  })

  it('時間を選んでいなければ、何も変えない', () => {
    const list = picked('2027-01-11T13:00/17:00')
    expect(areAllChosen(list, ['2027-01-11'], [])).toBe(false)
    expect(toggleRanges(list, ['2027-01-11'], [])).toEqual(list)
  })

  it('上限を超える分は足さない', () => {
    const list = toggleRanges([], daysFrom(MAX_OPTIONS - 1), BOTH)
    expect(list).toHaveLength(MAX_OPTIONS)
  })

  describe('上限の手前', () => {
    const THREE = [range('09:00/13:00'), DAY, NIGHT]
    /** 1日に3つの時間が入った、15日ぶん（45件） */
    const filled = toggleRanges([], daysFrom(15), THREE)
    const timesOf = (list: Candidate[], day: string) => list.filter((c) => c.day === day).map((c) => c.start)

    it('まとめて押すと、早い日から、時間が全部入る日だけを足す。時間が1つだけの日を作らない', () => {
      const more = daysFrom(20).slice(15)
      const list = toggleRanges(filled, more, THREE)
      expect(list).toHaveLength(48)
      expect(timesOf(list, more[0])).toEqual(['09:00', '13:00', '18:00'])
      for (const day of more.slice(1)) expect(timesOf(list, day)).toEqual([])
    })

    it('入らない日があれば、そこで止める。うしろの日が足りない時間は少なくても、とばして足さない', () => {
      // 49件。はじめの日は3つ足りない、次の日は1つだけ足りない
      const base = toggleRanges(toggleRanges(filled, ['2027-03-02'], [range('09:00/13:00'), DAY]), ['2027-03-03'], [DAY, NIGHT])
      expect(base).toHaveLength(49)
      expect(toggleRanges(base, ['2027-03-01', '2027-03-02'], THREE)).toEqual(base)
      // 入る日からなら、足せる
      expect(timesOf(toggleRanges(base, ['2027-03-02', '2027-03-01'], THREE), '2027-03-02')).toEqual(['09:00', '13:00', '18:00'])
    })

    it('ちょうど上限まで入る数なら、全部入る。1件でも超える日は、足さない', () => {
      const two = [DAY, NIGHT]
      const list = toggleRanges(toggleRanges([], daysFrom(23), two), ['2027-02-01', '2027-02-02', '2027-02-03'], two)
      expect(list).toHaveLength(MAX_OPTIONS)
      expect(timesOf(list, '2027-02-02')).toEqual(['13:00', '18:00'])
      expect(timesOf(list, '2027-02-03')).toEqual([])
      // 49件のとき、2つの時間は入らない。1つなら入る
      const almost = toggleRanges(toggleRanges([], daysFrom(24), two), ['2027-02-01'], [DAY])
      expect(almost).toHaveLength(49)
      expect(toggleRanges(almost, ['2027-02-02'], two)).toEqual(almost)
      expect(toggleRanges(almost, ['2027-02-02'], [NIGHT])).toHaveLength(MAX_OPTIONS)
    })

    it('一部の時間が入っている日は、足りない分が入るなら足す', () => {
      const almost = toggleRanges(filled, ['2027-02-01'], [DAY, NIGHT])
      expect(almost).toHaveLength(47)
      // 2月1日に足りないのは 9:00 だけなので、入る（48件）。2月2日には3つとも足りず、入らない
      const list = toggleRanges(almost, ['2027-02-01', '2027-02-02'], THREE)
      expect(list).toHaveLength(48)
      expect(timesOf(list, '2027-02-01')).toEqual(['09:00', '13:00', '18:00'])
      expect(timesOf(list, '2027-02-02')).toEqual([])
    })

    it('足せない日は、押せないと分かる（isFullFor）。押すと外れる日は、上限でも押せる', () => {
      expect(isFullFor(filled, ['2027-02-01'], THREE)).toBe(false)
      const list = toggleRanges(filled, ['2027-02-01'], THREE)
      expect(list).toHaveLength(48)
      // あと2件。3つの時間は入らない。2つなら入る
      expect(isFullFor(list, ['2027-02-02'], THREE)).toBe(true)
      expect(isFullFor(list, ['2027-02-02'], [DAY, NIGHT])).toBe(false)
      // まとめて押すときは、足りない日のうち、いちばん早い日で見る
      expect(isFullFor(list, ['2027-02-01', '2027-02-02'], THREE)).toBe(true)
      expect(isFullFor(list, ['2027-02-01'], THREE)).toBe(false)
      const full = toggleRanges(list, ['2027-02-02'], [DAY, NIGHT])
      expect(full).toHaveLength(MAX_OPTIONS)
      expect(isFullFor(full, ['2027-02-03'], [DAY])).toBe(true)
      expect(isFullFor(full, ['2027-02-02'], [DAY, NIGHT])).toBe(false)
      // 足すものが無く、終わりだけが変わる日は、上限まで入っているときだけ押せない（いままでと同じ）
      expect(isFullFor(full, ['2027-02-02'], [range('13:00/16:00')])).toBe(true)
      expect(isFullFor(list, ['2027-02-01'], [range('13:00/16:00')])).toBe(false)
    })
  })

  it('間違えて外した候補も、押し直すと、保存されていたものとして入る', () => {
    const saved = ['2027-01-11T13:00/17:00', '2027-01-11T18:00/21:00']
    const none = toggleRanges(picked(...saved), ['2027-01-11'], BOTH, saved)
    expect(none).toEqual([])
    expect(toggleRanges(none, ['2027-01-11'], BOTH, saved).map((c) => c.origin)).toEqual(saved)
  })
})

describe('時間', () => {
  it('その候補だけを変える。並びは変えない', () => {
    const list = picked('2027-01-11T10:00/13:00', '2027-01-11T18:00/21:00')
    expect(toValues(setRange(list, list[0].key, range('20:00/22:00')))).toEqual(['2027-01-11T20:00/22:00', '2027-01-11T18:00/21:00'])
  })

  it('入っているかは、終わりまで同じかで見る', () => {
    const list = picked('2027-01-11T13:00/17:00')
    expect(hasRange(list, '2027-01-11', DAY)).toBe(true)
    expect(hasRange(list, '2027-01-11', range('13:00/16:00'))).toBe(false)
    expect(hasRange(list, '2027-01-12', DAY)).toBe(false)
  })

  it.each([
    ['13:00/17:00', '13:00〜17:00'],
    ['22:00/01:00', '22:00〜翌1:00'],
    ['19:00/', '19:00'],
    ['/17:00', ''],
  ])('%s は「%s」と出す', (value, expected) => {
    expect(rangeLabel({ start: value.split('/')[0], end: value.split('/')[1] })).toBe(expected)
  })

  it('候補に入れられない時間は、理由が分かる', () => {
    expect(rangeProblem(DAY)).toBeNull()
    expect(rangeProblem({ start: '19:00', end: '' })).toBeNull()
    expect(rangeProblem({ start: '', end: '17:00' })).toBe('始まりの時刻を入れてください')
    expect(rangeProblem({ start: '13:00', end: '13:00' })).toBe('終わりが、始まりと同じ時刻になっています')
    expect(rangeProblem({ start: '18:00', end: '17:00' })).toBe('終わりが、始まりより前の時刻になっています')
  })

  it('同じ日の同じ時刻から始まる候補が2つあると、両方に出す', () => {
    const list = picked('2027-01-11T13:00/17:00', '2027-01-11T18:00/21:00', '2027-01-12T13:00/17:00')
    expect(list.map((c) => candidateProblem(list, c))).toEqual([null, null, null])
    const changed = setRange(list, list[1].key, range('13:00/16:00'))
    expect(changed.map((c) => candidateProblem(changed, c))).toEqual(['同じ時刻から始まる候補が、もう1つあります', '同じ時刻から始まる候補が、もう1つあります', null])
  })
})

describe('visibleMonths', () => {
  const summary = (month: string, today: string) => visibleMonths(month, today).map((m) => [m.month, m.weeks.length])

  it('過ぎた週は出さない', () => {
    // 2027年1月は 1日(金)〜31日(日) の6週。13日(水) の週から後ろだけ
    expect(summary('2027-01', '2027-01-13')).toEqual([['2027-01', 4]])
    const [first] = visibleMonths('2027-01', '2027-01-13')[0].weeks
    expect(first.map((cell) => cell?.day)).toEqual([10, 11, 12, 13, 14, 15, 16])
  })

  it('残りが3週以下なら、来月も続けて出す（年もまたぐ）', () => {
    expect(summary('2026-12', '2026-12-27')).toEqual([
      ['2026-12', 1],
      ['2027-01', 6],
    ])
    expect(summary('2026-12', '2026-12-13')).toEqual([
      ['2026-12', 3],
      ['2027-01', 6],
    ])
    expect(summary('2026-12', '2026-12-12')).toEqual([['2026-12', 4]])
  })

  it('先の月は、その月だけを全部出す', () => {
    expect(summary('2027-02', '2026-12-27')).toEqual([['2027-02', 5]])
  })
})

describe('daysOfWeekday', () => {
  const days = (month: string, today: string, weekday: number) => daysOfWeekday(visibleMonths(month, today), weekday, today)

  it('今週の、もう過ぎた曜日は入れない。今日は入れる', () => {
    // 2027-01-06 は水曜
    expect(days('2027-01', '2027-01-06', 1)).toEqual(['2027-01-11', '2027-01-18', '2027-01-25'])
    expect(days('2027-01', '2027-01-06', 3)[0]).toBe('2027-01-06')
  })

  it('来月も出ているときは、来月のぶんも入る', () => {
    expect(days('2026-12', '2026-12-27', 6)).toEqual(['2027-01-02', '2027-01-09', '2027-01-16', '2027-01-23', '2027-01-30'])
  })

  it('どの日に開いても、土日をまとめて押せば6件以上入る', () => {
    // 2026年の2月は、ちょうど4週
    for (let i = 0; i < 1100; i++) {
      const today = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10)
      const month = today.slice(0, 7)
      expect([today, days(month, today, 0).length + days(month, today, 6).length >= 6]).toEqual([today, true])
    }
  })
})

describe('lostAnswers', () => {
  const answered = [
    { value: '2027-01-11T19:00/21:00', count: 5 },
    { value: '2027-01-16T13:00/17:00', count: 0 },
    { value: '2027-01-18T19:00', count: 1 },
  ]

  it('外した候補と、始まりを変えた候補への回答が消える。回答の無い候補は出さない', () => {
    const list = setRange(picked('2027-01-11T19:00/21:00'), 1, range('18:30/21:00'))
    expect(lostAnswers(answered, list)).toEqual([
      { value: '2027-01-11T19:00/21:00', count: 5 },
      { value: '2027-01-18T19:00', count: 1 },
    ])
  })

  it('残っていれば出さない。終わりだけを変えたときも、回答は残る', () => {
    expect(lostAnswers(answered, picked('2027-01-11T19:00/22:00', '2027-01-18T19:00/21:00'))).toEqual([])
  })
})

describe('restore', () => {
  const saved = ['2027-01-09T10:00/13:00', '2027-01-11T19:00/21:00', '2027-01-16T13:00']
  const EVENING = range('19:00/21:00')

  it('外した候補を、元の場所に、元の終わりで戻す', () => {
    const list = toggleDays(picked(...saved), ['2027-01-11'], EVENING)
    expect(toValues(list)).toEqual([saved[0], saved[2]])
    expect(toValues(restore(list, saved[1]))).toEqual(saved)
  })

  it('間違えて外した日を押し直すと、元の候補として入る（あとから時間を変えても、元に戻せる）', () => {
    const again = toggleDays(toggleDays(picked(...saved), ['2027-01-11'], EVENING), ['2027-01-11'], EVENING, saved)
    expect(toValues(again)).toEqual(saved)
    const moved = allAt(again, range('20:00/22:00'))
    expect(toValues(restore(moved, saved[1]))[1]).toBe(saved[1])
    expect(restore(moved, saved[1])).toHaveLength(3)
  })

  it('時間を変えた候補は、元の時間に戻す（変えたあとの候補を残さない）', () => {
    const list = allAt(picked(...saved), range('20:00/22:00'))
    expect(toValues(list)).toEqual(['2027-01-09T20:00/22:00', '2027-01-11T20:00/22:00', '2027-01-16T20:00/22:00'])
    expect(toValues(restore(list, saved[2]))).toEqual(['2027-01-09T20:00/22:00', '2027-01-11T20:00/22:00', '2027-01-16T13:00'])
  })

  it('時間を変えた候補が並んでいる日に、元の時間で足しても、戻すときに2つとも同じ時刻にならない', () => {
    const moved = setRange(picked(...saved), 2, range('20:00/22:00'))
    const both = toggleDays(moved, ['2027-01-11'], EVENING, saved)
    expect(toValues(both)).toEqual([saved[0], saved[1], '2027-01-11T20:00/22:00', saved[2]])
    expect(both.filter((c) => c.origin === saved[1])).toHaveLength(1)
  })

  it('上限まであるときも、時間を変えた候補は戻せる', () => {
    const values = daysFrom(MAX_OPTIONS).map((day) => `${day}T19:00/21:00`)
    const list = setRange(picked(...values), 5, range('20:00/22:00'))
    expect(canRestore(list, values[4])).toBe(true)
    expect(toValues(restore(list, values[4]))).toEqual(values)
  })

  it('外した候補は、ほかの日を足して上限になっていると戻せない', () => {
    const values = daysFrom(MAX_OPTIONS).map((day) => `${day}T19:00/21:00`)
    const removed = toggleDays(picked(...values), ['2027-01-05'], EVENING)
    expect(canRestore(removed, values[4])).toBe(true)
    expect(canRestore(toggleDays(removed, ['2027-04-05'], EVENING), values[4])).toBe(false)
  })
})

it('予定のある日ごとに、時間と題名を並べる。日時の無い予定は出さない', () => {
  const at = (iso: string) => new Date(`${iso}:00.000Z`)
  expect(
    busyDays([
      { title: '定期練習', date: at('2027-01-11T13:00'), endsAt: at('2027-01-11T17:00') },
      { title: '発表会', date: at('2027-01-11T18:30'), endsAt: null },
      { title: '未定', date: null, endsAt: null },
    ])
  ).toEqual({ '2027-01-11': ['13:00〜17:00 定期練習', '18:30 発表会'] })
})

it('保存されている値と行き来できる', () => {
  expect(toValues(picked('2027-01-16T13:00/17:00', '2027-01-11T22:00/01:00', '2027-01-11T19:00'))).toEqual(['2027-01-11T19:00', '2027-01-11T22:00/01:00', '2027-01-16T13:00/17:00'])
})

describe('parseCandidates（端末に残した候補を読む）', () => {
  const row = { key: 9, day: '2027-01-11', start: '13:00', end: '17:00' }

  it('残したものを、そのまま読む。直している途中の、時刻が空の行も通す。番号は付け直す', () => {
    const kept = [row, { ...row, day: '2027-01-12', start: '', end: '', origin: '2027-01-12T13:00' }]
    expect(parseCandidates(JSON.parse(JSON.stringify(kept)))).toEqual([{ ...row, key: 1 }, { ...kept[1], key: 2 }])
    expect(parseCandidates([])).toEqual([])
  })

  it.each([
    ['並びでない', { 0: row }],
    ['無い', undefined],
    ['空の行', [null]],
    ['日が無い', [{ start: '13:00', end: '' }]],
    ['日の形が違う', [{ ...row, day: '1月11日' }]],
    ['無い日', [{ ...row, day: '2027-02-30' }]],
    ['時刻の形が違う', [{ ...row, start: '25:00' }]],
    ['終わりが文字でない', [{ ...row, end: 17 }]],
  ])('形が違えば使わない: %s', (_label, raw) => {
    expect(parseCandidates(raw)).toBeNull()
  })

  it('上限の数までを読む', () => {
    expect(parseCandidates(Array.from({ length: MAX_OPTIONS + 1 }, () => row))).toHaveLength(MAX_OPTIONS)
  })
})
