'use client'

import { removeUnsavedInputs } from '@/lib/unsaved-input'
import { clearChats } from '@/features/assistant/assistant.store'
import { removeUnsavedPosts } from '@/features/posts/unsaved-post'
import { removeMoveSessions } from '@/features/youtube/upload/move-session'
import { signOutAction } from '../shell.actions'

/** この端末に残した会話・書きかけ・入力の続き・動画の送信用 URL を消す（同じ端末を使うほかの人に見せない）。通知は ClearDevice が止める */
function clearDevice(): void {
  clearChats()
  removeUnsavedPosts(Date.now())
  removeUnsavedInputs(Date.now())
  removeMoveSessions()
}

export function SignOutButton() {
  return (
    <form action={signOutAction} onSubmit={clearDevice} className="sign-out">
      <button type="submit" className="btn">
        ログアウト
      </button>
    </form>
  )
}
