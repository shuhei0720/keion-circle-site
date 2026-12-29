import { parseWallClock } from '@/lib/wallclock'
import type { Opening } from '../studios.types'
import { STUDIOS } from '../studio-list'
import { bookingUrl, canTell, findStudio, hourMarks, isBookingUrl, isSameStudio, mapUrlOf, nearestStation, searchStudios, studioStatus, wantedTime } from '../studios.logic'

const at = (hour: number, minute = 0) => hour * 60 + minute
const wanted = (from: number, to: number) => ({ day: '2037-02-07', from, to })
const row = (openings: Opening[], time: ReturnType<typeof wanted>, id = 'studiol-673') => hourMarks(findStudio(id)!, openings, time).map((hour) => `${hour.wanted ? '[' : ''}${hour.label}${hour.open ? '○' : '×'}${hour.wanted ? ']' : ''}`).join(' ')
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
})

describe('1時間ごとの空き', () => {
  it('前後のうち、その日の分に入っていない時間は出さない', () => {
    expect(row([{ from: at(8), to: at(10) }], wanted(at(8), at(10)), '246-11')).toBe('7時× [8時○] [9時○] 10時× 11時×')
    expect(row([{ from: at(26), to: at(30) }], wanted(at(26), at(29)))).toBe('翌0時× 翌1時× [翌2時○] [翌3時○] [翌4時○] 翌5時○')
  })

  it('選んだ時間と、その前後2時間を並べる', () => {
    expect(row([{ from: at(12), to: at(16) }], wanted(at(13), at(16)))).toBe('11時× 12時○ [13時○] [14時○] [15時○] 16時× 17時×')
  })

  it('その1時間をまるごと含む空きがあるときだけ ○。2つの空きは足さない', () => {
    expect(row([{ from: at(13, 30), to: at(14, 30) }], wanted(at(13), at(15)))).toBe('11時× 12時× [13時×] [14時×] 15時× 16時×')
    expect(row([{ from: at(12, 30), to: at(14, 30) }], wanted(at(13), at(15)))).toBe('11時× 12時× [13時○] [14時×] 15時× 16時×')
  })

  it('30分始まりは、30分で区切る。半端な終わりは、終わりまで空いていればよい', () => {
    expect(row([{ from: at(13, 30), to: at(15) }], wanted(at(13, 30), at(15)))).toBe('11:30× 12:30× [13:30○] [14:30○] 15:30× 16:30×')
  })

  it('0時より前は出さない。日をまたいだら「翌」を付ける', () => {
    expect(row([], wanted(at(1), at(2)))).toBe('0時× [1時×] 2時× 3時×')
    expect(row([{ from: at(23), to: at(25) }], wanted(at(23), at(26)))).toBe('21時× 22時× [23時○] [翌0時○] [翌1時×] 翌2時× 翌3時×')
    expect(row([], wanted(at(23), at(25)))).toBe('21時× 22時× [23時×] [翌0時×] 翌1時× 翌2時×')
  })
})

describe('札', () => {
  const time = wanted(at(13), at(17))
  it.each([
    ['ちょうど終わりまで使える', [{ from: at(13), to: at(17) }], 'yes', '空き'],
    ['30分前からなら終わりまで使える', [{ from: at(12, 30), to: at(17, 30) }], 'maybe', '12:30からなら空き'],
    ['1時間前からしか始められない', [{ from: at(12), to: at(17) }], 'maybe', '12時からなら空き'],
    ['途中まで', [{ from: at(13), to: at(16) }], 'maybe', '16時まで'],
    ['始まりちょうどから使えるなら、前から借りる分は見ない', [{ from: at(12, 15), to: at(14, 15) }, { from: at(13), to: at(14) }], 'maybe', '14時まで'],
    ['始まりちょうどには借りられないが、前から借りれば途中まで', [{ from: at(12, 30), to: at(14, 30) }], 'maybe', '14:30まで'],
    ['1時間だけ', [{ from: at(13), to: at(14) }], 'maybe', '14時まで'],
    ['30分だけ重なる', [{ from: at(12, 30), to: at(13, 30) }], 'no', '×'],
    ['はじめの1時間が埋まっている', [{ from: at(14), to: at(17) }], 'no', '×'],
    ['その日の枠が1つも無い', [], 'no', '受付前か満室'],
    ['1時間か5時間でしか予約できない', [{ from: at(13), to: at(18), ends: [at(14), at(18)] }], 'maybe', '5時間なら空き'],
    ['間の抜けた長さでも、ちょうどで予約できる', [{ from: at(13), to: at(19), ends: [at(14), at(17), at(19)] }], 'yes', '空き'],
  ] as const)('%s', (_, openings, tone, label) => {
    expect(studioStatus([...openings], time)).toEqual({ tone, label })
  })

  it('終わりが半端なら、1時間単位で切り上げて予約する', () => {
    expect(studioStatus([{ from: at(13), to: at(16), ends: [at(14), at(16)] }], wanted(at(13), at(15, 30)))).toEqual({ tone: 'yes', label: '空き' })
  })

  it('日をまたいだ終わりには「翌」を付ける', () => {
    expect(studioStatus([{ from: at(23), to: at(25) }], wanted(at(23), at(26)))).toEqual({ tone: 'maybe', label: '翌1時まで' })
  })
})
