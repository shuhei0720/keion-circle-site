import { recentPlaces } from '../places.logic'

const place = (location: string | null, locationUrl: string | null = null) => ({ location, locationUrl })

describe('recentPlaces', () => {
  it('同じ場所は1つにまとめ、使った順のまま6つまで返す', () => {
    const used = ['A', 'B', ' A ', null, '', 'C', 'D', 'E', 'F', 'G'].map((name) => place(name))
    expect(recentPlaces(used).map(({ name }) => name)).toEqual(['A', 'B', 'C', 'D', 'E', 'F'])
  })

  it('手で入れた地図の URL だけを写す。新しい予定に無ければ、前の予定のものを使う', () => {
    const automatic = 'https://www.google.com/maps/search/?api=1&query=%E3%82%B9%E3%82%BF%E3%82%B8%E3%82%AA'
    expect(recentPlaces([place('スタジオ', automatic), place('スタジオ', 'https://maps.app.goo.gl/new'), place('スタジオ', 'https://maps.app.goo.gl/old')])).toEqual([{ name: 'スタジオ', url: 'https://maps.app.goo.gl/new' }])
    expect(recentPlaces([place('スタジオ', automatic)])).toEqual([{ name: 'スタジオ', url: '' }])
  })
})
