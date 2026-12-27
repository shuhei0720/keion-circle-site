import { filterPlayedSongs, groupPlayedSongs, joinPart, leavePart, mergeSongs, nextInstrument } from '../event-songs.logic'
import type { Song } from '../schedule.types'

const song = (title: string, over: Partial<Song> = {}): Song => ({ title, sheetUrl: '', youtubeUrl: '', parts: [], ...over })
/** 曲の投票から足す曲。アーティストがあれば、題名のうしろに付く */
const added = (bareTitle: string, artist = '', over: Partial<Song> = {}) => ({ ...song(artist ? `${bareTitle}（${artist}）` : bareTitle, over), bareTitle })
const bass = { instrument: 'bass', player: '太郎' }
const drums = { instrument: 'drums', player: '花子' }
const titles = (songs: Song[]) => songs.map((s) => s.title)

describe('課題曲に足す', () => {
  it('うしろに足す。もうある曲は増やさず、無かった動画と担当だけを足す', () => {
    const now = [song('手で入れた曲'), song('決め直す曲', { sheetUrl: 'https://example.com/a.pdf', parts: [bass] })]
    expect(mergeSongs(now, [added('決め直す曲', '', { youtubeUrl: 'https://youtu.be/a', parts: [bass, drums] }), added('新しい曲')])).toEqual([
      song('手で入れた曲'),
      song('決め直す曲', { sheetUrl: 'https://example.com/a.pdf', youtubeUrl: 'https://youtu.be/a', parts: [bass, drums] }),
      song('新しい曲'),
    ])
  })

  it('もう入っている動画は、上書きしない。名前の空いている担当には、その楽器の人を入れる', () => {
    const now = [song('曲', { youtubeUrl: 'https://youtu.be/mine', parts: [{ instrument: 'bass', player: '' }] })]
    expect(mergeSongs(now, [added('曲', '', { youtubeUrl: 'https://youtu.be/other', parts: [bass, drums] })])).toEqual([song('曲', { youtubeUrl: 'https://youtu.be/mine', parts: [bass, drums] })])
  })

  it('アーティストを足しただけなら、同じ曲とみなす', () => {
    expect(mergeSongs([song('オレンジ', { parts: [bass] })], [added('オレンジ', 'SPYAIR', { parts: [drums] })])).toEqual([song('オレンジ（SPYAIR）', { parts: [bass, drums] })])
  })

  it('まぎらわしい題名の曲を、1つにまとめない。担当を別の曲に付けない', () => {
    // 「さくら」と「さくら（独唱）」は別の曲
    expect(mergeSongs([], [added('さくら', '', { parts: [bass] }), added('さくら（独唱）', '', { parts: [drums] })])).toEqual([song('さくら', { parts: [bass] }), song('さくら（独唱）', { parts: [drums] })])
    // 題名がぴったり同じ曲を先に探す
    expect(mergeSongs([song('オレンジ（SPYAIR）'), song('オレンジ')], [added('オレンジ', '', { parts: [bass] })])).toEqual([song('オレンジ（SPYAIR）'), song('オレンジ', { parts: [bass] })])
    // どちらの曲か分からないときは、別に足す
    expect(titles(mergeSongs([song('オレンジ（SPYAIR）'), song('オレンジ（GReeeeN）')], [added('オレンジ')]))).toEqual(['オレンジ（SPYAIR）', 'オレンジ（GReeeeN）', 'オレンジ'])
    expect(titles(mergeSongs([song('オレンジ')], [added('オレンジ', 'SPYAIR'), added('オレンジ', 'GReeeeN')]))).toEqual(['オレンジ', 'オレンジ（SPYAIR）', 'オレンジ（GReeeeN）'])
    // 題名が同じでも、別の動画が付いていれば別の曲
    expect(titles(mergeSongs([song('さくら', { youtubeUrl: 'https://youtu.be/a' })], [added('さくら', '別の歌手', { youtubeUrl: 'https://youtu.be/b' })]))).toEqual(['さくら', 'さくら（別の歌手）'])
    // 題名の無い、動画だけの課題曲
    expect(titles(mergeSongs([song('', { youtubeUrl: 'https://youtu.be/x' })], [added('（仮）新曲')]))).toEqual(['', '（仮）新曲'])
  })
})

describe('担当に入る・外れる', () => {
  const songs = [song('曲A', { parts: [bass] }), song('曲B', { parts: [{ instrument: 'drums', player: '' }] })]

  it('選んだ曲にだけ足す。名前の空いた同じ楽器の担当があれば、そこに入る', () => {
    expect(joinPart(songs, { index: 0, title: '曲A' }, 'bass', '花子')).toEqual([song('曲A', { parts: [bass, { instrument: 'bass', player: '花子' }] }), songs[1]])
    expect(joinPart(songs, { index: 1, title: '曲B' }, 'drums', '花子')[1].parts).toEqual([drums])
  })

  it('同じ担当に2回は入れない。31人目は断る', () => {
    expect(() => joinPart(songs, { index: 0, title: '曲A' }, 'bass', '太郎')).toThrow('もう担当に入っています')
    const full = [song('曲', { parts: Array.from({ length: 30 }, (_, i) => ({ instrument: 'chorus', player: `人${i}` })) })]
    expect(() => joinPart(full, { index: 0, title: '曲' }, 'bass', '太郎')).toThrow('30人まで')
    // 空いている枠に入るなら、人数は増えない
    const vacant = [song('曲', { parts: [...full[0].parts.slice(1), { instrument: 'bass', player: '' }] })]
    expect(joinPart(vacant, { index: 0, title: '曲' }, 'bass', '太郎')[0].parts.at(-1)).toEqual(bass)
  })

  it('曲の順番か題名が、画面を開いたときと違えば断る。別の曲の担当を変えない', () => {
    for (const ref of [{ index: 0, title: '曲B' }, { index: 5, title: '曲A' }, { index: NaN, title: '曲A' }, { index: 'length' } as never, null as never]) expect(() => joinPart(songs, ref, 'bass', '花子')).toThrow('課題曲が変わっています')
    expect(() => leavePart(songs, { index: 1, title: '曲A' }, 'bass', '太郎')).toThrow('課題曲が変わっています')
    expect(() => joinPart(songs, { index: -1, title: '' }, 'bass', '花子')).toThrow('曲を選んでください')
  })

  it('自分の、選んだ楽器の担当だけを外す', () => {
    const both = [song('曲', { parts: [bass, drums, { instrument: 'vocal', player: '太郎' }] })]
    expect(leavePart(both, { index: 0, title: '曲' }, 'bass', '太郎')[0].parts).toEqual([drums, { instrument: 'vocal', player: '太郎' }])
    expect(() => leavePart(both, { index: 0, title: '曲' }, 'drums', '太郎')).toThrow('この担当は外れています')
  })
})

describe('演奏した曲', () => {
  const event = (title: string, date: string, songs: Song[]) => ({ id: title, title, date: new Date(date), songs })
  const events = [
    event('冬のライブ', '2036-12-01T18:00:00Z', [song('Ｒａｙ', { parts: [bass, { instrument: 'vocal', player: '' }] }), song('楓')]),
    event('夏のライブ', '2036-07-01T18:00:00Z', [song('ray ', { youtubeUrl: 'https://youtu.be/ray', parts: [drums] }), song('', { youtubeUrl: 'https://youtu.be/x' })]),
  ]
  const played = groupPlayedSongs(events)

  it('同じ曲を1つにまとめる。表記の揺れは無視し、動画は、ある回のものを使う。題名の無い曲と、名前の無い担当は出さない', () => {
    const [winter, summer] = events.map(({ id, title, date }) => ({ id, title, date }))
    expect(played).toEqual([
      { title: 'Ｒａｙ', youtubeUrl: 'https://youtu.be/ray', times: [{ event: winter, parts: [bass] }, { event: summer, parts: [drums] }] },
      { title: '楓', youtubeUrl: '', times: [{ event: winter, parts: [] }] },
    ])
  })

  it('曲名・メンバー・ライブで絞り込む。空白で区切ると、すべてを含むものだけ', () => {
    const find = (query: string) => filterPlayedSongs(played, query).map((song) => song.title)
    expect(find('')).toEqual(['Ｒａｙ', '楓'])
    expect(find('RAY')).toEqual(['Ｒａｙ'])
    expect(find('花子')).toEqual(['Ｒａｙ'])
    expect(find('冬')).toEqual(['Ｒａｙ', '楓'])
    expect(find('冬　楓')).toEqual(['楓'])
    expect(find('無い曲')).toEqual([])
    expect(filterPlayedSongs(groupPlayedSongs([event('春のライブ', '2036-04-01T18:00:00Z', [song('ロビンソン')])]), 'ろびん').map(({ title }) => title)).toEqual(['ロビンソン'])
  })

  it('ひらがなとカタカナの題名は、別の曲として残す', () => {
    expect(groupPlayedSongs([event('春のライブ', '2036-04-01T18:00:00Z', [song('さくら'), song('サクラ')])]).map(({ title }) => title)).toEqual(['さくら', 'サクラ'])
  })
})

describe('nextInstrument', () => {
  it('まだ無い楽器を、バンドの編成の順に選ぶ。全部あれば「その他」', () => {
    const parts = (...instruments: string[]) => instruments.map((instrument) => ({ instrument }))
    expect(nextInstrument([])).toBe('vocal')
    expect(nextInstrument(parts('vocal', 'bass'))).toBe('lead_guitar')
    expect(nextInstrument(parts('vocal', 'lead_guitar', 'backing_guitar', 'bass', 'drums', 'keyboard'))).toBe('other')
  })
})
