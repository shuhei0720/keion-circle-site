// 移している途中の動画の、送信用 URL を端末（localStorage）に残す。画面が読み込み直されても、はじめから送り直さないため。
import type { MoveSession } from './youtube-move'

/** だれが、どのチャンネルへ送っているか。どちらかが違えば、残した URL は使わない */
export type MoveOwner = { userId: string; channelId: string }
type Saved = MoveOwner & { uploadUrl: string; savedAt: number }

const PREFIX = 'bold-video-move:'
/** YouTube の送信用 URL の期限は1週間。切れる前にやめる */
const LIFETIME_MS = 6 * 24 * 60 * 60 * 1000

/** ログアウトを押してから、次に画面を開くまで。画面が移り終わるまでの間に、消したものを書き戻さない */
let signedOut = false

function load(key: string, owner: MoveOwner): string | null {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<Saved> | null
    if (saved?.userId !== owner.userId || saved.channelId !== owner.channelId) return null
    const fresh = typeof saved.savedAt === 'number' && Date.now() - saved.savedAt < LIFETIME_MS
    return fresh && typeof saved.uploadUrl === 'string' ? saved.uploadUrl : null
  } catch {
    return null
  }
}

function removeKeys(chosen: (key: string) => boolean): void {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(PREFIX) && chosen(key)) localStorage.removeItem(key)
  } catch {
    // 保存できない設定のブラウザでは、残っているものも無い
  }
}

function save(key: string, saved: Saved): void {
  if (signedOut) return
  try {
    localStorage.setItem(key, JSON.stringify(saved))
  } catch {
    // 保存できない設定のブラウザでは、画面を開いている間だけ覚えておく
  }
}

/** 動画1本の送信用 URL。書き込むと、端末にも残る（null にすると消える） */
export function savedMoveSession(videoUrl: string, owner: MoveOwner): MoveSession {
  const key = PREFIX + videoUrl
  let current = load(key, owner)
  return {
    get uploadUrl() {
      return current
    },
    set uploadUrl(next) {
      // 期限は、受け口を作ったときから数える
      if (next === current) return
      current = next
      if (next === null) forgetMoveSession(videoUrl)
      else save(key, { ...owner, uploadUrl: next, savedAt: Date.now() })
    },
  }
}

/** 端末に残した分だけを消す。開いている画面は、覚えている URL を使い続ける */
export function forgetMoveSession(videoUrl: string): void {
  removeKeys((key) => key === PREFIX + videoUrl)
}

/** 画面を開いたときに、もう使わないもの（一覧に無い動画・期限切れ・別の人や別のチャンネルの分）を消す */
export function tidyMoveSessions(videoUrls: string[], owner: MoveOwner): void {
  signedOut = false
  removeKeys((key) => !videoUrls.includes(key.slice(PREFIX.length)) || load(key, owner) === null)
}

/** ログアウトしたときに、すべて消す。送信用 URL は、ログインしていなくても使えるため */
export function removeMoveSessions(): void {
  signedOut = true
  removeKeys(() => true)
}
