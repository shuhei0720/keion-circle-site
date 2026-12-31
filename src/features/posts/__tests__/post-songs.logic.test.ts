import type { VideoInfo } from '@/features/media/media.types'
import { attachedSongs, parseStart, parseTypedSongs, parseVideoSongs, postVideos, reportFirst } from '../post-songs.logic'

describe('始まりの位置を読む', () => {
  it.each([
    ['4:30', 270],
    ['1:02:03', 3723],
    ['90', 90],
    ['0:00', 0],
    ['４：３０', 270],
    [' 75:00 ', 4500],
  ])('%s は %d 秒', (text, seconds) => expect(parseStart(text)).toBe(seconds))

  it.each(['', '4:75', '-1', '4分30秒', '1:2:3:4', '4:', '4.5', '13:00:00'])('「%s」は読まない', (text) => expect(parseStart(text)).toBeNull())
})

describe('動画に付ける曲を確かめる', () => {
  const allowed = { videoUrls: ['https://youtu.be/a', 'https://example.com/b.mp4'], titles: ['曲A', '曲B'] }
  const [first, second] = allowed.videoUrls
  const parse = (...songs: unknown[]) => parseVideoSongs(songs, allowed)

  it('動画の順、その中では始まりの順に並べる。余分な項目は捨てる', () => {
    expect(parse({ videoUrl: second, title: '曲A', start: 0 }, { videoUrl: first, title: '曲B', start: 270, postId: 'x' }, { videoUrl: first, title: '曲A', start: 5 })).toEqual([
      { videoUrl: first, title: '曲A', start: 5 },
      { videoUrl: first, title: '曲B', start: 270 },
      { videoUrl: second, title: '曲A', start: 0 },
    ])
    expect(parse()).toEqual([])
  })

  it('同じ曲を2か所に付けられる。同じ動画の同じ位置に2つは付けられない', () => {
    expect(parse({ videoUrl: first, title: '曲A', start: 5 }, { videoUrl: first, title: '曲A', start: 90 })).toHaveLength(2)
    expect(() => parse({ videoUrl: first, title: '曲A', start: 90 }, { videoUrl: first, title: '曲B', start: 90 })).toThrow('「曲A」と「曲B」が、同じ動画の同じ位置（1:30）になっています')
  })

  it('報告に無い動画・課題曲に無い曲・読めない位置・多すぎる曲は断る', () => {
    expect(() => parse({ videoUrl: 'https://youtu.be/other', title: '曲A', start: 0 })).toThrow('ページを読み込み直してください')
    expect(() => parse({ videoUrl: first, title: '別の曲', start: 0 })).toThrow('ページを読み込み直してください')
    for (const start of [-1, 1.5, '90', null, 12 * 3600 + 1]) expect(() => parse({ videoUrl: first, title: '曲A', start })).toThrow('「曲A」の始まりは')
    for (const broken of [null, 'x', {}]) expect(() => parseVideoSongs(broken, allowed)).toThrow('曲を読み取れませんでした')
    expect(() => parse(null)).toThrow('ページを読み込み直してください')
    expect(() => parse(...Array.from({ length: 101 }, (_, start) => ({ videoUrl: first, title: '曲A', start })))).toThrow('曲は100個まで')
  })
})

it('「自分の演奏」では、ライブの報告を先にする。ほかの報告は、もとの順のまま後ろに並べる', () => {
  const posts = [{ id: 'practice2' }, { id: 'live' }, { id: 'practice1' }]
  expect(reportFirst(posts, 'live').map(({ id }) => id)).toEqual(['live', 'practice2', 'practice1'])
  expect(reportFirst(posts, null)).toEqual(posts)
  expect(reportFirst(posts, 'gone')).toEqual(posts)
})

it('外された動画の曲を除く。同じ動画の URL の書き方が変わっていたら、いまの書き方にする', () => {
  const media = { youtubeUrls: ['https://www.youtube.com/watch?v=aaaaaaaaaaa'], videoUrls: ['https://example.com/b.mp4'] }
  const at = (videoUrl: string) => ({ videoUrl, title: '曲A', start: 5 })
  expect(attachedSongs([at('https://youtu.be/aaaaaaaaaaa'), at('https://youtu.be/bbbbbbbbbbb'), at('https://example.com/b.mp4')], media)).toEqual([at(media.youtubeUrls[0]), at(media.videoUrls[0])])
})

it('報告の動画は、YouTube → サイトに保存した動画の順に並べる。同じ動画は1つにする', () => {
  const info = { url: 'https://example.com/b.mp4' } as VideoInfo
  const videos = postVideos({ youtubeUrls: ['https://youtu.be/aaaaaaaaaaa', 'https://www.youtube.com/watch?v=aaaaaaaaaaa', 'https://youtu.be/bbbbbbbbbbb', 'https://example.com/'], videoUrls: [info.url] }, [info])
  expect(videos.map(({ url, youtubeId, label }) => [url, youtubeId, label])).toEqual([
    ['https://youtu.be/aaaaaaaaaaa', 'aaaaaaaaaaa', 'YouTube の動画 1'],
    ['https://youtu.be/bbbbbbbbbbb', 'bbbbbbbbbbb', 'YouTube の動画 2'],
    [info.url, null, '動画 1'],
  ])
})

describe('端末から読んだ、直している途中の曲', () => {
  const allowed = { videoUrls: ['https://youtu.be/a'], titles: ['曲1', '曲2'] }
  const song = { videoUrl: 'https://youtu.be/a', title: '曲1', text: '4分' }

  it('打った文字のまま読む。決まった項目だけを取り出し、外された動画と曲は除く', () => {
    const raw = [{ ...song, start: 5 }, { ...song, videoUrl: 'https://youtu.be/b' }, { ...song, title: '無い曲' }]
    expect(parseTypedSongs(raw, allowed)).toEqual([song])
    expect(parseTypedSongs([], allowed)).toEqual([])
  })

  it.each([
    ['並びでない', { 0: song }],
    ['空の値', [null]],
    ['文字が無い', [{ videoUrl: song.videoUrl, title: song.title }]],
    ['文字でない', [{ ...song, text: 90 }]],
  ])('形が違えば使わない: %s', (_label, raw) => expect(parseTypedSongs(raw, allowed)).toBeNull())
})
