import { parseWallClock } from '@/lib/wallclock'
import { addGuestNames, buildFeeReminderText, canSettle, commonAmount, feeBalances, feeEntryChanges, feeRecipients, feeTotals, guestLine, isOverdue, isPlainGuest, parseFeeSheetInput, parseYen, readGuestLines, settlerName, splitAmount } from '../fees.logic'
import type { FeePerson } from '../fees.types'

const DONE = new Date('2027-01-10T03:00:00.000Z')
const member = (id: string, name = id): FeePerson => ({ userId: id, name })
const row = (person: FeePerson, amount: number, settledAt: Date | null = null) => ({ id: `row-${person.userId ?? person.name}`, ...person, amount, settledAt })
const guest = (name: string): FeePerson => ({ userId: null, name })

type Raw = Omit<Parameters<typeof parseFeeSheetInput>[0], 'guests'> & { guests: string }
const raw = ({ guests = '', ...over }: Partial<Raw> = {}) => ({
  title: '1月のスタジオ代',
  direction: 'collect',
  note: '',
  deadline: '',
  amountMode: 'each',
  amount: '3000',
  members: [{ person: member('a'), amount: '' }],
  guests: readGuestLines(guests),
  ...over,
})
const amounts = (over: Parameters<typeof raw>[0]) => parseFeeSheetInput(raw(over)).entries.map(({ name, amount }) => [name, amount])

describe('parseYen', () => {
  it.each([
    ['3000', 3000],
    ['3,000円', 3000],
    ['３０００', 3000],
    ['１，０００', 1000],
    ['¥1,250', 1250],
    ['￥500', 500],
    ['\\3,000', 3000],
    ['1,000,000', 1_000_000],
    ['0', 0],
    ['', null],
    [null, null],
    ['1000001', undefined],
    ['-500', undefined],
    ['12.5', undefined],
    ['30,00', undefined],
    ['三千', undefined],
    ['1e3', undefined],
    ['¥ 300 円', 300],
    ['  ￥　１，２００　円  ', 1200],
    ['¥円', null],
    ['300円円', undefined],
    ['300 円 1', undefined],
  ])('%p → %p', (value, expected) => {
    expect(parseYen(value)).toBe(expected)
  })

  it('空白が何万個も続く金額も、すぐに断る（「円」の前の空白を正規表現で探すと、10万個で5秒かかる）', () => {
    const started = performance.now()
    expect(parseYen(`あ${' '.repeat(100_000)}1`)).toBeUndefined()
    expect(parseYen(`1${' '.repeat(100_000)}円1`)).toBeUndefined()
    expect(performance.now() - started).toBeLessThan(1000)
  })
})

describe('splitAmount', () => {
  it.each([
    ['collect', 6000, 0, 5, 1200],
    ['collect', 5000, 0, 3, 1670],
    ['collect', 5000, 2000, 3, 1000],
    ['collect', 10, 0, 3, 10],
    ['pay', 10000, 0, 3, 3330],
    ['pay', 6000, 0, 5, 1200],
  ] as const)('%p: 合計 %p円・決まっている分 %p円・%p人 → %p円', (direction, total, fixed, count, expected) => {
    expect(splitAmount(total, fixed, count, direction)).toBe(expected)
  })
})

describe('parseFeeSheetInput', () => {
  it('1人あたりの金額を全員に入れ、別の金額にした人だけ変える。登録していない人は1行に1人で足す', () => {
    expect(
      parseFeeSheetInput(
        raw({
          title: ' 1月の\nスタジオ代 ',
          note: ' 当日に現金で ',
          deadline: '2027-01-31',
          members: [
            { person: member('a', '太郎'), amount: '' },
            { person: member('b', '花子'), amount: '1,500' },
          ],
          guests: 'ゲスト\n\n 応援の人　2000円 \nバンド 39\n鈴木 ￥1,500\n山田、',
        })
      )
    ).toEqual({
      title: '1月の スタジオ代',
      direction: 'collect',
      note: '当日に現金で',
      deadline: parseWallClock('2027-01-31T23:59'),
      entries: [
        { userId: 'a', name: '太郎', amount: 3000 },
        { userId: 'b', name: '花子', amount: 1500 },
        { userId: null, name: 'ゲスト', amount: 3000 },
        { userId: null, name: '応援の人', amount: 2000 },
        { userId: null, name: 'バンド', amount: 39 },
        { userId: null, name: '鈴木', amount: 1500 },
        { userId: null, name: '山田', amount: 3000 },
      ],
    })
  })

  it('合計を人数で割る。別の金額にした人の分を引いて、残りをほかの人で割る', () => {
    const members = ['a', 'b', 'c'].map((id) => ({ person: member(id), amount: id === 'c' ? '1000' : '' }))
    expect(amounts({ amountMode: 'split', amount: '6000', members })).toEqual([['a', 2500], ['b', 2500], ['c', 1000]])
    expect(() => amounts({ amountMode: 'split', amount: '1000', members })).toThrow('合計の1,000円に届いています')
    expect(() => amounts({ direction: 'pay', amountMode: 'split', amount: '15', members: members.slice(0, 2) })).toThrow('1人の分が0円になります')
  })

  it('もう済んだ人は、結果に入れない。合計を割るときは、その人の分を引く。人数と名前の重なりには数える', () => {
    const settled = [{ ...member('z', '太郎'), amount: 1000 }, { ...guest('山田'), amount: 500 }]
    const parse = (over: Partial<Raw>) => parseFeeSheetInput(raw(over), settled).entries.map(({ name, amount }) => [name, amount])
    expect(parse({ amountMode: 'split', amount: '5500', members: [{ person: member('a'), amount: '' }, { person: member('b'), amount: '' }] })).toEqual([['a', 2000], ['b', 2000]])
    expect(parse({ members: [] })).toEqual([])
    expect(() => parse({ guests: '山田' })).toThrow('「山田」が2人います')
    expect(() => parse({ members: [], guests: Array.from({ length: 99 }, (_, i) => `人${i}番`).join('\n') })).toThrow('100人までです')
  })

  it('全員に別の金額を書いたときは、金額の欄が空でもよい', () => {
    expect(amounts({ amount: '', members: [{ person: member('a'), amount: '500' }] })).toEqual([['a', 500]])
  })

  it.each([
    [{ title: ' ' }, '題名を入力してください'],
    [{ direction: 'x' }, '「集める」か「渡す」を選んでください'],
    [{ amount: '' }, '金額を入力してください'],
    [{ amount: '0' }, '金額は、1円から1,000,000円までの数字で'],
    [{ amount: '三千円' }, '金額は、1円から'],
    [{ amountMode: 'split', amount: '' }, '合計を入力してください'],
    [{ deadline: '2027-02-30' }, '期限の日付が正しくありません'],
    [{ members: [] }, '人を1人以上選んでください'],
    [{ members: [{ person: member('a', '太郎'), amount: '0' }] }, '太郎 さんの金額は、1円から'],
    [{ guests: 'ゲスト\nゲスト 500' }, '「ゲスト」が2人います'],
    [{ guests: '、' }, '登録していない人の名前を入力してください'],
    [{ guests: Array.from({ length: 100 }, (_, i) => `人${i}番`).join('\n') }, '100人までです'],
  ])('%p は断る: %s', (over, message) => {
    expect(() => parseFeeSheetInput(raw(over))).toThrow(message)
  })
})

describe('feeEntryChanges', () => {
  const current = [row(member('a', '太郎'), 3000), row(member('b', '花子'), 3000), row(guest('ゲスト'), 3000)]
  const next = (...entries: [FeePerson, number][]) => entries.map(([person, amount]) => ({ ...person, amount }))

  it('足した人・金額か名前が変わった人・外した人だけを変える', () => {
    expect(feeEntryChanges(current, next([member('a', '太郎（ギター）'), 3000], [member('b', '花子'), 2000], [guest('別の人'), 3000]))).toEqual({
      add: [{ userId: null, name: '別の人', amount: 3000 }],
      update: [
        { id: 'row-a', name: '太郎（ギター）', amount: 3000 },
        { id: 'row-b', name: '花子', amount: 2000 },
      ],
      removeIds: ['row-ゲスト'],
    })
    expect(feeEntryChanges(current, next([member('a', '太郎'), 3000], [member('b', '花子'), 3000], [guest('ゲスト'), 3000]))).toEqual({ add: [], update: [], removeIds: [] })
  })

  it('同じ名前の行が2つあるとき（同じ名前のメンバーを消したあと）に、1つの入力を2行で使わない', () => {
    const twins = [{ ...row(guest('太郎'), 3000), id: 'first' }, { ...row(guest('太郎'), 3000), id: 'second' }]
    expect(feeEntryChanges(twins, next([guest('太郎'), 3000], [guest('太郎2号'), 3000]))).toEqual({ add: [{ userId: null, name: '太郎2号', amount: 3000 }], update: [], removeIds: ['second'] })
  })
})

it('合計と、済んだ額・残りの額を出す', () => {
  expect(feeTotals([row(member('a'), 3000, DONE), row(member('b'), 2000), row(guest('c'), 1000)])).toEqual({ total: 6000, settled: 3000, rest: 3000, restCount: 2 })
})

it('人ごとに、まだ済んでいない額をまとめる。払う分と受け取る分は分ける', () => {
  const sheets = [
    { direction: 'collect' as const, entries: [row(member('a', '太郎'), 1000), row(member('b', '花子'), 1000, DONE), row(guest('ゲスト'), 1000)] },
    { direction: 'pay' as const, entries: [row(member('a', '太郎'), 3000), row(member('b', '花子'), 3000)] },
    { direction: 'pay' as const, entries: [row(member('b', '花子'), 3000)] },
  ]
  expect(feeBalances(sheets)).toEqual([
    { key: 'user:b', name: '花子', toPay: 0, toReceive: 6000 },
    { key: 'user:a', name: '太郎', toPay: 1000, toReceive: 3000 },
    { key: 'name:ゲスト', name: 'ゲスト', toPay: 1000, toReceive: 0 },
  ])
})

it('まだ済んでいない人の中で、いちばん多い金額を、みんなの金額にする。全員済んでいれば、全員の中で選ぶ', () => {
  const sheet = (...rows: [number, Date | null][]) => rows.map(([amount, settledAt]) => ({ amount, settledAt }))
  expect(commonAmount(sheet([1000, null], [3000, null], [3000, null]))).toBe(3000)
  expect(commonAmount(sheet([1000, DONE], [1000, DONE], [1200, null]))).toBe(1200)
  expect(commonAmount(sheet([1000, DONE]))).toBe(1000)
  expect(commonAmount([])).toBeNull()
})

it('「受け取った」を付けられるのは、集めるときは管理者だけ。渡すときは本人も。取り消せるのは、管理者と、自分で付けた本人', () => {
  const viewers = [{ id: 'x', isAdmin: true }, { id: 'a', isAdmin: false }, { id: 'b', isAdmin: false }]
  const by = (id: string | null) => (id ? { id, name: null, avatarUrl: null } : null)
  const can = (direction: 'collect' | 'pay', settled: boolean, entry: { userId: string | null; settledBy: ReturnType<typeof by> }) => viewers.map((viewer) => canSettle(viewer, direction, entry, settled))
  expect(can('collect', true, { userId: 'a', settledBy: null })).toEqual([true, false, false])
  expect(can('pay', true, { userId: 'a', settledBy: null })).toEqual([true, true, false])
  // 登録していない人の分は、管理者だけ
  expect(can('pay', true, { userId: null, settledBy: null })).toEqual([true, false, false])
  expect(can('collect', false, { userId: 'a', settledBy: by('x') })).toEqual([true, false, false])
  expect(can('pay', false, { userId: 'a', settledBy: by('a') })).toEqual([true, true, false])
  expect(can('pay', false, { userId: 'a', settledBy: by('x') })).toEqual([true, false, false])
  expect(can('pay', false, { userId: 'a', settledBy: null })).toEqual([true, false, false])
  expect(settlerName({ settledBy: null })).toBe('退会した人')
})

it('期限を過ぎたのは、期限の次の日から。集めるときだけで、全員済めば出さない', () => {
  const sheet = { direction: 'collect' as const, deadline: parseWallClock('2027-01-09T23:59'), entries: [row(member('a'), 1000)] }
  expect(isOverdue(sheet, new Date('2027-01-09T14:59:00.000Z'))).toBe(false)
  expect(isOverdue(sheet, new Date('2027-01-09T15:00:00.000Z'))).toBe(true)
  expect(isOverdue({ ...sheet, direction: 'pay' }, DONE)).toBe(false)
  expect(isOverdue({ ...sheet, entries: [row(member('a'), 1000, DONE)] }, DONE)).toBe(false)
  expect(isOverdue({ ...sheet, deadline: null }, DONE)).toBe(false)
})

it('催促の文面には、まだ済んでいない人の名前と金額だけを書く', () => {
  const sheet = { title: '1月のスタジオ代', direction: 'collect' as const, deadline: parseWallClock('2027-01-31T23:59'), entries: [row(member('a', '太郎'), 3000, DONE), row(member('b', '花子'), 1500)] }
  expect(buildFeeReminderText(sheet, 'https://example.com/fees/f1')).toBe(
    '【集金】1月のスタジオ代\n\n未払いの方は支払いをお願いします。\n花子さん 1,500円\n期限: 1月31日(日)\n\nhttps://example.com/fees/f1'
  )
})

it('登録していない人の欄は、長すぎる行を断り、人数の上限を超えた行は読まない', () => {
  // 金額の形と見比べると、とても時間がかかる行
  expect(() => readGuestLines(`${':'.repeat(5000)}${' '.repeat(5000)}x`)).toThrow('1行に1人ずつ')
  expect(readGuestLines('山田\n'.repeat(5000))).toHaveLength(101)
})

it('登録していない人を入力欄に戻す。名前の終わりが数字の人は、数字を金額と読まれないように、金額を付ける', () => {
  expect(guestLine({ name: '山田', amount: 1000 }, true)).toBe('山田')
  expect(guestLine({ name: '山田', amount: 1500 }, false)).toBe('山田 1500')
  const line = guestLine({ name: '1年 2', amount: 1000 }, true)
  const { entries } = parseFeeSheetInput(raw({ members: [], guests: line }))
  expect(entries).toEqual([{ userId: null, name: '1年 2', amount: 1000 }])
})

it('前回の人を足す。もう書いた人は、金額や全角の空白が付いていても増やさない', () => {
  expect(addGuestNames('', ['山田', '鈴木'])).toBe('山田\n鈴木')
  expect(addGuestNames('山田　1500\n\n 鈴木：2000 \n新しい人\n', ['山田', '鈴木', '田中'])).toBe('山田　1500\n 鈴木：2000 \n新しい人\n田中')
  // 「山田 太郎」は、「山田」とは別の人
  expect(addGuestNames('山田 太郎', ['山田'])).toBe('山田 太郎\n山田')
  expect(['山田', '山田 太郎', '友達 2'].map(isPlainGuest)).toEqual([true, true, false])
})

it('お知らせは、表に入っているメンバーだけに、その人の金額で出す', () => {
  const members = ['a', 'b', 'c'].map((id) => ({ id, email: `${id}@example.com` }))
  expect(feeRecipients(members, [row(member('a'), 1000), row(member('c'), 500), row(guest('b'), 300)], (amount) => [`${amount}円`])).toEqual([
    { id: 'a', email: 'a@example.com', lines: ['1000円'] },
    { id: 'c', email: 'c@example.com', lines: ['500円'] },
  ])
})
