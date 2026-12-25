// 活動報告に付いている、保存済みの動画を軽くするユースケース。
import { ValidationError } from '@/lib/errors'
import { assertAdmin } from '@/lib/authorize'
import type { Actor } from '@/lib/session'
import { listHeavyVideos, setLightVideo } from '@/features/media/media.service'
import { filterUnusedMedia, findPostsWithVideos } from './posts.repository'
import type { PostVideo } from './posts.types'

/** 軽くしたほうがよい動画の一覧（管理者）。新しい報告の動画から並べる */
export async function listPostVideosToLighten(actor: Actor): Promise<{ videos: PostVideo[]; total: number }> {
  assertAdmin(actor)
  const posts = await findPostsWithVideos()
  // 同じ動画が2つの報告に付いていても、1回だけ出す
  const places = new Map<string, Omit<PostVideo, 'url' | 'bytes'>>()
  for (const post of posts) {
    post.videoUrls.forEach((url, index) => {
      if (!places.has(url)) places.set(url, { postId: post.id, postTitle: post.title, postDate: post.createdAt, number: index + 1 })
    })
  }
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
  if (unused.includes(url)) throw new ValidationError('この動画は、どの活動報告にも付いていません。画面を読み込み直してください。')
  if (!unused.includes(lightUrl)) throw new ValidationError('動画の指定が正しくありません')
  await setLightVideo(actor, url, lightUrl)
}
