import { addTime, adoptTimes, alignTimes, busyDays, canRestore, countUnaligned, daysOfWeekday, lostAnswers, restore, setTime, toCandidates, toValues, toggleDays, visibleMonths, type Candidate } from '../candidates.logic'
import { MAX_OPTIONS } from '../polls.logic'

const show = (list: Candidate[]) => list.map((c) => `${c.day} ${c.time}`)
const picked = (...values: string[]) => toCandidates(values)
/** 2027-01-01 から続く日 */
const daysFrom = (count: number) => Array.from({ length: count }, (_, i) => new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10))

describe('toggleDays', () => {
  it('押した日が、その時刻で、日付の順に入る', () => {
    const list = toggleDays(toggleDays([], ['2027-01-16'], '13:00'), ['2027-01-11'], '19:00')
    expect(show(list)).toEqual(['2027-01-11 19:00', '2027-01-16 13:00'])
  })

  it('もう一度押すと、その日の候補が全部外れる', () => {
    const list = picked('2027-01-11T10:00', '2027-01-11T19:00', '2027-01-16T13:00')
    expect(show(toggleDays(list, ['2027-01-11'], '19:00'))).toEqual(['2027-01-16 13:00'])
  })

  it('まとめて押すと、足りない日だけを足す。もう入っている日の時刻は変えない', () => {
    const list = toggleDays(picked('2027-01-09T10:00'), ['2027-01-02', '2027-01-09', '2027-01-16'], '13:00')
    expect(show(list)).toEqual(['2027-01-02 13:00', '2027-01-09 10:00', '2027-01-16 13:00'])
  })

  it('全部入っているときは、まとめて外す', () => {
    const list = picked('2027-01-02T13:00', '2027-01-09T10:00', '2027-01-11T19:00')
    expect(show(toggleDays(list, ['2027-01-02', '2027-01-09'], '13:00'))).toEqual(['2027-01-11 19:00'])
  })

  it('押せる日が無いときは、何も変えない', () => {
    const list = picked('2027-01-02T13:00')
    expect(toggleDays(list, [], '13:00')).toEqual(list)
  })

  it('上限を超える分は足さない', () => {
    const days = daysFrom(MAX_OPTIONS + 1)
    const list = toggleDays([], days, '19:00')
    expect(list).toHaveLength(MAX_OPTIONS)
    expect(list.at(-1)?.day).toBe(days[MAX_OPTIONS - 1])
  })

  it('どの候補にも、別の番号が付く', () => {
    const list = toggleDays(toggleDays(picked('2027-01-02T13:00', '2027-01-09T13:00'), ['2027-01-02'], '13:00'), ['2027-01-03', '2027-01-04'], '13:00')
    expect(new Set(list.map((c) => c.key)).size).toBe(3)
  })
})

describe('時刻', () => {
  it('同じ日に、1時間あとの時刻を、すぐ下に足す', () => {
    const list = picked('2027-01-11T10:30', '2027-01-16T13:00')
    expect(show(addTime(list, list[0].key))).toEqual(['2027-01-11 10:30', '2027-01-11 11:30', '2027-01-16 13:00'])
  })

  it.each([
    ['2027-01-11T23:00', ''],
    ['2027-01-11T22:59', '23:59'],
  ])('%s に足すと「%s」（次の日にはまたがない）', (value, expected) => {
    const list = picked(value)
    expect(addTime(list, list[0].key)[1].time).toBe(expected)
  })

  it('続けて足しても、同じ日に同じ時刻が並ばない', () => {
    const first = picked('2027-01-11T19:00')
    expect(show(addTime(addTime(first, 1), 1))).toEqual(['2027-01-11 19:00', '2027-01-11 21:00', '2027-01-11 20:00'])
  })

  it('時刻が空の候補に足すと、空のまま', () => {
    const list = setTime(picked('2027-01-11T19:00'), 1, '')
    expect(list[0].time).toBe('')
    expect(addTime(list, 1)[1].time).toBe('')
  })

  it('上限まであるときは足さない', () => {
    const list = toggleDays([], daysFrom(MAX_OPTIONS), '19:00')
    expect(addTime(list, list[0].key)).toHaveLength(MAX_OPTIONS)
  })

  it('時刻を変えるのは、その候補だけ。並びは変えない', () => {
    const list = picked('2027-01-11T10:00', '2027-01-11T19:00')
    expect(show(setTime(list, list[0].key, '20:00'))).toEqual(['2027-01-11 20:00', '2027-01-11 19:00'])
  })

  it('全部をそろえる。1日に2つある日は、1つになってしまうので変えない', () => {
    const list = picked('2027-01-09T19:00', '2027-01-11T10:00', '2027-01-11T19:00', '2027-01-16T13:00')
    expect(countUnaligned(list, '13:00')).toBe(1)
    expect(show(alignTimes(list, '13:00'))).toEqual(['2027-01-09 13:00', '2027-01-11 10:00', '2027-01-11 19:00', '2027-01-16 13:00'])
    expect(countUnaligned(alignTimes(list, '13:00'), '13:00')).toBe(0)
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
    { value: '2027-01-11T19:00', count: 5 },
    { value: '2027-01-16T13:00', count: 0 },
    { value: '2027-01-18T19:00', count: 1 },
  ]

  it('外した候補と、時刻を変えた候補への回答が消える。回答の無い候補は出さない', () => {
    const list = setTime(picked('2027-01-11T19:00'), 1, '18:30')
    expect(lostAnswers(answered, list)).toEqual([
      { value: '2027-01-11T19:00', count: 5 },
      { value: '2027-01-18T19:00', count: 1 },
    ])
  })

  it('残っていれば出さない', () => {
    expect(lostAnswers(answered, picked('2027-01-11T19:00', '2027-01-18T19:00'))).toEqual([])
  })
})

describe('restore', () => {
  const saved = ['2027-01-09T10:00', '2027-01-11T19:00', '2027-01-16T13:00']

  it('外した候補を、元の場所に戻す', () => {
    const list = toggleDays(picked(...saved), ['2027-01-11'], '19:00')
    expect(toValues(restore(list, '2027-01-11T19:00'))).toEqual(saved)
  })

  it('間違えて外した日を押し直すと、元の時刻で入る。1日に2つあれば、2つとも戻る', () => {
    const twice = [...saved, '2027-01-16T18:00']
    const list = toggleDays(picked(...twice), ['2027-01-16'], '19:00')
    expect(toValues(toggleDays(list, ['2027-01-16'], '19:00', twice))).toEqual(twice)
    // 保存されていない日は、上の時刻で入る
    expect(toValues(toggleDays(list, ['2027-01-20'], '19:00', twice)).at(-1)).toBe('2027-01-20T19:00')
  })

  it('時刻を変えた候補は、元の時刻に戻す（変えたあとの候補を残さない）', () => {
    const list = alignTimes(picked(...saved), '20:00')
    expect(toValues(list)).toEqual(['2027-01-09T20:00', '2027-01-11T20:00', '2027-01-16T20:00'])
    expect(toValues(restore(list, '2027-01-11T19:00'))).toEqual(['2027-01-09T20:00', '2027-01-11T19:00', '2027-01-16T20:00'])
  })

  it('上限まであるときも、時刻を変えた候補は戻せる', () => {
    const values = daysFrom(MAX_OPTIONS).map((day) => `${day}T19:00`)
    const list = setTime(picked(...values), 5, '20:00')
    expect(canRestore(list, values[4])).toBe(true)
    expect(toValues(restore(list, values[4]))).toEqual(values)
  })

  it('外した候補は、ほかの日を足して上限になっていると戻せない', () => {
    const values = daysFrom(MAX_OPTIONS).map((day) => `${day}T19:00`)
    const removed = toggleDays(picked(...values), ['2027-01-05'], '19:00')
    expect(canRestore(removed, values[4])).toBe(true)
    expect(canRestore(toggleDays(removed, ['2027-04-05'], '19:00'), values[4])).toBe(false)
  })

  it('同じ日に足した時刻は、戻すときに巻き込まない', () => {
    const first = picked('2027-01-11T19:00')
    const list = setTime(addTime(first, 1), 1, '18:00')
    expect(toValues(restore(list, '2027-01-11T19:00'))).toEqual(['2027-01-11T19:00', '2027-01-11T20:00'])
  })
})

it('予定のある日ごとに、時刻と題名を並べる。日時の無い予定は出さない', () => {
  const at = (iso: string) => new Date(`${iso}:00.000Z`)
  expect(busyDays([{ title: '定期練習', date: at('2027-01-11T13:00') }, { title: '発表会', date: at('2027-01-11T18:30') }, { title: '未定', date: null }])).toEqual({
    '2027-01-11': ['13:00 定期練習', '18:30 発表会'],
  })
})

it('入力欄の値と行き来できる', () => {
  expect(toValues(picked('2027-01-16T13:00', '2027-01-11T19:00'))).toEqual(['2027-01-11T19:00', '2027-01-16T13:00'])
})

it('画面の準備が終わる前に直された時刻を取り込む。元に戻せる', () => {
  const list = adoptTimes(picked('2027-01-11T19:00', '2027-01-16T13:00'), ['20:00', '13:00'])
  expect(toValues(list)).toEqual(['2027-01-11T20:00', '2027-01-16T13:00'])
  expect(toValues(restore(list, '2027-01-11T19:00'))).toEqual(['2027-01-11T19:00', '2027-01-16T13:00'])
})
