import { choosePhoto, mainStyle, thumbnailMark, thumbnailText, withoutEmoji } from '../thumbnail.logic'
import type { VideoPhotos } from '../thumbnail.types'

describe('thumbnailText', () => {
  const schedule = { kindLabel: '練習', dateText: '2026.9.13' }
  const post = { title: '9月練習 - 活動報告', schedule }
  const video = { songs: [] as string[], index: 0, total: 6 }

  it('付いた曲が1つなら、曲名を大きく入れる。同じ曲が2回付いていても、1つと数える', () => {
    expect(thumbnailText(post, { ...video, songs: ['宿命'] })).toEqual({ main: '宿命', sub: '9月練習 2026.9.13' })
    expect(thumbnailText(post, { ...video, songs: ['宿命', '宿命'] }).main).toBe('宿命')
  })

  it('曲が無いか2つ以上なら、報告の題名と、何本目か。1本だけなら番号は付けない', () => {
    expect(thumbnailText(post, video)).toEqual({ main: '9月練習', sub: '練習 2026.9.13 1本目' })
    expect(thumbnailText(post, { songs: ['宿命', 'カルマ'], index: 2, total: 6 })).toEqual({ main: '9月練習', sub: '練習 2026.9.13 3本目' })
    expect(thumbnailText(post, { ...video, total: 1 }).sub).toBe('練習 2026.9.13')
  })

  it('予定が無い・日付が無いときは、分かるものだけを入れる', () => {
    expect(thumbnailText({ title: '春の合宿', schedule: null }, video)).toEqual({ main: '春の合宿', sub: 'BOLD 軽音 1本目' })
    expect(thumbnailText({ title: '春の合宿', schedule: null }, { ...video, songs: ['宿命'] })).toEqual({ main: '宿命', sub: '春の合宿' })
    expect(thumbnailText({ title: '春の合宿', schedule: { ...schedule, dateText: null } }, video).sub).toBe('練習 1本目')
  })

  it.each([
    ['「活動報告」を除く', '春の合宿活動報告 - 活動報告', '春の合宿'],
    ['「の活動報告です」も除く', '【秋】学園祭の活動報告です', '【秋】学園祭'],
    ['「活動報告」だけなら、そのまま', '活動報告', '活動報告'],
    ['前後の区切りも取る', '活動報告：7月練習', '7月練習'],
    ['予定と同じ日付が頭にあれば、除く（下書きの形）', '9月13日 スタジオ練習 活動報告', 'スタジオ練習'],
    ['スラッシュの日付も除く', '09/13　企画ライブ', '企画ライブ'],
    ['予定と違う日付は、残す', '9月3日 スタジオ練習', '9月3日 スタジオ練習'],
    ['名前の一部の日付は、残す', '9月13日企画ライブ', '9月13日企画ライブ'],
    ['日付だけの題名は、そのまま', '9月13日 活動報告', '9月13日'],
  ])('名前は、%s', (_name, title, expected) => {
    expect(thumbnailText({ title, schedule }, video).main).toBe(expected)
  })

  it('長い名前は、曲のある動画の小さい行では24字で切る。うしろの日付を必ず残す', () => {
    const sub = (length: number) => thumbnailText({ title: 'あ'.repeat(length), schedule }, { ...video, songs: ['宿命'] }).sub
    expect(sub(24)).toBe(`${'あ'.repeat(24)} 2026.9.13`)
    expect(sub(25)).toBe(sub(24))
  })

  it('予定が無ければ、頭の日付を残す', () => {
    expect(thumbnailText({ title: '9月13日 スタジオ練習', schedule: null }, video).main).toBe('9月13日 スタジオ練習')
  })
})

describe('mainStyle', () => {
  const text = (length: number) => 'あ'.repeat(length)

  it('短い題名は138pxまで。長いほど小さくし、84pxを切るところで2行にする', () => {
    expect(mainStyle(text(11), 1560)).toEqual({ size: 138, lines: 1 })
    expect(mainStyle(text(12), 1560)).toEqual({ size: 130, lines: 1 })
    expect(mainStyle(text(18), 1560)).toEqual({ size: 86, lines: 1 })
    expect(mainStyle(text(19), 1560)).toEqual({ size: 84, lines: 2 })
    expect(mainStyle(text(100), 1560)).toEqual({ size: 56, lines: 2 })
    expect(mainStyle('', 1560)).toEqual({ size: 138, lines: 1 })
  })

  it('英数字は、かなより狭く数える', () => {
    expect(mainStyle('a'.repeat(20), 1560).size).toBeGreaterThan(mainStyle(text(20), 1560).size)
  })
})

describe('choosePhoto', () => {
  const video = (id: string, more: Partial<VideoPhotos> = {}): VideoPhotos => ({ id, photoUrls: [`${id}-1`, `${id}-2`], photoBlurred: false, photoUrl: null, ...more })

  it('選び直した写真があれば、それを使う。無ければ、いちばん良いもの', () => {
    expect(choosePhoto(video('a', { photoUrl: 'a-2' }), [video('b')])).toBe('a-2')
    expect(choosePhoto(video('a', { photoUrl: 'b-1', photoBlurred: true }), [video('b')])).toBe('b-1')
    expect(choosePhoto(video('a'), [video('b')])).toBe('a-1')
  })

  it('ずっとピンぼけなら、同じ報告の、ピンぼけでない動画の2番目の写真を借りる', () => {
    const blurred = video('a', { photoBlurred: true })
    expect(choosePhoto(blurred, [blurred, video('b', { photoBlurred: true }), video('c', { photoUrls: [] }), video('d')])).toBe('d-2')
    expect(choosePhoto(blurred, [video('d', { photoUrls: ['d-1'] })])).toBe('d-1')
    expect(choosePhoto(blurred, [blurred])).toBe('a-1')
  })

  it('写真を取っていない動画は、付けない（ほかの動画の写真も使わない）', () => {
    expect(choosePhoto(video('a', { photoUrls: [] }), [video('b')])).toBeNull()
  })
})

it('印は、写真か文字が変わると変わる', () => {
  const mark = thumbnailMark('u', { main: 'm', sub: 's' })
  expect(thumbnailMark('u', { main: 'm', sub: 's' })).toBe(mark)
  expect(new Set([mark, thumbnailMark('v', { main: 'm', sub: 's' }), thumbnailMark('u', { main: 'n', sub: 's' }), thumbnailMark('u', { main: 'm', sub: 't' })]).size).toBe(4)
})

describe('withoutEmoji', () => {
  it.each([
    ['さくら🌸🎸', 'さくら'],
    ['MONSTER 🎸 GATE', 'MONSTER GATE'],
    ['1️⃣ 本目 👨‍👩‍👧 👍🏽 🇯🇵', '1 本目'],
    ['9月練習 2026.9.13', '9月練習 2026.9.13'],
    ['🎸', '🎸'],
  ])('%s → %s', (text, expected) => {
    expect(withoutEmoji(text)).toBe(expected)
  })
})
