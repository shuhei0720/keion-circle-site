import { parseWallClock } from '@/lib/wallclock'
import type { Opening } from '../studios.types'
import { STUDIOS } from '../studio-list'
import { availabilityOf, bookingUrl, canTell, findStudio, isBookingUrl, isSameStudio, mapUrlOf, nearestStation, searchStudios, wantedTime } from '../studios.logic'

const at = (hour: number, minute = 0) => hour * 60 + minute
const wanted = (from: number, to: number) => ({ day: '2037-02-07', from, to })
const check = (openings: Opening[], time: ReturnType<typeof wanted>, id = 'studiol-673') => availabilityOf(findStudio(id)!, openings, time)
const row = (...args: Parameters<typeof check>) => check(...args).times.map(({ place, label, open }) => `${place === 'wanted' ? `[${label}]` : label}${open ? '○' : '×'}`).join(' ')
/** 毎時0分から、`to` まで使える部屋 */
const hourly = (from: number, to: number): Opening[] => Array.from({ length: (to - from) / 60 }, (_, i) => ({ from: from + i * 60, to }))
const names = (query: string) => searchStudios(query).map((studio) => studio.name)
const studio = (id: string) => findStudio(id)!

describe('店の一覧', () => {
  it('番号が重ならず、電話と駅の書き方がそろっている', () => {
    expect(new Set(STUDIOS.map(({ id }) => id)).size).toBe(STUDIOS.length)
    for (const { id, site, no, tel, near } of STUDIOS) {
      expect(id).toBe(`${site}-${no}`)
      expect(tel ?? '06-0000-0000').toMatch(/^0\d{1,3}-\d{2,4}-\d{4}$/)
      // 携帯電話は、個人の番号かもしれないので載せない
      expect(tel ?? '').not.toMatch(/^0[789]0/)
      expect(near.length).toBeGreaterThan(0)
      expect(near.some(({ station }) => station.endsWith('駅'))).toBe(false)
    }
  })

  it('一覧に無い番号・文字でないものは null', () => {
    expect(findStudio('246-11')?.name).toBe('スタジオ246 JUSO')
    for (const unknown of ['246-99', '', null, 11]) expect(findStudio(unknown)).toBeNull()
  })
})

describe('店を探す', () => {
  it('駅名で探すと、近い順。距離の分からない店は後ろ', () => {
    const found = searchStudios('心斎橋')
    const minutes = found.map((each) => nearestStation(each, '心斎橋')?.minutes ?? 999)
    expect(found.length).toBeGreaterThan(3)
    expect(minutes).toEqual([...minutes].sort((a, b) => a - b))
    expect(names('なんば').at(-1)).toBe('スタジオ246 NAMBA')
  })

  it('漢字とかな、「駅」付き、全角と半角、大文字と小文字の違いは同じに扱う', () => {
    expect(names('難波')).toEqual(names('なんば'))
    expect(names('ナンバ')).toEqual(names('なんば'))
    expect(names('なんば駅')).toEqual(names('なんば'))
    expect(names('三ノ宮')).toEqual(names('三宮'))
    expect(names('ｊｕｓｏ')).toEqual(['スタジオ246 JUSO'])
    expect(names('スタジオ２４６')).toHaveLength(7)
    expect(names("GROOVIN'")).toEqual(['STUDIO GROOVIN’'])
  })

  it('打ったとおりの駅の店が先。「大阪」なら、新大阪や東大阪より大阪', () => {
    const stations = searchStudios('大阪').map((each) => nearestStation(each, '大阪')!.station)
    const exact = stations.filter((station) => station === '大阪')
    expect(exact.length).toBeGreaterThan(0)
    expect(stations.length).toBeGreaterThan(exact.length)
    expect(stations.slice(0, exact.length)).toEqual(exact)
    expect(names('大阪駅')).toEqual(names('大阪'))
  })

  it('2つの言葉は、両方に当てはまる店だけ。店の名前でも探せる', () => {
    expect(names('ベースオントップ　なんば')).toEqual(['ベースオントップ なんば店'])
    expect(names('グリーン')).toEqual(['グリーンスタジオ'])
  })

  it('空・空白・「駅」だけ・無い店は、何も出さない', () => {
    for (const query of ['', '  ', '　', '駅', '存在しない駅']) expect(names(query)).toEqual([])
  })

  it('探す言葉は、はじめの100文字・10語までを読む', () => {
    expect(names('心斎橋').length).toBeGreaterThan(0)
    // 100文字目までにある言葉は読む（当てはまる店が無くなる）。101文字目からは読まない
    expect(names(`心斎橋${' '.repeat(96)}Q`)).toEqual([])
    expect(names(`心斎橋${' '.repeat(97)}Q`)).toEqual(names('心斎橋'))
    // 10語目までは読む。11語目からは読まない
    const nine = 'ベ ー ス オ ン ト ッ プ 心'
    expect(names(`${nine} 斎`).length).toBeGreaterThan(0)
    expect(names(`${nine} Q`)).toEqual([])
    expect(names(`${nine} 斎 Q`)).toEqual(names(`${nine} 斎`))
    // 前の空白は、100文字に数えない
    expect(names(`${' '.repeat(100)}心斎橋`)).toEqual(names('心斎橋'))
    // 同じ言葉は1語に数える（10回並べても、そのあとの言葉を読む）
    expect(names(`${'心斎橋 '.repeat(10)}Q`)).toEqual([])
    // 近い駅を選ぶときも同じ
    expect(nearestStation(studio('studiol-673'), `ベースオントップ${' '.repeat(92)}心斎橋`)).toEqual({ station: '四ツ橋', minutes: 2 })
    expect(nearestStation(studio('studiol-673'), 'a b c d e f g h i 心斎橋')).toEqual({ station: '心斎橋', minutes: 6 })
    expect(nearestStation(studio('studiol-673'), 'a b c d e f g h i j 心斎橋')).toEqual({ station: '四ツ橋', minutes: 2 })
  })

  it('探す言葉が何万語あっても、時間を使わない', () => {
    // 店に当てはまる言葉を並べる（当てはまらない言葉は、1語目で終わるので速い）
    const words = Array.from({ length: 20_000 }, (_, i) => (i % 2 ? '心斎橋' : 'ベースオントップ')).join(' ')
    const started = Date.now()
    searchStudios(words)
    nearestStation(studio('studiol-673'), words)
    expect(Date.now() - started).toBeLessThan(1000)
  })

  it('距離は、探した駅の分を出す。店の名前で探したら、いちばん近い駅', () => {
    expect(nearestStation(studio('studiol-673'), '心斎橋')).toEqual({ station: '心斎橋', minutes: 6 })
    expect(nearestStation(studio('studiol-673'), 'ベースオントップ')).toEqual({ station: '四ツ橋', minutes: 2 })
  })
})

describe('場所の名前と店', () => {
  it('「店」や空白、部屋の名前の違いがあっても、同じ店と分かる', () => {
    for (const place of ['ベースオントップ 心斎橋店', 'ベースオントップ心斎橋', 'ベースオントップ　心斎橋店 3st']) expect(isSameStudio(place, studio('studiol-682'))).toBe(true)
    expect(isSameStudio('スタジオ246JUSO', studio('246-11'))).toBe(true)
    expect(isSameStudio('ベースオントップ アメリカ村店', studio('studiol-673'))).toBe(true)
  })

  it('別の店・空の場所は違う', () => {
    for (const place of ['', 'ベースオントップ', 'ベースオントップ 東心斎橋店', 'スタジオ246 NAMBA']) expect(isSameStudio(place, studio('studiol-682'))).toBe(false)
  })

  it('地図の URL は、同じ店の、URL のある場所から拾う', () => {
    const places = [{ name: 'ベースオントップ 心斎橋店', url: '' }, { name: 'ベースオントップ心斎橋', url: 'https://maps.example.com/a' }, { name: 'スタジオ246 JUSO', url: null }]
    expect(mapUrlOf(places, 'ベースオントップ 心斎橋店')).toBe('https://maps.example.com/a')
    expect(mapUrlOf(places, 'スタジオ246 JUSO')).toBe('')
    expect(mapUrlOf(places, 'ベースオントップ アメ村店')).toBe('')
  })

  it('予約ページは、日を開けるサイトならその日で開く', () => {
    expect(bookingUrl(studio('246-11'), '2037-02-07')).toBe('https://www.studio246.net/reserve/?si=11&ymd=2037-02-07')
    expect(bookingUrl(studio('studiol-673'), '2037-02-07')).toBe('https://studi-ol.com/shop/673')
  })

  it('一覧にある店の予約ページの URL だけを通す', () => {
    for (const { id } of STUDIOS) expect(isBookingUrl(bookingUrl(studio(id), '2037-02-07'))).toBe(true)
    for (const href of ['https://studi-ol.com/shop/99999', 'https://www.studio246.net/reserve/?si=99&ymd=2037-02-07', 'https://www.studio246.net/reserve/?si=11&ymd=', 'https://studi-ol.com/shop/673?x=1']) expect(isBookingUrl(href)).toBe(false)
  })
})

describe('空きを調べる時間', () => {
  const time = (start: string, end: string | null) => wantedTime(parseWallClock(start)!, parseWallClock(end))

  it('始まりと終わりを、その日の0時からの分にする。日をまたいだ終わりも続けて数える', () => {
    expect(time('2037-02-07T13:00', '2037-02-07T17:30')).toEqual({ day: '2037-02-07', from: at(13), to: at(17, 30) })
    expect(time('2037-02-07T22:00', '2037-02-08T01:00')).toEqual({ day: '2037-02-07', from: at(22), to: at(25) })
  })

  it('終わりが無ければ、2時間として調べる', () => {
    expect(time('2037-02-07T13:00', null)).toEqual({ day: '2037-02-07', from: at(13), to: at(15) })
  })
})

describe('その日の分を読めば分かる時間か', () => {
  it('スタジオ246 の1日は朝7時から。それより前に始まる分は分からない', () => {
    expect(canTell(studio('246-11'), wanted(at(7), at(9)))).toBe(true)
    expect(canTell(studio('246-11'), wanted(at(6, 30), at(9)))).toBe(false)
    expect(canTell(studio('studiol-673'), wanted(at(0), at(5)))).toBe(true)
  })

  it('読むのは翌朝6時まで。それより後に終わる分は分からない', () => {
    expect(canTell(studio('studiol-673'), wanted(at(23), at(30)))).toBe(true)
    expect(canTell(studio('studiol-673'), wanted(at(23), at(30, 1)))).toBe(false)
  })
})

describe('近い時間の空き', () => {
  it('選んだ時間の前とあとに、同じ長さで借りられるいちばん近い時間を並べる', () => {
    expect(row(hourly(at(9), at(23)), wanted(at(13), at(16)))).toBe('12:00〜15:00○ [13:00〜16:00]○ 14:00〜17:00○')
    expect(row([{ from: at(9, 45), to: at(12, 45) }, { from: at(14, 15), to: at(15, 15) }, { from: at(17, 15), to: at(20, 15) }], wanted(at(13), at(16)))).toBe('9:45〜12:45○ [13:00〜16:00]× 17:15〜20:15○')
  })

  it('空きの無い側は ×', () => {
    expect(row(hourly(at(13), at(16)), wanted(at(13), at(16)))).toBe('前の時間× [13:00〜16:00]○ あとの時間×')
  })

  it('長さが1分でも足りなければ、借りられない', () => {
    expect(check([{ from: at(13), to: at(16) }], wanted(at(13), at(16))).status.label).toBe('空き')
    expect(check([{ from: at(13), to: at(16) }], wanted(at(13), at(16, 1))).status.label).toBe('16:00まで')
  })

  it('その日の分を読んでも分からない側は出さない', () => {
    // スタジオ246 の1日は朝7時から。朝からの練習に、前の日の夜を並べない
    expect(row(hourly(at(7), at(9)), wanted(at(7), at(9)), '246-11')).toBe('[7:00〜9:00]○ あとの時間×')
    expect(row(hourly(at(7), at(10)), wanted(at(8), at(10)), '246-11')).toBe('7:00〜9:00○ [8:00〜10:00]○ あとの時間×')
    expect(row(hourly(at(0), at(8)), wanted(at(6), at(8)))).toBe('[6:00〜8:00]○ あとの時間×')
    expect(row(hourly(at(0), at(8)), wanted(at(7), at(9)))).toBe('6:00〜8:00○ [7:00〜9:00]× あとの時間×')
    expect(row(hourly(at(0), at(8)), wanted(at(1), at(3)))).toBe('0:00〜2:00○ [1:00〜3:00]○ 2:00〜4:00○')
    // 読むのは、翌日の朝6時まで
    expect(row(hourly(at(27), at(30)), wanted(at(28), at(30)))).toBe('翌3:00〜5:00○ [翌4:00〜6:00]○')
    expect(row(hourly(at(27), at(29)), wanted(at(27), at(29)))).toBe('前の時間× [翌3:00〜5:00]○ あとの時間×')
  })

  it('日をまたいだら「翌」を付ける', () => {
    expect(row(hourly(at(21), at(27)), wanted(at(22), at(25)))).toBe('21:00〜翌0:00○ [22:00〜翌1:00]○ 23:00〜翌2:00○')
  })

  it('枠が1つも無い日は、受付前と満室を見分けられないので並べない', () => {
    expect(check([], wanted(at(13), at(16)))).toEqual({ status: { tone: 'no', label: '受付前か満室' }, times: [], notes: [] })
  })
})

describe('札と理由', () => {
  const time = wanted(at(13), at(17))
  it.each([
    ['ちょうど終わりまで使える', [{ from: at(13), to: at(17) }], 'yes', '空き', []],
    ['30分前からなら終わりまで使える', [{ from: at(12, 30), to: at(17, 30) }], 'maybe', '30分ずらせば空き', ['13:00に始められる部屋はありません。']],
    ['1時間あとからなら使える', [{ from: at(14), to: at(18) }], 'maybe', '1時間ずらせば空き', ['13:00に始められる部屋はありません。']],
    ['1時間を超えてずらすなら、札は ×', [{ from: at(14, 15), to: at(18, 15) }], 'no', '×', ['13:00に始められる部屋はありません。']],
    ['近いほうのずれを出す', [{ from: at(12), to: at(16) }, { from: at(13, 45), to: at(17, 45) }], 'maybe', '45分ずらせば空き', ['13:00に始められる部屋はありません。']],
    ['途中まで', [{ from: at(13), to: at(16) }], 'maybe', '16:00まで', ['13:00に始まる部屋は、16:00までしか使えません。']],
    ['部屋によって始まりが違い、ずらせば使える', [{ from: at(12, 30), to: at(16, 30) }, { from: at(13), to: at(15) }, { from: at(13, 30), to: at(17, 30) }], 'maybe', '30分ずらせば空き', ['13:00に始まる部屋は、15:00までしか使えません。']],
    ['前後の間に短い空きがある', [{ from: at(8), to: at(12) }, { from: at(14, 15), to: at(15, 15) }, { from: at(18), to: at(22) }], 'no', '×', ['間の空き: 14:15〜15:15']],
    ['前後の間に空きが無い', [{ from: at(8), to: at(12) }, { from: at(18), to: at(22) }], 'no', '×', ['間の空き: なし']],
    ['途中まで使え、間にも短い空きがある', [{ from: at(8), to: at(12) }, { from: at(13), to: at(14) }, { from: at(15), to: at(17) }, { from: at(18), to: at(22) }], 'maybe', '14:00まで', ['13:00に始まる部屋は、14:00までしか使えません。', '間の空き: 15:00〜17:00']],
    ['重なる短い空きは、長いほうだけ', [{ from: at(8), to: at(12) }, { from: at(14), to: at(15) }, { from: at(14, 30), to: at(16, 30) }, { from: at(18), to: at(22) }], 'no', '×', ['間の空き: 14:30〜16:30']],
    ['前にもあとにも同じ長さの空きが無い', [{ from: at(9), to: at(10) }, { from: at(14), to: at(16) }], 'no', '×', ['短い空き: 14:00〜16:00']],
    ['短い空きも近くに無い', [{ from: at(9), to: at(10) }], 'no', '×', ['13:00に始められる部屋はありません。']],
    ['あとの空きとの間に収まる分が1時間に満たないものは、間の空きに数えない', [{ from: at(8), to: at(12) }, { from: at(17), to: at(18) }, { from: at(17, 15), to: at(19, 15) }, { from: at(18), to: at(22) }], 'no', '×', ['間の空き: 17:00〜18:00']],
    ['前の空きとの間に収まる分が1時間に満たないものも同じ', [{ from: at(8), to: at(12) }, { from: at(10), to: at(12, 45) }, { from: at(11, 30), to: at(13) }, { from: at(18), to: at(22) }], 'no', '×', ['間の空き: 11:30〜13:00']],
    ['途中まで使える部屋の残りは、短い空きに出さない', hourly(at(13), at(16)), 'maybe', '16:00まで', ['13:00に始まる部屋は、16:00までしか使えません。']],
    ['途中まで使える部屋より長く残る、ほかの部屋は出す', [...hourly(at(13), at(15)), { from: at(14, 30), to: at(16, 30) }], 'maybe', '15:00まで', ['13:00に始まる部屋は、15:00までしか使えません。', '短い空き: 14:30〜16:30']],
    ['短い空きは、前後2時間に1時間が収まる分まで', [{ from: at(10), to: at(12) }, { from: at(18), to: at(20) }], 'no', '×', ['短い空き: 10:00〜12:00、18:00〜20:00']],
    ['前後2時間に1時間が収まらない空きは、出さない', [{ from: at(9), to: at(11, 59) }, { from: at(18, 1), to: at(20) }], 'no', '×', ['13:00に始められる部屋はありません。']],
    ['1時間か5時間でしか予約できない', [{ from: at(13), to: at(18), ends: [at(14), at(18)] }], 'maybe', '5時間なら空き', ['13:00に始まる部屋は、1・5時間でしか借りられません。']],
    ['間の抜けた長さでも、ちょうどで予約できる', [{ from: at(13), to: at(19), ends: [at(14), at(17), at(19)] }], 'yes', '空き', []],
    ['1時間か9時間でしか借りられない部屋は、1時間の空きとして見る', [{ from: at(12), to: at(21), ends: [at(13), at(21)] }], 'no', '×', ['短い空き: 12:00〜13:00']],
  ] as const)('%s', (_, openings, tone, label, notes) => {
    const found = check([...openings], time)
    expect(found.status).toEqual({ tone, label })
    expect(found.notes).toEqual(notes)
  })

  it('朝6時より前の空きは、短い空きにも出さない', () => {
    expect(check([...hourly(at(0), at(6)), { from: at(9, 30), to: at(13, 30) }], wanted(at(7), at(12))).notes).toEqual(['短い空き: 9:30〜13:30'])
    expect(check(hourly(at(0), at(9)), wanted(at(7, 30), at(12, 30))).notes).toEqual(['短い空き: 6:00〜9:00'])
    // 選んだ時間が6時より前なら出す
    expect(check(hourly(at(3), at(5)), wanted(at(5, 30), at(8, 30))).notes).toEqual(['短い空き: 3:00〜5:00'])
  })

  it('終わりが半端なら、1時間単位で切り上げて予約する', () => {
    expect(check([{ from: at(13), to: at(16), ends: [at(14), at(16)] }], wanted(at(13), at(15, 30))).status).toEqual({ tone: 'yes', label: '空き' })
  })

  it('日をまたいだ終わりには「翌」を付ける', () => {
    expect(check([{ from: at(23), to: at(25) }], wanted(at(23), at(26))).status).toEqual({ tone: 'maybe', label: '翌1:00まで' })
  })
})
