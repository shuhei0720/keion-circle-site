import { MAX_SEND_CHARS } from '../assistant.logic'
import { FINISHING_TIMES, MAX_OUTPUT_TOKENS, PERIODS, addressBlock, barsAt, costOf, costOfCut, inputEstimate, lastToReset, parseDevice, reachedMessage, reserveFor, toUsage, type Counted } from '../usage.logic'

const now = new Date('2027-01-10T03:00:00Z') // 日本時間 1月10日(日) 12:00
const inHours = (hours: number) => new Date(now.getTime() + hours * 60 * 60 * 1000)
const counted = (patch: Partial<Counted> = {}): Counted => ({ key: 'k', period: 'session', limit: 1000, site: false, count: 0, resetAt: inHours(2), ...patch })

describe('costOf', () => {
  it('種類ごとの単価で足す。端数は切り上げる。覚えておいた分の数が無くても計算できる', () => {
    expect(costOf({ input_tokens: 100, output_tokens: 10, cache_creation_input_tokens: 1000, cache_read_input_tokens: 5000 })).toBe(400 + 200 + 5000 + 1000)
    expect(costOf({ input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 1 })).toBe(1)
    expect(costOf({ input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: null })).toBe(24)
  })

  it('途中で断って別のモデルに代わったときは、両方を足す。代わりの分は高めに見る', () => {
    const refused = { type: 'message', input_tokens: 1000, output_tokens: 100 }
    const answered = { type: 'fallback_message', input_tokens: 1000, output_tokens: 200 }
    // 上の数は、答えたほうの分だけ
    expect(costOf({ input_tokens: 1000, output_tokens: 200, iterations: [refused, answered] })).toBe(6000 + 8000 * 1.25)
    expect(costOf({ input_tokens: 1000, output_tokens: 100, iterations: [refused] })).toBe(6000)
    expect(costOf({ input_tokens: 1000, output_tokens: 100, iterations: [] })).toBe(6000)
  })
})

describe('costOfCut', () => {
  const tokens = { input_tokens: 1000, output_tokens: 10 }

  it('読ませた分に、かかった時間ぶんの長さを足す。1回の返事の上限より長くは見ない', () => {
    expect(costOfCut(tokens, 0)).toBe(4000 + 10 * 20)
    expect(costOfCut(tokens, 10_000)).toBe(4000 + 1000 * 20)
    expect(costOfCut(tokens, 10 * 60 * 1000)).toBe(4000 + MAX_OUTPUT_TOKENS * 20)
  })
})

describe('reserveFor', () => {
  it('会話が長いほど多めに見る。送れるいちばん長い会話でも、5時間の上限は超えない', () => {
    expect(reserveFor(100_000)).toBeGreaterThan(reserveFor(0))
    expect(reserveFor(MAX_SEND_CHARS)).toBeLessThan(PERIODS.session.limit)
  })

  it('いちばん長い返事が来ても足りる', () => {
    expect(reserveFor(5000)).toBe(inputEstimate(5000) + MAX_OUTPUT_TOKENS * 20)
  })
})

describe('parseDevice', () => {
  it('このサイトの付けた形だけを通す', () => {
    expect(parseDevice('01234567-89ab-4def-8123-456789abcdef')).toBe('01234567-89ab-4def-8123-456789abcdef')
    for (const value of [undefined, '', 'x', '01234567-89AB-4def-8123-456789abcdef', '01234567-89ab-4def-8123-456789abcdef0']) expect(parseDevice(value)).toBeNull()
  })
})

describe('addressBlock', () => {
  it('IPv4 はそのまま、IPv6 は回線ごとに決まっている前半だけにする', () => {
    expect(addressBlock('203.0.113.7')).toBe('203.0.113.7')
    expect(addressBlock('::ffff:203.0.113.7')).toBe('203.0.113.7')
    expect(addressBlock('2001:db8:1:2:aaaa:bbbb:cccc:dddd')).toBe('2001:db8:1:2')
    // 書き方が違っても、同じ回線なら同じにする
    for (const same of ['2001:DB8:1:2::1', '2001:0db8:0001:0002::', '2001:db8:1:2:0:0:0:9']) expect(addressBlock(same)).toBe('2001:db8:1:2')
    expect(addressBlock('2001:db8::1')).toBe('2001:db8:0:0')
    expect(addressBlock('2001:db8:1:3::1')).not.toBe(addressBlock('2001:db8:1:2::1'))
  })

  it('分からないときと、同じ機械の中からのときは数えない', () => {
    for (const address of ['unknown', '', '::1', '127.0.0.1', '::ffff:127.0.0.1']) expect(addressBlock(address)).toBeNull()
  })
})

describe('lastToReset', () => {
  it('上限ちょうどで止める', () => {
    expect(lastToReset([counted({ count: 999 })], 1)).toBeNull()
    expect(lastToReset([counted({ count: 1000 })], 1)).not.toBeNull()
  })

  it('始めた頼みを終わらせるときは、上限を少し超えても止めない', () => {
    expect(lastToReset([counted({ count: 1249 })], FINISHING_TIMES)).toBeNull()
    expect(lastToReset([counted({ count: 1250 })], FINISHING_TIMES)).not.toBeNull()
  })

  it('いくつも達していたら、いちばん遅く戻るものを返す', () => {
    const week = counted({ period: 'week', count: 1000, resetAt: inHours(50) })
    expect(lastToReset([counted({ count: 1000 }), week, counted({ count: 1000 })], 1)).toEqual(week)
  })
})

describe('reachedMessage', () => {
  it('今日のうちに戻るなら時刻だけ、違う日なら日付も書く', () => {
    expect(reachedMessage(counted(), now)).toBe('5時間の上限に達しました。14:00 に戻ります。')
    expect(reachedMessage(counted({ resetAt: inHours(12) }), now)).toBe('5時間の上限に達しました。1月11日(月) 0:00 に戻ります。')
    expect(reachedMessage(counted({ period: 'week', site: true, resetAt: inHours(48) }), now)).toBe('サイト全体の1週間の上限に達しました。1月12日(火) 12:00 に戻ります。')
  })

  it('分の途中で戻るときは、次の分にする（書いてある時刻に頼んで、まだだめということが無いように）', () => {
    expect(reachedMessage(counted({ resetAt: new Date(inHours(2).getTime() + 1) }), now)).toContain('14:01 に戻ります')
  })
})

describe('toUsage', () => {
  const percents = (...rows: Counted[]) => toUsage(rows, now).bars.map(({ percent }) => percent)

  it('使っていなければ0%で、戻る時刻は出さない', () => {
    expect(toUsage([], now)).toEqual({ at: now.getTime(), bars: [{ label: '5時間', percent: 0, resets: null }, { label: '1週間', percent: 0, resets: null }] })
    expect(toUsage([counted()], now).bars[0]).toMatchObject({ percent: 0, resets: null })
  })

  it('いちばん使っているものの割合を出す。上限が違うものどうしも、割合で比べる。サイト全体の分は出さない', () => {
    const address = counted({ count: 1500, limit: 2000, resetAt: inHours(1) })
    expect(toUsage([counted({ count: 700 }), address], now).bars[0]).toEqual({ label: '5時間', percent: 75, resets: { at: inHours(1).getTime(), label: '13:00' } })
    expect(percents(counted({ period: 'week', count: 10 }), counted({ period: 'week', count: 999, site: true }))).toEqual([0, 1])
  })

  it('0% と 100% は、文字どおりのときだけにする', () => {
    expect(percents(counted({ count: 1 }))[0]).toBe(1)
    expect(percents(counted({ count: 999 }))[0]).toBe(99)
    expect(percents(counted({ count: 1000 }))[0]).toBe(100)
    expect(percents(counted({ count: 1240 }))[0]).toBe(100)
  })
})

describe('barsAt', () => {
  it('戻る時刻が来たものだけ、0%に戻す', () => {
    const usage = toUsage([counted({ count: 1000 }), counted({ period: 'week', count: 300, resetAt: inHours(50) })], now)
    expect(barsAt(usage, inHours(2).getTime() - 1)).toEqual(usage.bars)
    expect(barsAt(usage, inHours(2).getTime())).toEqual([{ label: '5時間', percent: 0, resets: null }, usage.bars[1]])
  })
})
