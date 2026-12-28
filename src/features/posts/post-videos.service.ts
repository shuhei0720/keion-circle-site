// 「動画の管理」のユースケース（YouTube に上げた動画の一覧と削除、サイトに保存した動画を軽くする）。
import { ValidationError } from '@/lib/errors'
import { assertAdmin } from '@/lib/authorize'
import type { Actor } from '@/lib/session'
import { listHeavyVideos, removeVideos, setLightVideo } from '@/features/media/media.service'
import { findMoves } from '@/features/youtube/youtube-move.service'
import { moveStage } from '@/features/youtube/youtube.logic'
import { deleteSiteVideo, getVideoOverview } from '@/features/youtube/youtube.service'
import type { VideoOverview } from '@/features/youtube/youtube.types'
import { publishedFirst, videoPlaces, youtubeIds } from './posts.logic'
import { filterUnusedMedia, filterUnusedYouTubeIds, findPostsWithVideos, findPostsWithYouTube } from './posts.repository'
import type { PostVideo, YouTubeVideo } from './posts.types'

/** YouTube に上げた動画と、付いている活動報告（管理者） */
export async function listYouTubeVideos(actor: Actor, now: Date): Promise<Omit<VideoOverview, 'videos'> & { videos: YouTubeVideo[] }> {
  assertAdmin(actor)
  const overview = await getVideoOverview(actor)
  const [posts, stored] = await Promise.all([findPostsWithYouTube(), findPostsWithVideos()])
  const places = new Map<string, NonNullable<YouTubeVideo['post']>>()
  for (const { id, title, createdAt, youtubeUrls, status } of publishedFirst(posts)) {
    youtubeIds(youtubeUrls).forEach((videoId, index) => {
      if (!places.has(videoId)) places.set(videoId, { id, title, date: createdAt, number: index + 1, published: status === 'published' })
    })
  }
  const using = (url: string | null) => stored.find((post) => url !== null && post.videoUrls.includes(url))
  return {
    ...overview,
    videos: overview.videos.map((video) => {
      const post = places.get(video.id) ?? null
      const original = using(video.sourceUrl)
      const move = moveStage(video, { original: original !== undefined, copy: post !== null }, now)
      return { ...video, post, replaces: original ? { id: original.id, title: original.title } : null, move }
    }),
  }
}

/** どの活動報告にも付いていない動画を、YouTube から消す（管理者） */
export async function deleteUnusedYouTubeVideo(actor: Actor, id: string, forgetOnly = false): Promise<void> {
  assertAdmin(actor)
  const assertUnused = async () => {
    if ((await filterUnusedYouTubeIds([id])).length === 0) throw new ValidationError('活動報告に付いている動画です。報告の編集画面で外すと、YouTube からも消えます。')
  }
  // YouTube から消したあとに調べると、その間に報告が入れ替わっていたときに、両方とも消してしまう。先に調べておく
  const originals = await filterUnusedMedia((await findMoves()).filter((video) => video.id === id).map((video) => video.sourceUrl))
  const deleted = await deleteSiteVideo(actor, id, assertUnused, forgetOnly)
  // もう YouTube に無かった動画（ほかの人が先に一覧から外したときも）なら、元の動画が最後の1つなので残す
  if (deleted && !forgetOnly) await removeVideos(originals)
}

/** 軽くしたほうがよい動画の一覧（管理者）。新しい報告の動画から並べる */
export async function listPostVideosToLighten(actor: Actor): Promise<{ videos: PostVideo[]; total: number }> {
  assertAdmin(actor)
  const places = videoPlaces(await findPostsWithVideos())
  const heavy = await listHeavyVideos(actor, [...places.keys()])
  return { videos: heavy.map((video) => ({ ...video, ...places.get(video.url)! })), total: places.size }
}

/**
 * 送り終えた軽い動画を、活動報告の動画の再生用として登録する（管理者）。
 * 元の動画が報告で使われていること、軽い動画がどの報告にも使われていないことを確かめる
 * （ほかの報告の動画を指定すると、あとで片方の報告を消したときに、一緒に消えてしまうため）。
 */
export async function registerLightVideo(actor: Actor, url: unknown, lightUrl: unknown): Promise<void> {
  assertAdmin(actor)
  if (typeof url !== 'string' || typeof lightUrl !== 'string') throw new ValidationError('動画の指定が正しくありません')
  const unused = await filterUnusedMedia([url, lightUrl])
  if (unused.includes(url)) throw new ValidationError('この動画はどの活動報告にも付いていません。ページを読み込み直してください。')
  if (!unused.includes(lightUrl)) throw new ValidationError('動画の指定が正しくありません')
  await setLightVideo(actor, url, lightUrl)
}
