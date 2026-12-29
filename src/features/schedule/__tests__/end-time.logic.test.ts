import { ValidationError } from '@/lib/errors'
import { parseWallClock } from '@/lib/wallclock'
import { endTimeProblem, parseEndsAt } from '../end-time.logic'

const at = (value: string) => parseWallClock(value)!

describe('parseEndsAt', () => {
  it('終わりの日時にする。始まりより早い時刻は、次の日', () => {
    expect(parseEndsAt(at('2027-02-07T13:00'), ' 17:00 ')).toEqual(at('2027-02-07T17:00'))
    expect(parseEndsAt(at('2027-02-07T22:00'), '01:00')).toEqual(at('2027-02-08T01:00'))
  })

  it.each([undefined, null, '', '  '])('無ければ（%s）、終わりなし', (value) => {
    expect(parseEndsAt(at('2027-02-07T13:00'), value)).toBeNull()
  })

  it.each([
    ['25:00', '終わりの時刻が正しくありません'],
    ['夕方', '終わりの時刻が正しくありません'],
    ['17:00〜19:00', '終わりの時刻が正しくありません'],
    [17, '終わりの時刻が正しくありません'],
    ['13:00', '終わりが、始まりと同じ時刻になっています'],
    // 始まりだけを 18:00 に直して、終わりの 17:00 を直し忘れたとき
    ['12:00', '終わりが、始まりより前の時刻になっています'],
  ])('%s は断る', (value, message) => {
    expect(() => parseEndsAt(at('2027-02-07T13:00'), value)).toThrow(ValidationError)
    expect(() => parseEndsAt(at('2027-02-07T13:00'), value)).toThrow(message)
  })
})

it('次の日に終わるのは、12時間まで。その日のうちなら、長さは問わない', () => {
  expect(endTimeProblem(at('2027-02-07T18:00'), '06:00')).toBeNull()
  expect(endTimeProblem(at('2027-02-07T18:00'), '06:01')).toBe('終わりが、始まりより前の時刻になっています')
  expect(endTimeProblem(at('2027-02-07T00:00'), '23:59')).toBeNull()
})
