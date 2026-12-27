import { mergeSongs } from '../event-songs.logic'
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
