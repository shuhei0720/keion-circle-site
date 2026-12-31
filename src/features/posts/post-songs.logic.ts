// 動画に付ける曲の、入力の確認と並べ方（純粋関数）。
import { ValidationError } from '@/lib/errors'
import { evenWidth } from '@/lib/text'
import { formatDuration } from '@/features/media/media.logic'
import type { VideoInfo } from '@/features/media/media.types'
import { extractYouTubeId } from './posts.logic'
import type { PlayableVideo, VideoSong } from './post-songs.types'

const MAX_SONGS = 100
/** YouTube に上げられる動画の長さ（12時間） */
const MAX_START = 12 * 60 * 60

/** 始まりの位置（`4:30`・`1:02:03`・`90`）を秒にする。読めなければ null */
export function parseStart(text: string): number | null {
  const parts = evenWidth(text).trim().split(':')
  if (parts.length > 3 || !parts.every((part) => /^\d{1,5}$/.test(part))) return null
  const [first, ...rest] = parts.map(Number)
  if (rest.some((part) => part > 59)) return null
  const seconds = rest.reduce((total, part) => total * 60 + part, first)
  return seconds <= MAX_START ? seconds : null
}

type Media = { youtubeUrls: string[]; videoUrls: string[] }

/** 報告の動画の URL を、画面に出す順に並べる */
export const mediaUrls = ({ youtubeUrls, videoUrls }: Media): string[] => [...youtubeUrls, ...videoUrls]

const videoKey = (url: string) => extractYouTubeId(url) ?? url

/** 報告から外された動画に付いていた曲を除く（画面にも知らせにも出さない）。同じ動画の URL が別の書き方になっていたら、いまの書き方に直す */
export function attachedSongs<T extends VideoSong>(songs: T[], media: Media): T[] {
  return songs.flatMap((song) => {
    const videoUrl = mediaUrls(media).find((url) => videoKey(url) === videoKey(song.videoUrl))
    return videoUrl ? [{ ...song, videoUrl }] : []
  })
}

/** 動画の順、その中では始まりの順に並べる */
export function sortVideoSongs(songs: VideoSong[], videoUrls: string[]): VideoSong[] {
  return songs.toSorted((a, b) => videoUrls.indexOf(a.videoUrl) - videoUrls.indexOf(b.videoUrl) || a.start - b.start)
}

/**
 * 画面や AI から届いた曲を確かめる
 * @param allowed 報告に付いている動画と、選べる曲名（いま付いている曲も含む）
 */
export function parseVideoSongs(raw: unknown, allowed: { videoUrls: string[]; titles: string[] }): VideoSong[] {
  if (!Array.isArray(raw)) throw new ValidationError('曲を読み取れませんでした。ページを読み込み直してください')
  if (raw.length > MAX_SONGS) throw new ValidationError(`曲は${MAX_SONGS}個まで付けられます`)
  const songs = raw.map((item: Partial<Record<keyof VideoSong, unknown>> | null): VideoSong => {
    const videoUrl = allowed.videoUrls.find((url) => url === item?.videoUrl)
    const title = allowed.titles.find((name) => name === item?.title)
    if (!videoUrl || !title) throw new ValidationError('報告の動画か、ライブの課題曲が変わっています。ページを読み込み直してください')
    const start = item?.start
    if (typeof start !== 'number' || !Number.isInteger(start) || start < 0 || start > MAX_START) throw new ValidationError(`「${title}」の始まりは、4:30 のように入力してください`)
    return { videoUrl, title, start }
  })
  const places = new Map<string, string>()
  for (const { videoUrl, title, start } of songs) {
    const place = `${start} ${videoUrl}`
    if (places.has(place)) throw new ValidationError(`「${places.get(place)}」と「${title}」が、同じ動画の同じ位置（${formatDuration(start)}）になっています`)
    places.set(place, title)
  }
  return sortVideoSongs(songs, allowed.videoUrls)
}

/** 直している途中の曲。text は、始まりの欄に入っている文字 */
type TypedSong = Pick<VideoSong, 'videoUrl' | 'title'> & { text: string }

/**
 * 端末から読んだ、直している途中の曲を確かめる。形が違えば null。外された動画と曲は除く（残すと、保存のたびに断られる）
 * @param allowed 報告に付いている動画と、選べる曲名（いま付いている曲も含む）
 */
export function parseTypedSongs(raw: unknown, allowed: { videoUrls: string[]; titles: string[] }): TypedSong[] | null {
  const isSong = (item: Partial<Record<keyof TypedSong, unknown>> | null): item is TypedSong => typeof item?.videoUrl === 'string' && typeof item.title === 'string' && typeof item.text === 'string'
  if (!Array.isArray(raw) || !raw.every(isSong)) return null
  return raw.filter(({ videoUrl, title }) => allowed.videoUrls.includes(videoUrl) && allowed.titles.includes(title)).map(({ videoUrl, title, text }) => ({ videoUrl, title, text }))
}

/** 報告の動画を、画面に出す順に並べる（YouTube → サイトに保存した動画） */
export function postVideos(post: Media, infos: VideoInfo[]): PlayableVideo[] {
  const seen = new Set<string>()
  const youtube = post.youtubeUrls.flatMap((url) => {
    const youtubeId = extractYouTubeId(url)
    if (!youtubeId || seen.has(youtubeId)) return []
    seen.add(youtubeId)
    return [{ url, youtubeId, info: null, label: `YouTube の動画 ${seen.size}` }]
  })
  return [...youtube, ...infos.map((info, index) => ({ url: info.url, youtubeId: null, info, label: `動画 ${index + 1}` }))]
}

/** 「自分の演奏」に出す報告の順。そのライブの報告を先にし、ほか（練習の報告）は、もとの順のまま後ろに並べる */
export function reportFirst<T extends { id: string }>(posts: T[], reportId: string | null): T[] {
  return [...posts.filter(({ id }) => id === reportId), ...posts.filter(({ id }) => id !== reportId)]
}
