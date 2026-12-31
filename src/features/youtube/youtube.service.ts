// YouTube の限定公開に動画を置くユースケース（上げる・題名をそろえる・消す）。つなぐ・切るは youtube-connection.service.ts。
// どの活動報告に付いているかは、活動報告の側（posts.service.ts）が確かめてから呼ぶ。
import { NotReadyError, ValidationError, YouTubeLimitError } from '@/lib/errors'
import { assertAdmin } from '@/lib/authorize'
import { log } from '@/lib/logging/logger'
import { siteBaseUrl } from '@/lib/notifications'
import type { Actor } from '@/lib/session'
import {
  YouTubeDisconnectedError,
  deleteVideo,
  getOwnChannel,
  getUploadState,
  getVideos,
  listRecentUploads,
  startUpload,
  updateVideoText,
  uploadEndpoints,
  type LongUploads,
  type RemoteVideo,
  type UploadState,
} from '@/lib/youtube-api'
import { connectionInfo, withYouTube } from './youtube-connection.service'
import { UPLOAD_NOT_FINISHED, cleanTitle, fileProblem, isLongVideo, isSiteUpload, isUploadUrl, isVideoId, longVideoProblem, parseDuration, siteVideoCondition, uploadType, uploadedVideoState, videoCondition, videoText, videoTitle, watchUrl } from './youtube.logic'
import { forgetVideo } from './thumbnail/thumbnail.service'
import { addVideoRecord, findVideoRecords, listVideoRecords, setVideoText } from './youtube.repository'
import type { VideoOverview } from './youtube.types'

// ---------- 上げる ----------

/**
 * 動画1本ぶんの受け口を YouTube に作る（管理者）。返した URL へ、ブラウザが直接送る
 * @param file seconds は動画の長さ。ブラウザで読めなければ null
 */
export async function startYouTubeUpload(actor: Actor, file: { name: unknown; size: unknown; type: unknown; seconds: unknown }, origin: string): Promise<{ uploadUrl: string }> {
  assertAdmin(actor)
  const problem = fileProblem(file.size)
  if (problem) throw new ValidationError(problem)
  // 題名は、活動報告を保存したときに、報告の題名に直る
  const title = cleanTitle(typeof file.name === 'string' ? file.name.replace(/\.\w{1,5}$/, '') : '')
  return withYouTube(async (token) => {
    // 送り終えてから YouTube に消されるので、送る前に止める
    const longUploads = isLongVideo(file.seconds) ? ((await getOwnChannel(token))?.longUploads ?? 'allowed') : 'allowed'
    const problem = longVideoProblem(longUploads)
    if (problem) throw new ValidationError(longUploads === 'eligible' ? `${problem}確認の画面は「動画の管理」から開けます。` : problem)
    return { uploadUrl: await startUpload(token, { text: videoText(title, null), size: file.size as number, type: uploadType(file.type), origin }) }
  })
}

/** 送りかけの動画が、どこまで届いているか（管理者） */
export async function checkYouTubeUpload(actor: Actor, uploadUrl: unknown, size: unknown): Promise<UploadState> {
  assertAdmin(actor)
  if (!isUploadUrl(uploadUrl, uploadEndpoints()) || fileProblem(size)) throw new ValidationError('動画の指定が正しくありません')
  return getUploadState(uploadUrl, size as number)
}

/**
 * 送り終えた動画を記録する（管理者）。記録した動画は、報告から外したときに YouTube からも消える。
 * つないだチャンネルに、このサイトから上げたものだけを受け付ける
 */
export async function registerYouTubeVideo(actor: Actor, id: unknown, now: Date): Promise<{ url: string }> {
  assertAdmin(actor)
  if (!isVideoId(id)) throw new ValidationError('動画の指定が正しくありません')
  await withYouTube(async (token, { channelId }) => {
    const [video] = await getVideos(token, [id])
    // 上げた直後は、まだ見つからないことや、目印のタグが付いていない形で返ることがある。一時的な失敗として返し、画面にやり直させる
    const state = video ? uploadedVideoState(video, channelId, now) : 'wait'
    if (!video || state !== 'ours') {
      // 何が足りなかったかを残す（YouTube が、上げた直後にどう返すかは、本番でしか分からない）
      log.warn('youtube.notRegistered', { userId: actor.id, videoId: id, state, found: Boolean(video), sameChannel: video?.channelId === channelId, tags: video?.tags.length ?? 0, publishedAt: video?.publishedAt ?? null })
      throw state === 'foreign' ? new ValidationError('このサイトから上げた動画ではありません') : new NotReadyError(UPLOAD_NOT_FINISHED)
    }
    await addVideoRecord({ id, channelId, title: video.title, createdById: actor.id })
  })
  log.info('youtube.uploaded', { userId: actor.id, videoId: id })
  return { url: watchUrl(id) }
}

// ---------- 見る・そろえる・消す ----------

/** 渡した ID のうち、このサイトから上げた動画 */
export async function pickSiteVideos(ids: string[]): Promise<Set<string>> {
  return new Set((await findVideoRecords(ids)).map((video) => video.id))
}

/** チャンネルにあるのに記録の無い動画を、記録に足す（送り終えた直後に画面を閉じた場合など） */
async function adoptLostVideos(token: string, { channelId, uploadsPlaylistId }: { channelId: string; uploadsPlaylistId: string }, known: Set<string>): Promise<boolean> {
  const unknown = (await listRecentUploads(token, uploadsPlaylistId)).filter((id) => !known.has(id))
  if (unknown.length === 0) return false
  const lost = (await getVideos(token, unknown)).filter((video) => isSiteUpload(video, channelId))
  for (const { id, title, publishedAt } of lost) {
    await addVideoRecord({ id, channelId, title, createdById: null, ...(publishedAt ? { createdAt: new Date(publishedAt) } : {}) })
  }
  return lost.length > 0
}

/** このサイトから上げた動画の一覧と、いまの状態（管理者） */
export async function getVideoOverview(actor: Actor): Promise<VideoOverview> {
  assertAdmin(actor)
  let records = await listVideoRecords()
  let remote: Map<string, RemoteVideo> | null = null
  let problem: string | null = null
  let longUploads: LongUploads = 'allowed'
  try {
    remote = await withYouTube(async (token, { channelId }) => {
      const channel = await getOwnChannel(token)
      longUploads = channel?.longUploads ?? 'allowed'
      const uploadsPlaylistId = channel?.uploadsPlaylistId
      if (uploadsPlaylistId && (await adoptLostVideos(token, { channelId, uploadsPlaylistId }, new Set(records.map((video) => video.id))))) records = await listVideoRecords()
      return new Map((await getVideos(token, records.map((video) => video.id))).map((video) => [video.id, video]))
    })
  } catch (err) {
    // YouTube の不調で、画面ごと開けなくならないようにする
    if (!(err instanceof ValidationError)) log.error('youtube.overview', err, { userId: actor.id })
    if (err instanceof YouTubeLimitError) problem = 'YouTube の上限で、いまは動画の状態を確かめられません。'
    else problem = err instanceof ValidationError ? err.message : 'YouTube から動画の状態を取得できませんでした。時間をおいて開き直してください。'
  }
  const connection = await connectionInfo()
  const videos = records.map(({ id, title, createdAt, channelId, sourceUrl, photoUrls, thumbnail }) => {
    const video = remote?.get(id)
    return {
      id,
      title,
      createdAt,
      sourceUrl,
      hasPhotos: photoUrls.length > 0,
      hasThumbnail: thumbnail !== null,
      duration: video ? parseDuration(video.duration) : null,
      // 状態を取れなくても、前につないでいたチャンネルの動画は、記録で分かる
      condition: !connection || (!remote && channelId === connection.channelId) ? ({ state: 'unknown' } as const) : siteVideoCondition({ channelId }, video, connection.channelId),
    }
  })
  return { connection, longUploads, videos, problem: connection ? problem : null }
}

/**
 * 活動報告に付いた動画の題名と説明を、報告に合わせる。このサイトから上げた動画だけを変える。
 * 1本の失敗（YouTube 側で消されているなど）で残りを止めない
 */
export async function syncVideoTexts(ids: string[], post: { title: string; path: string }): Promise<void> {
  const records = new Map((await findVideoRecords(ids)).map((video) => [video.id, video]))
  const own = ids.filter((id) => records.has(id))
  const link = `${siteBaseUrl()}${post.path}`
  const changed = own
    .map((id, index) => ({ record: records.get(id)!, title: videoTitle(post.title, index, own.length) }))
    .filter(({ record, title }) => record.title !== title || record.link !== link)
  if (changed.length === 0) return
  await withYouTube(async (token, { channelId }) => {
    for (const { record, title } of changed) {
      if (record.channelId !== channelId) continue
      try {
        await updateVideoText(token, record.id, videoText(title, link))
        await setVideoText(record.id, title, link)
      } catch (err) {
        if (err instanceof YouTubeDisconnectedError) throw err
        log.error('youtube.updateText', err, { videoId: record.id })
      }
    }
  })
}

/**
 * 使わなくなった動画を、YouTube から消す。このサイトから上げた動画だけを消し、ほかのものには触らない。
 * 1本の失敗で残りを止めない。消せなかった動画は「動画の管理」に残る
 * @param isUnused どこにも使われていないかを確かめる。消す直前に1本ずつ呼ぶ（待っている間に、別の報告に付けられることがあるため）
 * @returns 保存先に残っている、消した動画の元の動画の URL
 */
export async function removeSiteVideos(ids: string[], isUnused: (id: string) => Promise<boolean>): Promise<string[]> {
  const records = await findVideoRecords(ids)
  if (records.length === 0) return []
  const originals: string[] = []
  await withYouTube(async (token, { channelId }) => {
    for (const record of records) {
      if (record.channelId !== channelId) continue
      try {
        if (!(await isUnused(record.id))) continue
        await deleteVideo(token, record.id)
        await forgetVideo(record.id)
        if (record.sourceUrl) originals.push(record.sourceUrl)
      } catch (err) {
        if (err instanceof YouTubeDisconnectedError) throw err
        log.error('youtube.remove', err, { videoId: record.id })
      }
    }
  })
  return originals
}

/**
 * 「動画の管理」から1本消す（管理者）。消せなければ理由を返す
 * @returns 消したら true。もう消えていたら false
 * @param assertUnused どこかに使われていたら例外を投げる。消す直前に呼ぶ（待っている間に、報告に付けられることがあるため）
 * @param forgetOnly 一覧から外すだけにする（もう YouTube に無い動画）。確かめて、まだあれば何もせずに断る
 */
export async function deleteSiteVideo(actor: Actor, id: string, assertUnused: () => Promise<void>, forgetOnly: boolean): Promise<boolean> {
  assertAdmin(actor)
  const [record] = await findVideoRecords([id])
  // もう消えている（前に押したときの返事が届かなかった、ほかの人が消したなど）。画面を最新にすれば、一覧から消える
  if (!record) return false
  await withYouTube(async (token, { channelId }) => {
    if (record.channelId !== channelId) throw new ValidationError('別のチャンネルの動画です。そのチャンネルにつなぎ直してから消してください。')
    await assertUnused()
    if (!forgetOnly) await deleteVideo(token, id)
    else if (videoCondition((await getVideos(token, [id]))[0]).state !== 'missing') throw new ValidationError('YouTube にまだある動画でした。ページを開き直してください。')
    await forgetVideo(id)
  })
  log.info(forgetOnly ? 'youtube.forgotten' : 'youtube.deleted', { userId: actor.id, videoId: id })
  return true
}
