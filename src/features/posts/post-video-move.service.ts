// 活動報告の動画を、サイトの保存先から YouTube へ移すユースケース（送る・入れ替える・元の動画を消す）。
import { ValidationError } from '@/lib/errors'
import { assertAdmin } from '@/lib/authorize'
import { isPreviewSite } from '@/lib/deployment'
import { log } from '@/lib/logging/logger'
import { siteBaseUrl } from '@/lib/notifications'
import { claimOnce } from '@/lib/rate-limit'
import type { Actor } from '@/lib/session'
import { dayKey, instantToWallClock } from '@/lib/wallclock'
import { findStoredVideo, removeVideos } from '@/features/media/media.service'
import { cleanTitle, isSettling, videoTitle, watchUrl } from '@/features/youtube/youtube.logic'
import { assertMovable, findMoves, forgetOriginals, moveConditions, moveToYouTube } from '@/features/youtube/youtube-move.service'
import { pickSiteVideos } from '@/features/youtube/youtube.service'
import type { MoveStep } from '@/features/youtube/youtube.types'
import { videoPlaces, youtubeIds } from './posts.logic'
import { filterUnusedMedia, filterUnusedYouTubeIds, findPostsWithVideos, replaceVideosWithYouTube } from './posts.repository'
import type { MovableVideo } from './posts.types'

/** まだ移していない動画（管理者）。新しい報告の動画から並べる */
export async function listMovableVideos(actor: Actor): Promise<MovableVideo[]> {
  assertAdmin(actor)
  const places = videoPlaces(await findPostsWithVideos())
  const moved = new Set((await findMoves([...places.keys()])).map((video) => video.sourceUrl))
  return [...places.values()].filter((video) => !moved.has(video.url))
}

/** 活動報告の動画を、YouTube へ少し送る（管理者）。終わるまで、画面が繰り返し呼ぶ。報告の動画は、まだ変えない */
export async function movePostVideo(actor: Actor, url: unknown, uploadUrl: unknown): Promise<MoveStep> {
  assertAdmin(actor)
  assertMovable()
  if (typeof url !== 'string') throw new ValidationError('動画の指定が正しくありません')
  // 応答が届かずにやり直された場合は、1回目で済んでいる
  if ((await findMoves([url])).length > 0) return { state: 'done' }
  const post = (await findPostsWithVideos()).find(({ videoUrls }) => videoUrls.includes(url))
  if (!post) throw new ValidationError('この動画はどの活動報告にも付いていません。ページを読み込み直してください。')
  const video = await findStoredVideo(actor, url)
  if (!video) throw new ValidationError('元の動画が保存先に見つかりませんでした。')
  // 入れ替えたあとに、報告に合わせて付ける題名と同じにする（syncVideoTexts）
  const attached = await pickSiteVideos(youtubeIds(post.youtubeUrls))
  const title = videoTitle(post.title, attached.size + post.videoUrls.indexOf(url), attached.size + post.videoUrls.length)
  // 下書きの題名は、YouTube に出さない
  const text = post.status === 'published' ? { title, link: `${siteBaseUrl()}/posts/${post.id}` } : { title: cleanTitle(''), link: null }
  return moveToYouTube(actor, video, text, uploadUrl ?? null)
}

/**
 * YouTube の処理が終わった動画から、報告の動画を入れ替える。止められた動画は、元の動画のまま残す。
 * @returns switched: 入れ替えた数。waiting: 処理が終わるのを待っている数
 */
async function switchMovedVideos(now: Date): Promise<{ switched: number; waiting: number }> {
  const posts = await findPostsWithVideos()
  const moves = new Map((await findMoves(posts.flatMap((post) => post.videoUrls))).map((video) => [video.sourceUrl, video]))
  if (moves.size === 0) return { switched: 0, waiting: 0 }
  const conditions = await moveConditions([...moves.values()])
  let switched = 0
  let waiting = 0
  for (const post of posts) {
    const own = post.videoUrls.flatMap((url) => moves.get(url) ?? [])
    const ready = own.filter(({ id }) => conditions.get(id)!.state === 'ready')
    // 先に終わったものから入れると、報告の中の順番が変わる。処理中のものが無くなるまで待つ
    const settling = own.some(({ id, createdAt }) => isSettling(conditions.get(id)!, createdAt, now))
    const settled = !settling && ready.length > 0 && (await replaceVideosWithYouTube(post, new Map(ready.map(({ id, sourceUrl }) => [sourceUrl, watchUrl(id)]))))
    if (settled) switched += ready.length
    else waiting += own.filter(({ id, createdAt }) => conditions.get(id)!.state === 'ready' || isSettling(conditions.get(id)!, createdAt, now)).length
  }
  if (switched > 0) log.info('post.videosSwitched', { switched, waiting })
  return { switched, waiting }
}

/** 「動画の管理」を開いている間に呼ぶ（管理者） */
export async function switchMovedVideosAsAdmin(actor: Actor, now: Date): Promise<{ switched: number; waiting: number }> {
  assertAdmin(actor)
  assertMovable()
  return switchMovedVideos(now)
}

/** 毎日1回、画面を閉じたあとに処理が終わった動画を入れ替える。何度呼ばれても、動くのは1日1回だけ */
export async function switchMovedVideosDaily(now: Date): Promise<void> {
  if (isPreviewSite() || (await findMoves()).length === 0) return
  if (await claimOnce(`youtube-switch:${dayKey(instantToWallClock(now))}`, now)) await switchMovedVideos(now)
}

/** 入れ替えが済んだ動画の、元の動画を保存先から消す（管理者）。YouTube で再生できることを確かめてから消す */
export async function deleteMovedOriginals(actor: Actor): Promise<void> {
  assertAdmin(actor)
  assertMovable()
  const moves = await findMoves()
  const unusedOriginals = new Set(await filterUnusedMedia(moves.map((video) => video.sourceUrl)))
  const unusedCopies = new Set(await filterUnusedYouTubeIds(moves.map((video) => video.id)))
  const switched = moves.filter(({ id, sourceUrl }) => unusedOriginals.has(sourceUrl) && !unusedCopies.has(id))
  const conditions = switched.length > 0 ? await moveConditions(switched) : new Map()
  const targets = switched.filter(({ id }) => conditions.get(id)?.state === 'ready').map((video) => video.sourceUrl)
  if (targets.length === 0) throw new ValidationError('消せる元の動画はありません。ページを読み込み直してください。')
  const removed = await removeVideos(targets)
  await forgetOriginals(removed)
  log.info('post.originalsDeleted', { userId: actor.id, count: removed.length })
  if (removed.length < targets.length) throw new ValidationError('消せなかった動画があります。もう一度押してください。')
}
