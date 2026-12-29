// 活動報告の判定・変換（純粋関数）。
import { ValidationError } from '@/lib/errors'
import { cutText } from '@/lib/text'
import { formatWallClock, parseWallClock, wallClockToInstant } from '@/lib/wallclock'
import { isPostImagePath, isVideoKey } from '@/features/media/media.logic'
import { isScheduleKind, partText } from '@/features/schedule/schedule.logic'
import type { ScheduleDetail } from '@/features/schedule/schedule.types'
import { watchUrl } from '@/features/youtube/youtube.logic'
import type { MovableVideo, PostInput, PostSource, PostStatus, YouTubeVideo } from './posts.types'

/** YouTube の URL から動画 ID を取り出す。YouTube の URL でなければ null */
export function extractYouTubeId(url: string): string | null {
  let parsed: URL
  try {
    parsed = new URL(url.trim())
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
  const host = parsed.hostname.replace(/^(www|m|music)\./, '')
  const valid = (id: string | null | undefined) => (id && /^[A-Za-z0-9_-]{6,20}$/.test(id) ? id : null)
  if (host === 'youtu.be') return valid(parsed.pathname.split('/')[1])
  if (host !== 'youtube.com' && host !== 'youtube-nocookie.com') return null
  if (parsed.pathname === '/watch') return valid(parsed.searchParams.get('v'))
  const m = /^\/(?:shorts|live|embed|v)\/([^/?#]+)/.exec(parsed.pathname)
  return m ? valid(m[1]) : null
}

/** YouTube の URL の一覧を、動画 ID の一覧にする（重複と、読めないものは除く） */
export function youtubeIds(urls: string[]): string[] {
  return [...new Set(urls.map(extractYouTubeId).filter((id): id is string => id !== null))]
}

/** 動画の URL ごとに、どの報告の何本目か。同じ動画が2つの報告に付いていても、1回だけ出す */
export function videoPlaces(posts: { id: string; title: string; createdAt: Date; videoUrls: string[] }[]): Map<string, MovableVideo> {
  const places = new Map<string, MovableVideo>()
  for (const { id, title, createdAt, videoUrls } of posts) {
    videoUrls.forEach((url, index) => {
      if (!places.has(url)) places.set(url, { url, postId: id, postTitle: title, postDate: createdAt, number: index + 1 })
    })
  }
  return places
}

/** `2026-12` を、その月の作成日時の範囲（本来の時刻）にする。読めなければ null */
export function monthRange(month: string | null | undefined): { from: Date; before: Date } | null {
  if (!month || !/^\d{4}-\d{2}$/.test(month)) return null
  const start = parseWallClock(`${month}-01`)
  if (!start) return null
  const next = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1))
  return { from: wallClockToInstant(start), before: wallClockToInstant(next) }
}

export function monthLabel(month: string): string {
  const [year, m] = month.split('-')
  return `${year}年${Number(m)}月`
}

type RawPostInput = {
  title: unknown
  content: unknown
  youtubeUrls: unknown
  videoUrls: unknown
  images: unknown
  participantIds: unknown
  status: unknown
  sourceKind?: unknown
  sourceId?: unknown
}

type MediaRules = {
  /** 写真として受け付ける URL の先頭（保存先の公開 URL） */
  imageBase: string
  /** 動画として受け付ける URL の先頭 */
  videoBase: string
  /** 編集前から付いていた URL（保存先を移した古いものでも、そのまま残せるようにする） */
  existing?: string[]
}

const strings = (value: unknown): string[] =>
  (Array.isArray(value) ? value : []).filter((v): v is string => typeof v === 'string').map((v) => v.trim()).filter(Boolean)

const unique = (list: string[]) => [...new Set(list)]

/** 作成・編集フォームの値を検証して、保存する形にする */
export function parsePostInput(raw: RawPostInput, rules: MediaRules): PostInput {
  const title = typeof raw.title === 'string' ? raw.title.trim() : ''
  if (!title) throw new ValidationError('タイトルを入力してください')
  if (title.length > 100) throw new ValidationError('タイトルは100文字以内で入力してください')
  const content = typeof raw.content === 'string' ? raw.content.replace(/\r\n/g, '\n').trim() : ''
  if (content.length > 20000) throw new ValidationError('本文が長すぎます（2万文字まで）')

  const youtubeUrls = unique(strings(raw.youtubeUrls))
  for (const url of youtubeUrls) {
    if (!extractYouTubeId(url)) throw new ValidationError(`YouTube の URL として読めません: ${url.slice(0, 80)}`)
  }

  // すでに付いているもの（以前の形式の名前を含む）はそのまま通す。
  // 新しく付けるものは、このサイトの保存先に、サーバーが付けた名前で置かれたものだけ
  // （「?1」を足した別名や、ほかの人のアイコンを登録させない。登録できると、報告を消すときに実物まで消えてしまう）
  const existing = new Set(rules.existing ?? [])
  const pathUnder = (url: string, base: string) => {
    const prefix = base.replace(/\/$/, '') + '/'
    return base !== '' && url.startsWith(prefix) ? url.slice(prefix.length) : null
  }
  const images = unique(strings(raw.images))
  if (images.some((url) => !existing.has(url) && !isPostImagePath(pathUnder(url, rules.imageBase)))) throw new ValidationError('写真の URL が正しくありません。アップロードし直してください')
  const videoUrls = unique(strings(raw.videoUrls))
  if (videoUrls.some((url) => !existing.has(url) && !isVideoKey(pathUnder(url, rules.videoBase)))) throw new ValidationError('動画の URL が正しくありません。アップロードし直してください')
  if (images.length > 60) throw new ValidationError('写真は60枚までです')
  if (videoUrls.length > 20) throw new ValidationError('動画は20本までです')

  // 知らない値は下書きにする（意図せず公開してお知らせメールを送らないため）
  const status: PostStatus = raw.status === 'published' ? 'published' : 'draft'
  const source: PostSource | null =
    isScheduleKind(raw.sourceKind) && typeof raw.sourceId === 'string' && raw.sourceId ? { kind: raw.sourceKind, id: raw.sourceId } : null

  return { title, content, youtubeUrls, videoUrls, images, participantIds: unique(strings(raw.participantIds)), status, source }
}

/**
 * 開催した予定から、活動報告の下書きを組み立てる。そのまま公開できる内容にする。
 * 参加した人は、本文の下の「参加メンバー」に出るので、本文には書かない。予定の内容（集合時間や持ち物など、開催前の案内）も入れない
 */
export function buildReportDraft(schedule: ScheduleDetail): { title: string; content: string; participantIds: string[] } {
  const going = schedule.attendees.filter((a) => a.status === 'yes')
  const lines: string[] = []
  if (schedule.date) lines.push(`日時: ${formatWallClock(schedule.date, 'full')}`)
  if (schedule.location) lines.push(`場所: ${schedule.location}`)
  for (const [index, song] of schedule.songs.entries()) {
    const parts = song.parts.filter((p) => p.player).map(partText)
    lines.push(`課題曲${index + 1}: ${song.title}${parts.length ? `（${parts.join(' / ')}）` : ''}`)
  }
  const day = schedule.date ? `${formatWallClock(schedule.date, 'shortDate').replace(/\(.\)$/, '')} ` : ''
  return {
    title: cutText(`${day}${schedule.title} 活動報告`, 100),
    content: lines.join('\n'),
    participantIds: going.map((a) => a.user.id),
  }
}

/** 公開中の報告を先にする。その中の順は変えない */
export const publishedFirst = <T extends { status: string }>(posts: T[]): T[] => [...posts.filter(({ status }) => status === 'published'), ...posts.filter(({ status }) => status !== 'published')]

/** サムネの付いていない動画。新しい報告から、報告の中の順に並べる。下書きの動画は、公開してから付ける。写真を取ってあれば、元の動画は渡さない（読み直さずに付ける） */
export function videosWithoutThumbnail(videos: YouTubeVideo[]): (MovableVideo & { id: string; original: string | null })[] {
  return videos
    .flatMap(({ id, post, hasPhotos, hasThumbnail, condition, sourceUrl }) =>
      post?.published && !hasThumbnail && condition.state !== 'missing' && condition.state !== 'other-channel'
        ? { id, url: watchUrl(id), original: hasPhotos ? null : sourceUrl, postId: post.id, postTitle: post.title, postDate: post.date, number: post.number }
        : []
    )
    .sort((a, b) => b.postDate.getTime() - a.postDate.getTime() || a.number - b.number)
}

/**
 * サムネをまとめて付けている途中で、YouTube の上限に当たったときの知らせ。
 * ほかにも付けていない動画があれば、画面を閉じてよいとは書かない（写真を取っていない動画は、毎日の処理では付かないことがある）
 * @param later 写真を取り終えて、毎日の処理が付ける動画の数
 * @param rest 付けていない動画の数（later も含む）
 */
export function limitNotice(later: number, rest: number): string | null {
  if (later === 0) return null
  return later === rest ? `残りの${later}本は、毎日 朝4時ごろに自動で付きます。この画面は閉じてかまいません。` : `写真を取った${later}本は、毎日 朝4時ごろに自動で付きます。`
}

/** 部のチャットなどに貼る文面 */
export function buildPostCopyText(post: { title: string; content: string; youtubeUrls: string[] }, postUrl: string): string {
  const lines = [`【${post.title}】`]
  // 前の報告には、行の頭に見出しの記号（#）が入っている。チャットに貼ると、そのまま出てしまう
  if (post.content) lines.push('', post.content.replace(/^#+[ \u3000]+/gm, ''))
  if (post.youtubeUrls.length > 0) {
    lines.push('', '【軽音動画】', ...post.youtubeUrls.map((url, i) => `${i + 1}. ${url}`))
  }
  lines.push('', '【大阪軽音部Webサイト】', postUrl)
  return lines.join('\n')
}

/**
 * URL を、写真の保存先のものと動画の保存先のものに分ける。どちらでもない URL（外部のもの）は捨てる。
 * 保存先が未設定（空文字）のときは、何も一致させない。
 */
export function splitMediaByStore(urls: string[], stores: { imageBase: string; videoBase: string }): { images: string[]; videos: string[] } {
  const under = (url: string, base: string) => base !== '' && url.startsWith(`${base}/`)
  return {
    images: urls.filter((url) => under(url, stores.imageBase)),
    videos: urls.filter((url) => under(url, stores.videoBase) && !under(url, stores.imageBase)),
  }
}
