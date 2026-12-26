import { parseWallClock } from '@/lib/wallclock'
import {
  announcedCancellation,
  announcedChange,
  buildAttendanceReminderText,
  buildScheduleLineText,
  changeText,
  headlineText,
  isReminderHour,
  needsReminder,
  type ScheduleHeadline,
} from '../notices.logic'

// 日本時刻 2027-01-10 12:00
const NOW = new Date('2027-01-10T03:00:00.000Z')
const headline = (date: string | null, location: string | null = 'スタジオ梅田', title = '定期練習'): ScheduleHeadline => ({ title, location, date: date ? parseWallClock(date) : null })

describe('announcedChange', () => {
  it.each([
    ['日時', headline('2027-01-16T13:00'), headline('2027-01-16T14:00')],
    ['場所', headline('2027-01-16T13:00'), headline('2027-01-16T13:00', 'スタジオ難波')],
    ['決まっていなかった日時', headline(null), headline('2027-01-16T13:00')],
    ['決まっていなかった場所', headline('2027-01-16T13:00', null), headline('2027-01-16T13:00')],
    ['過ぎた日から、これからの日へ', headline('2027-01-09T13:00'), headline('2027-01-16T13:00')],
    ['今日の予定の時刻', headline('2027-01-10T19:00'), headline('2027-01-10T20:00')],
    ['これからの日から、過ぎた日へ', headline('2027-01-16T13:00'), headline('2026-01-17T13:00')],
  ])('%s が変わったら知らせる', (_, before, after) => {
    expect(announcedChange(before, after, NOW)).toEqual({ before, after })
  })

  it.each([
    ['題名だけが変わった', headline('2027-01-16T13:00'), headline('2027-01-16T13:00', 'スタジオ梅田', '定期練習（1月）')],
    ['場所の空欄が、null と空文字で違うだけ', headline('2027-01-16T13:00', null), headline('2027-01-16T13:00', '')],
    ['終わった予定の場所を直した', headline('2027-01-09T13:00'), headline('2027-01-09T13:00', 'スタジオ難波')],
    ['終わった予定の日時を直した', headline('2027-01-09T13:00'), headline('2027-01-08T13:00')],
    ['日時の無い予定に、過ぎた日を入れた', headline(null), headline('2027-01-09T13:00')],
    ['場所の前後の空白だけが違う', headline('2027-01-16T13:00', 'スタジオ梅田 '), headline('2027-01-16T13:00')],
    ['日時の秒だけが違う', { ...headline('2027-01-16T13:00'), date: new Date('2027-01-16T13:00:30.000Z') }, headline('2027-01-16T13:00')],
  ])('%s ときは知らせない', (_, before, after) => {
    expect(announcedChange(before, after, NOW)).toBeNull()
  })
})

it.each([
  ['日本時間の0時すぎ', '2027-01-09T15:30:00.000Z'],
  ['日本時間の23時台', '2027-01-10T14:30:00.000Z'],
])('今日の予定かどうかは、日本時間の日付で決まる（%s）', (_, now) => {
  const today = headline('2027-01-10T19:00')
  const yesterday = headline('2027-01-09T19:00')
  expect(announcedChange(today, { ...today, location: 'スタジオ難波' }, new Date(now))).not.toBeNull()
  expect(announcedChange(yesterday, { ...yesterday, location: 'スタジオ難波' }, new Date(now))).toBeNull()
})

it('取り消しは、今日から後ろの予定と、日時が未定の予定だけを知らせる', () => {
  expect(announcedCancellation(headline('2027-01-10T09:00'), NOW)).toEqual(headline('2027-01-10T09:00'))
  expect(announcedCancellation(headline(null), NOW)).toEqual(headline(null))
  expect(announcedCancellation(headline('2027-01-09T23:59'), NOW)).toBeNull()
})

describe('文面', () => {
  it('変わった項目は前と後を並べ、変わらない項目はいまの値だけを書く', () => {
    expect(changeText({ before: headline('2027-01-16T13:00'), after: headline('2027-01-17T10:00') })).toBe('定期練習\n日時: 2027年1月16日(土) 13:00 → 2027年1月17日(日) 10:00\n場所: スタジオ梅田')
    expect(changeText({ before: headline('2027-01-16T13:00'), after: headline('2027-01-16T13:00', null) })).toBe('定期練習\n日時: 2027年1月16日(土) 13:00\n場所: スタジオ梅田 → 未定')
  })

  it('題名も変わったときは、新しい題名で知らせる', () => {
    expect(changeText({ before: headline('2027-01-16T13:00'), after: headline('2027-01-17T13:00', 'スタジオ梅田', '新年の練習') }).startsWith('新年の練習\n')).toBe(true)
  })

  it('場所が前も後も無いときは、場所を書かない', () => {
    expect(changeText({ before: headline('2027-01-16T13:00', null), after: headline('2027-01-17T13:00', null) })).not.toContain('場所')
    expect(headlineText(headline('2027-01-16T13:00', null))).toBe('定期練習\n日時: 2027年1月16日(土) 13:00')
  })

  it('LINE で送る文面は、長い内容を途中までにする。出欠の URL は必ず入る', () => {
    const text = buildScheduleLineText({ ...headline('2027-01-16T13:00'), content: 'あ'.repeat(9000) }, 'https://example.com/activity-schedules/s1')
    expect(text.startsWith('【定期練習】\n日時: 2027年1月16日(土) 13:00\n場所: スタジオ梅田\n\nああ')).toBe(true)
    expect(text).toContain('あ…\n')
    expect(text.length).toBeLessThan(400)
    expect(text).toContain('https://example.com/activity-schedules/s1?openExternalBrowser=1')
  })

  it('催促には、未回答の人の名前と、いつものブラウザで開く URL が入る', () => {
    const text = buildAttendanceReminderText(headline('2027-01-16T13:00'), ['さくら', 'けんた'], 'https://example.com/activity-schedules/s1')
    expect(text).toContain('さくらさん、けんたさん')
    expect(text).toContain('日時: 2027年1月16日(土) 13:00')
    expect(text).toContain('https://example.com/activity-schedules/s1?openExternalBrowser=1')
  })
})

describe('自動の催促', () => {
  // 日本時刻 2027-01-10 18:30
  const EVENING = new Date('2027-01-10T09:30:00.000Z')
  const LAST_WEEK = new Date('2027-01-03T03:00:00.000Z')
  const at = (date: string | null, createdAt = LAST_WEEK) => ({ date: date ? parseWallClock(date) : null, createdAt })

  it.each([
    ['3日前', '2027-01-13T00:00', false],
    ['2日前（その日の終わり）', '2027-01-12T23:59', true],
    ['2日前（その日の始まり）', '2027-01-12T00:00', true],
    ['前日', '2027-01-11T00:00', true],
    ['当日のこれから', '2027-01-10T20:00', false],
    ['過ぎた', '2027-01-09T19:00', false],
    ['日時が未定', null, false],
  ])('%s の予定: %s → %s', (_, date, expected) => {
    expect(needsReminder(at(date), EVENING)).toBe(expected)
  })

  it('登録した日には送らない。2日前に登録した予定は、次の日に送る。日付は日本時間で数える', () => {
    expect(needsReminder(at('2027-01-11T19:00', new Date('2027-01-09T03:00:00.000Z')), EVENING)).toBe(true)
    expect(needsReminder(at('2027-01-11T19:00', new Date('2027-01-10T03:00:00.000Z')), EVENING)).toBe(false)
    // 日本時刻 1月10日 0:00 と、その1ミリ秒前
    expect(needsReminder(at('2027-01-12T19:00', new Date('2027-01-09T15:00:00.000Z')), EVENING)).toBe(false)
    expect(needsReminder(at('2027-01-12T19:00', new Date('2027-01-09T14:59:59.999Z')), EVENING)).toBe(true)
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
})
