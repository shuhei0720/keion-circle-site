import { discardInBatches } from '@/features/media/discard-in-batches'
import { discardAvatarsAction } from '@/features/members/members.actions'
import { discardUnsavedMediaAction } from '@/features/posts/posts.actions'
import type { Attachable } from './FilePicker'

/** 送ったのに使わなかった写真と動画を、保存先から消す */
export function discardFiles(attachable: Attachable, urls: string[]): void {
  discardInBatches(attachable.photos === 'post' ? discardUnsavedMediaAction : discardAvatarsAction, urls)
}
