import { parseDeadline } from '@/lib/deadline'
import { ValidationError } from '@/lib/errors'

/** 日本時刻の日時を、本来の時刻にする */
const jst = (wallClock: string) => new Date(`${wallClock}:00+09:00`)
const at = (wallClock: string) => new Date(`${wallClock}:00.000Z`)

describe('締切の日付', () => {
  it('その日の終わりまで有効にする。空なら、締切なし', () => {
    expect(parseDeadline('2027-01-05', '締切')?.toISOString()).toBe('2027-01-05T23:59:00.000Z')
    expect(parseDeadline(' 2027-01-05T10:00 ', '締切')?.toISOString()).toBe('2027-01-05T23:59:00.000Z')
    for (const empty of ['', '  ', null, undefined, 5]) expect(parseDeadline(empty, '締切')).toBeNull()
  })

  it('読めない日付は断る。文には、欄の名前を使う', () => {
    expect(() => parseDeadline('あした', '締切')).toThrow(new ValidationError('締切の日付が正しくありません'))
    expect(() => parseDeadline('2027-02-30', '期限')).toThrow(new ValidationError('期限の日付が正しくありません'))
  })

  describe('過ぎた日', () => {
    // 日本時刻 1月6日 0:00 と、その1分前
    const [today, lastMinute] = [jst('2027-01-06T00:00'), jst('2027-01-05T23:59')]

    it('作るときは、過ぎた日を断る。今日は通す（その日の終わりまで有効なので）', () => {
      expect(() => parseDeadline('2027-01-05', '締切', { now: today, current: null })).toThrow(new ValidationError('締切に、過ぎた日は選べません'))
      expect(() => parseDeadline('2027-01-05', '期限', { now: today, current: null })).toThrow(new ValidationError('期限に、過ぎた日は選べません'))
      expect(parseDeadline('2027-01-05', '締切', { now: lastMinute, current: null })?.toISOString()).toBe('2027-01-05T23:59:00.000Z')
      expect(parseDeadline('2027-01-06', '締切', { now: today, current: null })?.toISOString()).toBe('2027-01-06T23:59:00.000Z')
    })

    it('直すときは、変えていない締切なら、過ぎていても通す。別の過ぎた日に変えるのは断る', () => {
      const current = at('2027-01-05T23:59')
      expect(parseDeadline('2027-01-05', '締切', { now: today, current })).toEqual(current)
      expect(() => parseDeadline('2027-01-04', '締切', { now: today, current })).toThrow('過ぎた日は選べません')
      expect(parseDeadline('2027-01-10', '締切', { now: today, current })?.toISOString()).toBe('2027-01-10T23:59:00.000Z')
      expect(parseDeadline('', '締切', { now: today, current })).toBeNull()
    })

    it('いまの締切と同じ日なら、保存されている時刻が違っていても通す（その日の終わりにそろえて返す）', () => {
      const current = at('2027-01-05T23:00')
      expect(parseDeadline('2027-01-05', '締切', { now: today, current })?.toISOString()).toBe('2027-01-05T23:59:00.000Z')
      expect(() => parseDeadline('2027-01-04', '締切', { now: today, current })).toThrow('過ぎた日は選べません')
    })

    it('年を打ち違えた日付（0227年）も、過ぎた日として断る', () => {
      for (const year of ['0227', '0999', '0202']) expect(() => parseDeadline(`${year}-01-05`, '締切', { now: today, current: null })).toThrow('過ぎた日は選べません')
    })

    it('いつの時点かを渡さなければ、過ぎた日も読む（確かめるのは、保存する側）', () => {
      expect(parseDeadline('2020-01-05', '締切')?.toISOString()).toBe('2020-01-05T23:59:00.000Z')
    })
  })
})
