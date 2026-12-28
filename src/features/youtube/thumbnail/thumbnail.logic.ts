// サムネに使う写真と文字を決める（純粋関数）。
import { createHash } from 'node:crypto'
import { ValidationError } from '@/lib/errors'
import { cutText, evenWidth } from '@/lib/text'
import { isJpeg } from '@/features/media/media.logic'
import { MAX_PHOTOS } from './frame.logic'
import type { ThumbnailText, VideoPhotos } from './thumbnail.types'

/** 見た目を変えたら上げる。毎日の処理が、付いている全部のサムネを作り直す */
const DESIGN = 1
/** 小さい行に入れる名前の長さ。うしろに入れる日付が、行からはみ出さない長さ */
const NAME_MAX = 24
/** 写真1枚の大きさの上限（base64 の文字数。3MB の写真まで） */
const MAX_PHOTO_LENGTH = 4 * 1024 * 1024
export const WRONG_PHOTOS = '写真の指定が正しくありません'

/** 題名から、どの報告にも付く言葉を除く。「9月練習 - 活動報告」→「9月練習」。何も残らなければ、もとのまま */
function shortTitle(title: string): string {
  const tidy = (text: string) => text.replace(/\s+/g, ' ').trim()
  const rest = tidy(title.replace(/の?活動報告(?:です)?/g, ' ')).replace(/^[-–—:：・\s]+|[-–—:：・\s]+$/g, '')
  return rest || tidy(title)
}

/** 練習・ライブの名前。下書きの題名は「9月19日 企画ライブ 活動報告」の形なので、別に入れる日付と同じなら、頭の日付を除く */
function occasionName(postTitle: string, dateText: string | null): string {
  const name = shortTitle(postTitle)
  const [, month, day, rest] = /^(\d{1,2})[月/](\d{1,2})日? (.+)$/.exec(name) ?? []
  return rest && dateText?.endsWith(`.${Number(month)}.${Number(day)}`) ? rest : name
}

/**
 * 帯に入れる文字。YouTube の画像は、ログインしていない人にも見える。メンバーにしか見せない予定の題名は使わない
 * @param songs この動画に付いた曲。2つ以上なら、どれか1つの題名にはしない
 * @param index 報告の中で何本目か（0 から）
 */
export function thumbnailText(post: { title: string; schedule: { kindLabel: string; dateText: string | null } | null }, video: { songs: string[]; index: number; total: number }): ThumbnailText {
  const { schedule } = post
  const name = occasionName(post.title, schedule?.dateText ?? null)
  const songs = [...new Set(video.songs)]
  if (songs.length === 1) return { main: songs[0], sub: [cutText(name, NAME_MAX), schedule?.dateText].filter(Boolean).join(' ') }
  const order = video.total > 1 ? `${video.index + 1}本目` : ''
  return { main: name, sub: [...(schedule ? [schedule.kindLabel, schedule.dateText] : ['BOLD 軽音']), order].filter(Boolean).join(' ') }
}

/** 文字の幅の見込み（字の大きさを 1 としたとき）。この字体の英数字は、ふつうの字体より広い */
const widthOf = (text: string) => [...evenWidth(text)].reduce((total, char) => total + (/[A-Z&@%]/.test(char) ? 0.95 : /[ -~]/.test(char) ? 0.75 : 1), 0)

/** 題名の字の大きさ（px）と行数。長い題名は小さくし、小さすぎるときは2行に分ける */
export function mainStyle(text: string, width: number): { size: number; lines: 1 | 2 } {
  const units = Math.max(1, widthOf(text))
  const oneLine = Math.floor(width / units)
  if (oneLine >= 84) return { size: Math.min(138, oneLine), lines: 1 }
  // 行の終わりに半端が出るので、少し余らせる
  return { size: Math.max(56, Math.min(84, Math.floor((width * 2 * 0.9) / units))), lines: 2 }
}

/** 絵文字を外す。絵文字しか無ければ、もとのまま */
export const withoutEmoji = (text: string): string =>
  text
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u200d\ufe0f\u20e3]/gu, '')
    .replace(/\s+/g, ' ')
    .trim() || text

/** 使う写真。選び直したもの → ずっとピンぼけなら同じ報告のほかの動画のもの → 自分のいちばん良いもの。まだ写真を取っていなければ null */
export function choosePhoto(video: VideoPhotos, others: VideoPhotos[]): string | null {
  if (video.photoUrl) return video.photoUrl
  const own = video.photoUrls[0] ?? null
  if (!own || !video.photoBlurred) return own
  const clear = others.filter(({ id, photoUrls, photoBlurred }) => id !== video.id && photoUrls.length > 0 && !photoBlurred)
  // その動画のサムネと同じ写真にならないように、2番目に良いものを借りる
  return clear[0]?.photoUrls[1] ?? clear[0]?.photoUrls[0] ?? own
}

/** 付けたサムネの中身の印。同じなら、付け直さない */
export const thumbnailMark = (photoUrl: string, { main, sub }: ThumbnailText): string => createHash('sha256').update(JSON.stringify([DESIGN, photoUrl, main, sub])).digest('hex').slice(0, 16)

/** ブラウザから届いた写真（base64 の JPEG）を読む。数と長さは、読む前に確かめる */
export function parsePhotos(value: unknown): Uint8Array[] {
  const refuse = () => new ValidationError(WRONG_PHOTOS)
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_PHOTOS) throw refuse()
  return value.map((item) => {
    if (typeof item !== 'string' || item.length > MAX_PHOTO_LENGTH) throw refuse()
    const photo = new Uint8Array(Buffer.from(item, 'base64'))
    if (!isJpeg(photo)) throw refuse()
    return photo
  })
}
