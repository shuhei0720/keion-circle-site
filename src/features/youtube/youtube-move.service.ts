// サイトの保存先にある動画を、サーバーから YouTube へ送るユースケース。
// どの活動報告の動画か・報告の動画の入れ替えは、活動報告の側（post-video-move.service.ts）が受け持つ。
import { ValidationError } from '@/lib/errors'
import { assertAdmin } from '@/lib/authorize'
import { isPreviewSite } from '@/lib/deployment'
import { log } from '@/lib/logging/logger'
import type { Actor } from '@/lib/session'
import { YouTubeApiError, deleteVideo, getUploadState, getVideos, sendChunk, startUpload, uploadEndpoints } from '@/lib/youtube-api'
import type { StoredVideo } from '@/features/media/media.types'
import { forgetVideo } from './thumbnail/thumbnail.service'
import { withYouTube } from './youtube-connection.service'
import { fileProblem, isUploadUrl, refusalMessage, siteVideoCondition, videoText } from './youtube.logic'
import { addMovedVideo, findMovedVideos, forgetSources } from './youtube.repository'
import type { MovedVideo, MoveStep, VideoCondition } from './youtube.types'

/** 1回に送る量。YouTube の決まりで、256KiB の倍数にする */
export const CHUNK_BYTES = 32 * 1024 * 1024
/** 1回の依頼で送り続ける時間。画面に進み具合を返すため、短く区切る */
const STEP_MS = 8_000

type MoveRequest = {
  /** 公開していない報告の動画なら、link は null */
  text: { title: string; link: string | null }
  /** 前の回に返した送信用 URL。はじめの回は null（受け口を作るだけで返す。続きを送るのに要るので、先に渡しておく） */
  uploadUrl: unknown
  /** その YouTube の動画が、どこにも使われていないか。2本目を消す直前に呼ぶ */
  isUnused: (videoId: string) => Promise<boolean>
}

/** 確認用のサイトが本番と同じデータベースを見ていると、本番の活動報告が変わってしまう */
export function assertMovable(): void {
  if (isPreviewSite()) throw new ValidationError('確認用のサイトでは、動画を移せません。本番のサイトで行ってください。')
}

/**
 * やり直しても直らない断られ方は、理由の番号を画面に出す（サイト管理者が問い合わせに使えるように）。
 * ほかの断られ方（通信が途切れたあとに、前の回の送信と重なって位置がずれたなど）は、画面がやり直す。次の回に、届いた位置を確かめ直す
 */
function explain(err: unknown): unknown {
  if (!(err instanceof YouTubeApiError) || (err.status !== 401 && err.status !== 403)) return err
  if (err.status === 403 && refusalMessage(err.status, err.reason)) return err
  log.warn('youtube.moveRefused', { status: err.status, reason: err.reason })
  return new ValidationError(`YouTube が受け付けませんでした（${err.status} ${err.reason}）。時間をおいてやり直しても同じなら、この番号をサイト管理者に伝えてください。`)
}

/** 2台で同時に移したときなどに、あとからできた1本を YouTube から消す。消せなくても「動画の管理」に残るので、移したことは成功のままにする */
async function dropCopy(token: string, videoId: string, isUnused: MoveRequest['isUnused']): Promise<void> {
  try {
    if (!(await isUnused(videoId))) return
    await deleteVideo(token, videoId)
    await forgetVideo(videoId)
    log.info('youtube.copyDeleted', { videoId })
  } catch (err) {
    log.error('youtube.dropCopy', err, { videoId })
  }
}

/**
 * 保存先の動画を、YouTube へ少し送る（管理者）。終わるまで、画面が繰り返し呼ぶ。
 * 題名は、報告の動画を入れ替えたあとに合わせ直す（syncVideoTexts）。そのとき必ず直るように、記録には活動報告の URL を書かない
 */
export async function moveToYouTube(actor: Actor, video: StoredVideo, { text, uploadUrl, isUnused }: MoveRequest): Promise<MoveStep> {
  assertAdmin(actor)
  assertMovable()
  const { url, size, type } = video
  const problem = fileProblem(size)
  if (problem) throw new ValidationError(problem)
  return withYouTube(async (token, { channelId }) => {
    if (uploadUrl === null) return { state: 'sending', uploadUrl: await startUpload(token, { text: videoText(text.title, text.link), size, type }), sent: 0, size }
    if (!isUploadUrl(uploadUrl, uploadEndpoints())) throw new ValidationError('動画の指定が正しくありません')
    const until = Date.now() + STEP_MS
    try {
      let at = await getUploadState(uploadUrl, size)
      // 全部届いているのに終わっていないときは、送るものが無い。画面が、間をあけて聞き直す
      while (at.state === 'sending' && at.next < size && Date.now() < until) {
        const body = await video.read(at.next, Math.min(at.next + CHUNK_BYTES, size))
        at = await sendChunk(uploadUrl, { start: at.next, size, type, body })
      }
      if (at.state === 'gone') return { state: 'gone' }
      if (at.state === 'sending') return { state: 'sending', uploadUrl, sent: at.next, size }
      const kept = await addMovedVideo({ id: at.videoId, channelId, title: text.title, sourceUrl: url, createdById: actor.id })
      if (kept !== at.videoId) await dropCopy(token, at.videoId, isUnused)
      log.info('youtube.moved', { userId: actor.id, videoId: kept, bytes: size })
      return { state: 'done' }
    } catch (err) {
      throw explain(err)
    }
  })
}

/** 移した動画の記録。urls を渡すと、その動画を移したものだけを返す */
export async function findMoves(urls?: string[]): Promise<MovedVideo[]> {
  return urls?.length === 0 ? [] : findMovedVideos(urls)
}

/** 移した動画の、YouTube でのいまの状態 */
export async function moveConditions(moves: MovedVideo[]): Promise<Map<string, VideoCondition>> {
  return withYouTube(async (token, { channelId }) => {
    const remote = new Map((await getVideos(token, moves.map((video) => video.id))).map((video) => [video.id, video]))
    return new Map(moves.map((video) => [video.id, siteVideoCondition(video, remote.get(video.id), channelId)]))
  })
}

/** 元の動画を消したことを記録する */
export function forgetOriginals(urls: string[]): Promise<void> {
  return forgetSources(urls)
}
