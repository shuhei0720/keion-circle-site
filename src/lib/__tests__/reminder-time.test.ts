import { DEADLINE_REMINDER, isReminderDay, isReminderHour, remindsBeforeDeadline } from '@/lib/reminder-time'
import { parseWallClock } from '@/lib/wallclock'

// 日本時刻 2027-01-10 18:30
const EVENING = new Date('2027-01-10T09:30:00.000Z')
const LAST_WEEK = new Date('2027-01-03T03:00:00.000Z')
const at = (date: string | null, createdAt = LAST_WEEK) => ({ date: date ? parseWallClock(date) : null, createdAt })
/** 2日前に送り、前日まで送り直す */
const TWO_DAYS = { first: 2, last: 1 }

describe('催促を送る日', () => {
  it.each([
    ['3日前', '2027-01-13T00:00', false],
    ['2日前（その日の終わり）', '2027-01-12T23:59', true],
    ['2日前（その日の始まり）', '2027-01-12T00:00', true],
    ['前日', '2027-01-11T00:00', true],
    ['当日のこれから', '2027-01-10T20:00', false],
    ['過ぎた', '2027-01-09T19:00', false],
    ['日時が未定', null, false],
  ])('予定の%s: %s → %s', (_, date, expected) => {
    expect(isReminderDay(at(date), TWO_DAYS, EVENING)).toBe(expected)
  })

  it.each([
    ['2日前', '2027-01-12T23:59', false, true],
    ['前日', '2027-01-11T23:59', true, false],
    ['当日', '2027-01-10T23:59', true, false],
    ['過ぎた', '2027-01-09T23:59', false, false],
    ['締切なし', null, false, false],
  ])('締切の%s: 送るか %s → %s。画面に「前日に届く」と書くか → %s', (_, date, sends, announces) => {
    expect(isReminderDay(at(date), DEADLINE_REMINDER, EVENING)).toBe(sends)
    expect(remindsBeforeDeadline(at(date).date, EVENING)).toBe(announces)
  })

  it('登録した日には送らない。2日前に登録した予定は、次の日に送る。日付は日本時間で数える', () => {
    expect(isReminderDay(at('2027-01-11T19:00', new Date('2027-01-09T03:00:00.000Z')), TWO_DAYS, EVENING)).toBe(true)
    expect(isReminderDay(at('2027-01-11T19:00', new Date('2027-01-10T03:00:00.000Z')), TWO_DAYS, EVENING)).toBe(false)
    // 日本時刻 1月10日 0:00 と、その1ミリ秒前
    expect(isReminderDay(at('2027-01-12T19:00', new Date('2027-01-09T15:00:00.000Z')), TWO_DAYS, EVENING)).toBe(false)
    expect(isReminderDay(at('2027-01-12T19:00', new Date('2027-01-09T14:59:59.999Z')), TWO_DAYS, EVENING)).toBe(true)
  })
})

it.each([
  ['17:59', '2027-01-10T08:59:59.999Z', false],
  ['18:00', '2027-01-10T09:00:00.000Z', true],
  ['20:59', '2027-01-10T11:59:59.999Z', true],
  ['21:00', '2027-01-10T12:00:00.000Z', false],
  ['次の日の3時', '2027-01-10T18:00:00.000Z', false],
])('日本時間の %s に送ってよいか', (_, now, expected) => {
  expect(isReminderHour(new Date(now))).toBe(expected)
})
