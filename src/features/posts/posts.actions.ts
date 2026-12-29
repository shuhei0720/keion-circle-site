'use server'

import { after } from 'next/server'
import { redirect } from 'next/navigation'
import { actionError, formText, formTexts, refreshSite, runButtonAction } from '@/lib/action'
import { AppError } from '@/lib/errors'
import { EMPTY_FORM_STATE, type FormState } from '@/lib/form-state'
import { log } from '@/lib/logging/logger'
import { requireUser } from '@/lib/session'
import { notifyPostPublished } from './post-notices.service'
import { chooseThumbnailPhoto } from './post-thumbnails.service'
import { deleteMovedOriginals, switchMovedVideosAsAdmin } from './post-video-move.service'
import { deleteUnusedYouTubeVideo, registerLightVideo } from './post-videos.service'
import {
  addPostComment,
  cleanUpPostMedia,
  createPostAsAdmin,
  deletePostAsAdmin,
  discardUnsavedMedia,
  removePostComment,
  setLike,
  syncPostVideos,
  updatePostAsAdmin,
} from './posts.service'
import type { ThumbnailState } from './posts.types'

/** 活動報告の作成・更新（管理者）。押したボタンで「公開」か「下書き保存」かが決まる */
export async function savePostAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireUser('/posts')
  const id = formText(formData, 'targetId')
  const raw = {
    title: formText(formData, 'title'),
    content: formText(formData, 'content'),
    // サイトから上げた動画（hidden で1本ずつ）と、手で貼った URL（1行に1つ）が、同じ名前で届く
    youtubeUrls: formTexts(formData, 'youtubeUrls').flatMap((value) => value.split('\n')),
    videoUrls: formTexts(formData, 'videoUrls'),
    images: formTexts(formData, 'images'),
    participantIds: formTexts(formData, 'participantIds'),
    status: formText(formData, 'intent') === 'publish' ? 'published' : 'draft',
    sourceKind: formText(formData, 'sourceKind'),
    sourceId: formText(formData, 'sourceId'),
  }
  let saved: { id: string; newlyPublished: boolean; removedMedia?: string[] }
  try {
    saved = id ? await updatePostAsAdmin(actor, id, raw, new Date(), formText(formData, 'baseVersion')) : await createPostAsAdmin(actor, raw)
  } catch (err) {
    return actionError('post.save', err)
  }
  const removed = saved.removedMedia ?? []
  if (removed.length > 0) {
    // 外された写真・動画は、応答を返したあとで保存先から消す
    after(() => cleanUpPostMedia(removed).catch((err) => log.error('post.cleanUpMedia', err, { postId: saved.id })))
  }
  after(() => syncPostVideos(saved.id).catch((err) => log.error('post.syncVideos', err, { postId: saved.id })))
  if (saved.newlyPublished) {
    // お知らせメールは応答を返したあとに送る。失敗しても報告の保存は成功のままにする
    after(() => notifyPostPublished(actor.id, saved.id, new Date()).catch((err) => log.error('post.notify', err, { postId: saved.id })))
  }
  refreshSite()
  redirect(`/posts/${saved.id}`)
}

/**
 * フォームで送ったあと、保存せずに外した写真・動画を片付ける（管理者）。
 * 片付けに失敗しても、入力中の画面は止めない（記録だけ残す）。画面の作り直しもしない。
 */
export async function discardUnsavedMediaAction(urls: string[]): Promise<void> {
  const actor = await requireUser('/posts')
  try {
    await discardUnsavedMedia(actor, urls)
  } catch (err) {
    log.error('post.discardMedia', err, { userId: actor.id })
  }
}

/**
 * 送り終えた軽い動画を、元の動画の再生用として登録する（管理者）。
 * やり直しても直らない失敗（入力の誤り）だけ理由を返し、一時的な失敗は例外のまま投げる（画面がやり直す）。
 */
export async function registerLightVideoAction(url: string, lightUrl: string): Promise<FormState> {
  const actor = await requireUser('/posts/videos')
  try {
    await registerLightVideo(actor, url, lightUrl)
  } catch (err) {
    if (err instanceof AppError) return { error: err.message }
    log.error('post.lightVideo', err, { userId: actor.id })
    throw err
  }
  refreshSite()
  return EMPTY_FORM_STATE
}

/** 「動画の管理」から、どの報告にも付いていない動画を YouTube から消す（管理者）。forgetOnly は、もう YouTube に無い動画を一覧から外すとき */
export async function deleteYouTubeVideoAction(id: string, forgetOnly: boolean, _prev: FormState, _formData: FormData): Promise<FormState> {
  const actor = await requireUser('/posts/videos')
  try {
    await deleteUnusedYouTubeVideo(actor, id, forgetOnly)
  } catch (err) {
    return actionError('post.deleteVideo', err)
  }
  refreshSite()
  return EMPTY_FORM_STATE
}

/** 移した動画の状態に、報告を合わせる（管理者）。「動画の管理」を開いている間、繰り返し呼ぶ。失敗したら例外のまま投げ、画面が次の回に聞き直す */
export async function switchMovedVideosAction(): Promise<{ waiting: number }> {
  const actor = await requireUser('/posts/videos')
  const { changed, waiting } = await switchMovedVideosAsAdmin(actor, new Date())
  if (changed > 0) refreshSite()
  return { waiting }
}

/** YouTube へ移し終えた動画の、元の動画を消す（管理者）。ids は、画面に出していた動画 */
export async function deleteMovedOriginalsAction(ids: string[], _prev: FormState, _formData: FormData): Promise<FormState> {
  const actor = await requireUser('/posts/videos')
  try {
    await deleteMovedOriginals(actor, ids)
  } catch (err) {
    return actionError('post.deleteOriginals', err)
  }
  refreshSite()
  return EMPTY_FORM_STATE
}

/** 動画のサムネの写真を選び直す（管理者） */
export async function chooseThumbnailAction(videoId: string, _prev: ThumbnailState, formData: FormData): Promise<ThumbnailState> {
  const actor = await requireUser(`/posts/videos/${videoId}`)
  try {
    const { later } = await chooseThumbnailPhoto(actor, videoId, formText(formData, 'photoUrl'))
    return { error: null, saved: true, later }
  } catch (err) {
    return actionError('post.thumbnail', err)
  } finally {
    // YouTube に付けられなくても、選んだ写真は残っている
    refreshSite()
  }
}

export async function deletePostAction(id: string): Promise<void> {
  const actor = await requireUser('/posts')
  await runButtonAction('post.delete', async () => {
    const { removedMedia } = await deletePostAsAdmin(actor, id)
    if (removedMedia.length > 0) {
      after(() => cleanUpPostMedia(removedMedia).catch((err) => log.error('post.cleanUpMedia', err, { postId: id })))
    }
  })
  redirect('/posts')
}

export async function setLikeAction(postId: string, liked: boolean): Promise<void> {
  const actor = await requireUser(`/posts/${postId}`)
  await runButtonAction('post.like', () => setLike(actor, postId, liked))
}

export async function addPostCommentAction(postId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireUser(`/posts/${postId}`)
  try {
    await addPostComment(actor, postId, formText(formData, 'content'))
  } catch (err) {
    return actionError('post.comment', err)
  }
  refreshSite()
  return { error: null }
}

export async function deletePostCommentAction(commentId: string): Promise<void> {
  const actor = await requireUser('/posts')
  await runButtonAction('post.comment.delete', () => removePostComment(actor, commentId))
}
