import { ValidationError } from '@/lib/errors'
import { earlyAnswerNote, guestsAsMembers, guestsStillUnregistered, ownAnswer, parseGuestName } from '../guests.logic'

const member = (id: string, name: string | null) => ({ id, name })
const guest = (name: string) => ({ id: `g-${name}`, name, comment: null, answers: {} })
const answeredBy = (...ids: string[]) => ids.map((id) => ({ user: { id } }))

afterEach(() => jest.restoreAllMocks())

describe('parseGuestName', () => {
  it('前後の空白を取り、1行にする', () => {
    expect(parseGuestName('  佐藤\n健 ')).toBe('佐藤 健')
    expect(parseGuestName('あ'.repeat(30))).toHaveLength(30)
  })

  it.each([['', '名前を入力'], [' 　\n', '名前を入力'], [null, '名前を入力'], [undefined, '名前を入力'], ['\u200b\u3164\u2800', '名前を入力'], ['あ'.repeat(31), '30文字以内']])('%p は断る', (value, message) => {
    expect(() => parseGuestName(value)).toThrow(ValidationError)
    expect(() => parseGuestName(value)).toThrow(message)
  })

  it('重ねる記号を何万個も並べた名前も、長いまま幅をそろえない（ログインなしで届くので、ここで時間を使わせない）', () => {
    const normalize = jest.spyOn(String.prototype, 'normalize')
    expect(() => parseGuestName(`あ${'\u0300\u0323'.repeat(20_000)}`)).toThrow('文字以内で入力してください')
    expect(Math.max(...normalize.mock.contexts.map((text) => String(text).length))).toBeLessThan(40)
  })
})

describe('guestsAsMembers', () => {
  const pairs = (...args: Parameters<typeof guestsAsMembers>) => guestsAsMembers(...args).map(({ member: { id }, guest: { name } }) => [id, name])

  it('同じ名前のメンバーの回答とみなす。空白、全角・半角の違い、見えない文字は無視する', () => {
    const members = [member('u1', '佐藤 健'), member('u2', 'Ｔａｋｕ'), member('u3', '鈴木 美咲')]
    expect(pairs(members, { responses: [], guests: [guest('佐藤　健'), guest('Taku\u200b'), guest('鈴木')] })).toEqual([
      ['u1', '佐藤　健'],
      ['u2', 'Taku\u200b'],
    ])
  })

  it('同じ名前のメンバーが2人いるとき、もう答えているときは、みなさない', () => {
    expect(pairs([member('u1', '佐藤'), member('u2', '佐藤')], { responses: [], guests: [guest('佐藤')] })).toEqual([])
    expect(pairs([member('u1', '佐藤')], { responses: answeredBy('u1'), guests: [guest('佐藤')] })).toEqual([])
  })

  it('名前の無いメンバーは、だれの回答ともみなさない', () => {
    expect(pairs([member('u1', null)], { responses: [], guests: [guest('佐藤')] })).toEqual([])
  })
})

it('guestsStillUnregistered: 日程が決まったあとに、同じ名前で登録して出欠を答えた人だけを除く', () => {
  const members = [member('a', '佐藤 健'), member('b', '鈴木'), member('c', '田中'), member('d', '田中')]
  const names = (...answered: string[]) => guestsStillUnregistered([guest('佐藤健'), guest('鈴木'), guest('田中'), guest('部の外の人')], members, answeredBy(...answered)).map(({ name }) => name)
  expect(names()).toEqual(['佐藤健', '鈴木', '田中', '部の外の人'])
  // 同じ名前のメンバーが2人いるとき（田中）は、どちらのことか決められないので残す
  expect(names('a', 'c', 'd')).toEqual(['鈴木', '田中', '部の外の人'])
})

describe('ownAnswer', () => {
  const members = [member('u1', '佐藤'), member('u2', '鈴木')]
  const response = { user: { id: 'u1', name: '佐藤', avatarUrl: null }, answers: { a: 'yes' as const }, comment: '夜だけ', updatedAt: new Date(0) }

  it('ログインして答えたもの。無ければ、ログインせずに自分の名前で答えたもの', () => {
    const early = { ...guest('鈴木'), answers: { a: 'no' as const }, comment: '遅れます' }
    const poll = { responses: [response], guests: [early] }
    expect(ownAnswer(poll, members, 'u1')).toEqual({ answers: { a: 'yes' }, comment: '夜だけ', guest: null })
    expect(ownAnswer(poll, members, 'u2')).toEqual({ answers: { a: 'no' }, comment: '遅れます', guest: early })
    expect(ownAnswer({ responses: [], guests: [early] }, members, 'u1')).toBeNull()
  })
})

describe('earlyAnswerNote', () => {
  it('本人の出欠になる人の名前を並べる。いなければ出さない', () => {
    const members = [member('u1', '佐藤'), member('u2', '鈴木')]
    expect(earlyAnswerNote(members, { responses: [], guests: [guest('佐藤'), guest('体験の人'), guest('鈴木')] })).toMatch(/: 佐藤、鈴木$/)
    expect(earlyAnswerNote(members, { responses: answeredBy('u1'), guests: [guest('佐藤'), guest('体験の人')] })).toBeNull()
  })
})
