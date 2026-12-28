'use server'

import { after } from 'next/server'
import { actionError, formText, refreshSite } from '@/lib/action'
import type { FormState } from '@/lib/form-state'
import { log } from '@/lib/logging/logger'
import { requireUser } from '@/lib/session'
import { notifySongsAdded } from './post-notices.service'
import { savePostSongs } from './post-songs.service'
import { syncPostThumbnails } from './post-thumbnails.service'

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** 報告の動画に付けた曲を保存する（管理者）。新しく曲が付いたら、弾いた人に知らせる。曲名は、動画のサムネにも入る */
export async function savePostSongsAction(postId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireUser(`/posts/${postId}`)
  let added: string[]
  try {
    ;({ added } = await savePostSongs(actor, postId, { songs: parseJson(formText(formData, 'songs')), base: parseJson(formText(formData, 'base')) }))
  } catch (err) {
    return actionError('post.songs', err)
  }
  after(() => notifySongsAdded(actor.id, postId, added, new Date()).catch((err) => log.error('post.songs.notify', err, { postId })))
  after(() => syncPostThumbnails(postId).catch((err) => log.error('post.thumbnails', err, { postId })))
  refreshSite()
  return { error: null, saved: true }
}
