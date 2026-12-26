import { discardAvatarsAction } from '@/features/members/members.actions'
import { discardUnsavedMediaAction } from '@/features/posts/posts.actions'
import type { Attachable } from './FilePicker'

/** 1回に頼む数（サーバーの上限） */
const AT_ONCE = 20

/** 送ったのに使わなかった写真と動画を、保存先に残さない。使われているものは、サーバーが確かめて消さない */
export function discardFiles(attachable: Attachable, urls: string[]): void {
  const discard = attachable.photos === 'post' ? discardUnsavedMediaAction : discardAvatarsAction
  for (let i = 0; i < urls.length; i += AT_ONCE) void discard(urls.slice(i, i + AT_ONCE)).catch(() => undefined)
}
