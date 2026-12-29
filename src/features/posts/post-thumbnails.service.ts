// 活動報告に付いた動画のサムネをそろえるユースケース（どの動画に、どの文字と写真を使うか）。
import { NotFoundError, ValidationError, YouTubeLimitError } from '@/lib/errors'
import { assertAdmin } from '@/lib/authorize'
import { isPreviewSite } from '@/lib/deployment'
import { log } from '@/lib/logging/logger'
import { claimOnce } from '@/lib/rate-limit'
import type { Actor } from '@/lib/session'
import { dayKey, formatWallClock, instantToWallClock } from '@/lib/wallclock'
import { KIND_LABEL } from '@/features/schedule/schedule.logic'
import { getScheduleHeadline } from '@/features/schedule/schedule.service'
import { choosePhoto, parsePhotos, thumbnailText } from '@/features/youtube/thumbnail/thumbnail.logic'
import { applyThumbnails, chooseVideoPhoto, listVideoPhotos, previewThumbnail, savePhotos, savePhotosFromYouTube } from '@/features/youtube/thumbnail/thumbnail.service'
import type { ThumbnailText } from '@/features/youtube/thumbnail/thumbnail.types'
import { isVideoId } from '@/features/youtube/youtube.logic'
import { findPostSongs } from './post-songs.repository'
import { extractYouTubeId, publishedFirst, youtubeIds } from './posts.logic'
import { findPostsWithYouTube } from './posts.repository'
import type { PostSource, PostWithYouTube } from './posts.types'

/** 毎日の処理にかける時間。Vercel が止めるまでの時間（/api/cron/backup の maxDuration）に、バックアップなどと一緒に収める */
const DAILY_MS = 45_000

async function scheduleOf(source: PostSource | null) {
  const headline = source && (await getScheduleHeadline(source.kind, source.id))
  if (!headline) return null
  return { kindLabel: KIND_LABEL[source.kind], dateText: headline.date && formatWallClock(headline.date, 'dots') }
}

/** 報告の動画ごとの、帯に入れる文字 */
async function textsOf(post: PostWithYouTube): Promise<{ id: string; text: ThumbnailText }[]> {
  const [schedule, songs] = [await scheduleOf(post.source), await findPostSongs(post.id)]
  const ids = youtubeIds(post.youtubeUrls)
  return ids.map((id, index) => ({
    id,
    text: thumbnailText({ title: post.title, schedule }, { songs: songs.filter(({ videoUrl }) => extractYouTubeId(videoUrl) === id).map(({ title }) => title), index, total: ids.length }),
  }))
}

/**
 * 公開中の報告（新しい順）と、その報告に合わせる動画。
 * 2つの報告に付いた動画は、新しいほうだけに合わせる（両方に合わせると、付け替え続けることになる）
 */
async function findOwners(): Promise<{ post: PostWithYouTube; own: string[] }[]> {
  const seen = new Set<string>()
  const published = (await findPostsWithYouTube()).filter(({ status }) => status === 'published')
  return published.map((post) => {
    const own = youtubeIds(post.youtubeUrls).filter((id) => !seen.has(id))
    own.forEach((id) => seen.add(id))
    return { post, own }
  })
}

const targetsOf = async ({ post, own }: { post: PostWithYouTube; own: string[] }) => (await textsOf(post)).filter(({ id }) => own.includes(id))
const groupOf = ({ post }: { post: PostWithYouTube }) => youtubeIds(post.youtubeUrls)

/** 公開した報告の動画に、サムネを付ける。前と同じ中身なら何もしない。下書きの間は付けない（題名と同じ） */
export async function syncPostThumbnails(postId: string): Promise<void> {
  if (isPreviewSite()) return
  const owner = (await findOwners()).find(({ post }) => post.id === postId)
  if (owner) await applyThumbnails(await targetsOf(owner), groupOf(owner))
}

/** later は、YouTube の上限で付けられなかったとき。写真は保存してあるので、毎日の処理（syncThumbnailsDaily）が付ける */
type Applied = { later: boolean }

/**
 * この動画にサムネを付ける。付けられなければ、例外で知らせる（YouTube の上限のときだけは、later で知らせる）。
 * 同じ報告のほかの動画は、もう付いているものだけをそろえる（この動画の写真を借りていることがある）。まだのものまで試すと、断られ続ける動画を押すたびに頼むことになる
 */
async function applyTo(videoId: string): Promise<Applied> {
  const owner = (await findOwners()).find(({ own }) => own.includes(videoId))
  if (!owner) return { later: false }
  const applied = (await listVideoPhotos(owner.own)).filter(({ thumbnail }) => thumbnail !== null).map(({ id }) => id)
  const targets = await targetsOf(owner)
  try {
    const [failure] = await applyThumbnails(targets.filter(({ id }) => id === videoId), groupOf(owner))
    if (failure) throw new ValidationError(failure.message)
  } catch (err) {
    if (err instanceof YouTubeLimitError) return { later: true }
    throw err
  }
  // この動画には付いた。ほかの動画に付けられなくても、毎日の処理がそろえる
  await applyThumbnails(targets.filter(({ id }) => id !== videoId && applied.includes(id)), groupOf(owner)).catch((err) => logStopped(owner.post.id, err))
  return { later: false }
}

/** 途中で止まったことの記録。接続切れ・上限などは、理由だけを残す */
function logStopped(postId: string, err: unknown): void {
  if (err instanceof ValidationError) log.warn('post.thumbnailsStopped', { postId, reason: err.message })
  else log.error('post.thumbnails', err, { postId })
}

/** 確認用のサイトは、本番の動画を指していることがある */
function assertChangeable(): void {
  if (isPreviewSite()) throw new ValidationError('確認用のサイトでは、サムネを変えられません。本番のサイトで行ってください。')
}

/**
 * 動画から取った写真を受け取り、報告に付いていればサムネを付ける（管理者）
 * @param input.photos ブラウザが取った写真。取れなかったら null（YouTube が作ったコマから取る）
 * @param input.complete 動画の終わりまで見て選んだ写真か
 */
export async function addVideoPhotos(actor: Actor, input: { videoId?: unknown; photos?: unknown; blurred?: unknown; complete?: unknown }, now: Date): Promise<Applied> {
  const { videoId, photos, blurred, complete } = input
  assertAdmin(actor)
  assertChangeable()
  if (!isVideoId(videoId)) throw new ValidationError('動画の指定が正しくありません')
  if (photos !== null && photos !== undefined) await savePhotos(videoId, parsePhotos(photos), { blurred: blurred === true, complete: complete === true })
  else if (!(await savePhotosFromYouTube(videoId, now))) throw new ValidationError('動画から写真を取れませんでした。YouTube の処理に、上げてから6時間ほどかかります。そのあとでやり直してください。')
  return applyTo(videoId)
}

type ThumbnailChoices = {
  post: { id: string; title: string; published: boolean }
  text: ThumbnailText
  /** いま使っている写真。まだ1枚も無ければ null */
  current: string | null
  own: string[]
  /** 同じ報告の、ほかの動画の写真（ピンぼけのものは除く） */
  others: string[]
}

/** 写真を選び直す画面に出すもの（管理者） */
export async function getThumbnailChoices(actor: Actor, videoId: string): Promise<ThumbnailChoices> {
  assertAdmin(actor)
  const posts = publishedFirst(await findPostsWithYouTube())
  const post = posts.find(({ youtubeUrls }) => youtubeIds(youtubeUrls).includes(videoId))
  const text = post && (await textsOf(post)).find(({ id }) => id === videoId)?.text
  if (!post || !text) throw new NotFoundError('活動報告に付いている動画が見つかりませんでした')
  const videos = await listVideoPhotos(youtubeIds(post.youtubeUrls))
  const video = videos.find(({ id }) => id === videoId)
  if (!video) throw new NotFoundError('このサイトから上げた動画ではありません')
  return {
    post: { id: post.id, title: post.title, published: post.status === 'published' },
    text,
    current: choosePhoto(video, videos),
    own: video.photoUrls,
    others: videos.filter(({ id, photoBlurred }) => id !== videoId && !photoBlurred).flatMap(({ photoUrls }) => photoUrls),
  }
}

/** サムネの写真を選び直す（管理者）。同じ報告の動画から取った写真だけを受け付ける */
export async function chooseThumbnailPhoto(actor: Actor, videoId: string, photoUrl: string): Promise<Applied> {
  const { own, others } = await getThumbnailChoices(actor, videoId)
  assertChangeable()
  if (![...own, ...others].includes(photoUrl)) throw new ValidationError('この写真はもうありません。ページを読み込み直してください。')
  await chooseVideoPhoto(videoId, photoUrl)
  log.info('post.thumbnailChosen', { userId: actor.id, videoId })
  return applyTo(videoId)
}

/** いまのサムネの画像（管理者）。YouTube の画像は、付け替えてもしばらく前のものが出るので、こちらで作って見せる */
export async function getThumbnailImage(actor: Actor, videoId: string): Promise<Uint8Array<ArrayBuffer>> {
  const { current, text } = await getThumbnailChoices(actor, videoId)
  const image = await previewThumbnail(current, text)
  if (!image) throw new NotFoundError('サムネ用の写真がまだありません')
  return image
}

/**
 * 毎日1回、付いていないサムネ・中身が変わったサムネをそろえる（YouTube の不調や1日の上限で付かなかった分、予定の日時が変わった分）。
 * 何度呼ばれても、動くのは1日1回だけ。時間内に終わらない分は、次の日に回す。
 * 元の動画が残っている動画は、YouTube のコマで済ませない（「動画の管理」で、元の動画からきれいな写真を取れる）
 */
export async function syncThumbnailsDaily(now: Date, limitMs = DAILY_MS): Promise<void> {
  if (isPreviewSite() || !(await claimOnce(`youtube-thumbnails:${dayKey(instantToWallClock(now))}`, now))) return
  const startedAt = Date.now()
  const inTime = () => Date.now() - startedAt < limitMs
  for (const owner of await findOwners()) {
    if (!inTime()) return
    try {
      for (const { id, photoUrls, sourceUrl } of await listVideoPhotos(owner.own)) {
        if (!inTime()) return
        if (photoUrls.length === 0 && sourceUrl === null) await savePhotosFromYouTube(id, now).catch((err) => log.error('youtube.stills', err, { videoId: id }))
      }
      await applyThumbnails(await targetsOf(owner), groupOf(owner), inTime)
    } catch (err) {
      logStopped(owner.post.id, err)
      // 接続切れ・1日の上限などは、ほかの報告でも同じになる
      if (err instanceof ValidationError) return
    }
  }
}
