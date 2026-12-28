// 活動報告の動画を、サイトの保存先から YouTube へ移すユースケース（送る・入れ替える・元の動画を消す）。
import { ValidationError } from '@/lib/errors'
import { assertAdmin } from '@/lib/authorize'
import { isPreviewSite } from '@/lib/deployment'
import { log } from '@/lib/logging/logger'
import { siteBaseUrl } from '@/lib/notifications'
import { claimOnce } from '@/lib/rate-limit'
import type { Actor } from '@/lib/session'
import { dayKey, instantToWallClock } from '@/lib/wallclock'
import { filterMissingVideos, findStoredVideo, removeVideos } from '@/features/media/media.service'
import { listVideoPhotos } from '@/features/youtube/thumbnail/thumbnail.service'
import { cleanTitle, isSettling, isTrouble, isVideoId, videoTitle, watchUrl } from '@/features/youtube/youtube.logic'
import { assertMovable, findMoves, forgetOriginals, moveConditions, moveToYouTube } from '@/features/youtube/youtube-move.service'
import type { MoveStep, MovedVideo } from '@/features/youtube/youtube.types'
import { extractYouTubeId, videoPlaces, youtubeIds } from './posts.logic'
import { filterUnusedMedia, filterUnusedYouTubeIds, findPostsWithAnyVideos, findPostsWithVideos, replacePostVideos } from './posts.repository'
import { syncPostVideos } from './posts.service'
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
  const title = videoTitle(post.title, post.videoUrls.indexOf(url), post.videoUrls.length)
  // 下書きの題名は、YouTube に出さない
  const text = post.status === 'published' ? { title, link: `${siteBaseUrl()}/posts/${post.id}` } : { title: cleanTitle(''), link: null }
  return moveToYouTube(actor, video, { text, uploadUrl: uploadUrl ?? null, isUnused: async (id) => (await filterUnusedYouTubeIds([id])).length > 0 })
}

/**
 * 移した動画の状態に、報告を合わせる。YouTube で再生できるようになった動画は入れ替え、
 * 入れ替えたあとで再生できなくなった動画（あとから権利の理由で止められたなど）は、残っている元の動画に戻す。
 * @returns changed: 入れ替えた・戻した数。waiting: 入れ替わるのを待っている数
 */
async function switchMovedVideos(now: Date): Promise<{ changed: number; waiting: number }> {
  const moves = await findMoves()
  if (moves.length === 0) return { changed: 0, waiting: 0 }
  const conditions = await moveConditions(moves)
  const find = (match: (video: MovedVideo) => boolean) => moves.filter(match).map((video) => ({ ...video, condition: conditions.get(video.id)! }))
  let changed = 0
  let waiting = 0
  for (const post of await findPostsWithAnyVideos()) {
    const stored = find(({ sourceUrl }) => post.videoUrls.includes(sourceUrl))
    const pending = stored.filter(({ condition, createdAt }) => isSettling(condition, createdAt, now))
    const ready = stored.filter(({ condition }) => condition.state === 'ready')
    // 先に終わったものから入れると、報告の中の順番が変わる。処理中のものが無くなるまで待つ
    const incoming = new Map(pending.length > 0 ? [] : ready.map(({ id, sourceUrl }) => [sourceUrl, watchUrl(id)]))
    const attached = new Set(youtubeIds(post.youtubeUrls))
    const stopped = find(({ id }) => attached.has(id)).filter(({ condition }) => isTrouble(condition))
    // 元の動画がもう無ければ、戻さない。YouTube の動画が最後の1つで、設定を直せばまた再生できることがある
    const missing = await filterMissingVideos(stopped.map((video) => video.sourceUrl))
    if (missing.length > 0) await forgetOriginals(missing)
    const broken = stopped.filter(({ sourceUrl }) => !missing.includes(sourceUrl))
    const count = incoming.size + broken.length
    const returned = new Map(post.youtubeUrls.flatMap((url) => broken.filter(({ id }) => id === extractYouTubeId(url)).map(({ sourceUrl }) => [url, sourceUrl])))
    const videos = {
      videoUrls: [...post.videoUrls.filter((url) => !incoming.has(url)), ...broken.map((video) => video.sourceUrl).filter((url) => !post.videoUrls.includes(url))],
      youtubeUrls: [...post.youtubeUrls.filter((url) => !returned.has(url)), ...post.videoUrls.flatMap((url) => incoming.get(url) ?? [])],
    }
    const done = count > 0 && (await replacePostVideos(post, videos, new Map([...incoming, ...returned])))
    if (done) {
      changed += count
      // 送ったあとに報告の題名が変わっていることがある。合わせられなくても、入れ替えは成功のままにする
      await syncPostVideos(post.id).catch((err) => log.error('post.syncMovedVideos', err, { postId: post.id }))
    }
    waiting += pending.length + (done && pending.length === 0 ? 0 : ready.length)
  }
  if (changed > 0) log.info('post.videosSwitched', { changed, waiting })
  return { changed, waiting }
}

/** 「動画の管理」を開いている間に呼ぶ（管理者） */
export async function switchMovedVideosAsAdmin(actor: Actor, now: Date): Promise<{ changed: number; waiting: number }> {
  assertAdmin(actor)
  assertMovable()
  return switchMovedVideos(now)
}

/** 毎日1回、画面を閉じたあとに処理が終わった動画を入れ替える・止められた動画を元に戻す。何度呼ばれても、動くのは1日1回だけ */
export async function switchMovedVideosDaily(now: Date): Promise<void> {
  if (isPreviewSite() || (await findMoves()).length === 0) return
  if (await claimOnce(`youtube-switch:${dayKey(instantToWallClock(now))}`, now)) await switchMovedVideos(now)
}

/**
 * 入れ替えが済んだ動画の、元の動画を保存先から消す（管理者）。
 * YouTube で再生できることと、サムネ用の写真を取り終わっていること（元の動画から取るのがいちばんきれい）を確かめてから消す
 * @param ids 画面に出していた動画。画面を開いたあとに入れ替わった動画まで、確かめずに消さないため
 */
export async function deleteMovedOriginals(actor: Actor, ids: unknown): Promise<void> {
  assertAdmin(actor)
  assertMovable()
  const shown = await listVideoPhotos(Array.isArray(ids) ? ids.filter(isVideoId) : [])
  const photographed = new Set(shown.filter(({ photoUrls }) => photoUrls.length > 0).map(({ id }) => id))
  const moves = (await findMoves()).filter((video) => photographed.has(video.id))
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
