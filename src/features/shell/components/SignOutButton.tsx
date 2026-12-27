'use client'

import { clearChats } from '@/features/assistant/assistant.store'
import { removeUnsavedPosts } from '@/features/posts/unsaved-post'
import { signOutAction } from '../shell.actions'

/** この端末に残した会話と書きかけを消す（同じ端末を使うほかの人に見せない）。通知は StopPush が止める */
function clearDevice(): void {
  clearChats()
  removeUnsavedPosts()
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
