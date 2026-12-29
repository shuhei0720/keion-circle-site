import { execFileSync } from 'node:child_process'

/** リポジトリに入れてよい画像と動画。アイコン・使い方の動画・テスト用の見本だけで、どれも人は写っていない。人が写っていない絵を足すときは、ここにも足す */
const ALLOWED = [
  /^public\/(apple-touch-icon|icon-\d+)\.png$/,
  /^public\/icon\.svg$/,
  /^src\/app\/favicon\.ico$/,
  /^public\/guide-clips\/[a-z-]+\.(mp4|webm|webp)$/,
  /^e2e\/fixtures\/(photo\.jpg|clip\.mp4|iphone-spatial\.mov)$/,
]

describe('リポジトリに入っている画像と動画', () => {
  // 公開しているので、入れると、だれでも手元に取れる。消しても履歴に残る
  it('人の写真が混ざらないように、決めたものだけにする（写真は、写真の保存先に置く）', () => {
    // コミットする前に気づけるように、まだ git に足していないファイルも見る
    const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\0')
    const media = files.filter((file) => /\.(jpe?g|jfif|png|webp|avif|gif|hei[cf]|jxl|bmp|tiff?|dng|svg|ico|mp4|mov|m4v|webm|avi|mkv|3gp)$/i.test(file))
    // 1つも見つからないのは、調べ方のほうが壊れている
    expect(media.length).toBeGreaterThan(0)
    expect(media.filter((file) => !ALLOWED.some((path) => path.test(file)))).toEqual([])
  })
})
