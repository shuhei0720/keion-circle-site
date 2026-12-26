import { MAX_FILES, buildFilesNote, fileLabels, parseFiles, pickFiles } from '../assistant.files'
import type { ChatFile } from '../assistant.types'

const photo = (n: number): ChatFile => ({ kind: 'photo', url: `https://img.example/${n}.jpg` })
const video = (n: number): ChatFile => ({ kind: 'video', url: `https://video.example/${n}.mp4` })

describe('parseFiles', () => {
  it('種類と URL だけを受け取る。無ければ空', () => {
    expect(parseFiles(undefined)).toEqual([])
    expect(parseFiles([{ ...photo(1), name: 'IMG_0001.jpg' }, video(1)])).toEqual([photo(1), video(1)])
  })

  it.each([['一覧でない', {}], ['種類が違う', [{ kind: 'file', url: 'x' }]], ['URL が無い', [{ kind: 'photo' }]], ['URL が長すぎる', [{ kind: 'photo', url: 'x'.repeat(501) }]], ['空の要素', [null]]])('%s ものは断る', (_label, raw) => {
    expect(() => parseFiles(raw)).toThrow('読み取れませんでした')
  })

  it('多すぎれば断る', () => {
    const files = Array.from({ length: MAX_FILES + 1 }, (_, i) => photo(i))
    expect(parseFiles(files.slice(1))).toHaveLength(MAX_FILES)
    expect(() => parseFiles(files)).toThrow(`${MAX_FILES}個まで`)
  })
})

it('名前は、種類ごとに選んだ順で付ける', () => {
  expect(fileLabels([photo(1), video(1), photo(2)])).toEqual(['写真1', '動画1', '写真2'])
})

describe('buildFilesNote', () => {
  it('今回選んだものだけを、短くまとめて伝える。URL は入れない', () => {
    const files = [photo(1), video(1), photo(2), photo(3), photo(4), video(2)]
    expect(buildFilesNote(files, 4)).toBe('<files>利用者がいま選んだもの: 写真2〜写真4、動画2</files>')
    expect(buildFilesNote(files, 6)).toContain('写真1〜写真4、動画1、動画2')
  })
})

describe('pickFiles', () => {
  const files = [photo(1), video(1), photo(2), photo(3)]

  it('1つずつでも、範囲でも選べる。重なりは1つにする', () => {
    expect(pickFiles(files, 'photo', ['写真2'])).toEqual([photo(2).url])
    expect(pickFiles(files, 'photo', ['写真1〜写真3', '写真2'])).toEqual([photo(1).url, photo(2).url, photo(3).url])
    expect(pickFiles(files, 'photo', ['写真2-3'])).toEqual([photo(2).url, photo(3).url])
    expect(pickFiles(files, 'video', ['動画1'])).toEqual([video(1).url])
    expect(pickFiles(files, 'photo', [])).toEqual([])
  })

  it.each(['写真0', '写真4', '写真3〜写真1', '写真1〜写真9', '動画1', 'https://img.example/1.jpg', ''])('無い名前「%s」は断る', (name) => {
    expect(() => pickFiles(files, 'photo', [name])).toThrow('選ばれているのは写真1〜写真3です')
  })

  it('まだ選ばれていなければ、選ぶように頼ませる', () => {
    expect(() => pickFiles([photo(1)], 'video', ['動画1'])).toThrow('動画はまだ選ばれていません')
  })
})
