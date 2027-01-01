// ログインせずに答えた人が、あとで自分の回答を直せるように、回答の番号を端末（localStorage）に残す。

const PREFIX = 'bold-answered:'
/** 日程調整は、長くても数週間で決まる */
const LIFETIME_MS = 90 * 24 * 60 * 60 * 1000
const CHANGED = 'bold-answered'

function parse(raw: string | null, now: number): string | null {
  try {
    const saved = JSON.parse(raw ?? 'null') as { id?: unknown; savedAt?: unknown } | null
    return typeof saved?.id === 'string' && typeof saved.savedAt === 'number' && now - saved.savedAt < LIFETIME_MS ? saved.id : null
  } catch {
    return null
  }
}

/**
 * この端末で答えた回答を覚える。古くなったほかの分は、ここで消す。
 * @param keepOther ほかの回答を覚えていれば、入れ替えない（表の名前から、人の回答を直したとき）
 */
export function rememberOwnAnswer(pollId: string, guestId: string, now: number, { keepOther = false } = {}): void {
  try {
    const kept = keepOther ? parse(localStorage.getItem(`${PREFIX}${pollId}`), now) : null
    if (kept !== null && kept !== guestId) return
    for (const key of Object.keys(localStorage)) if (key.startsWith(PREFIX) && !parse(localStorage.getItem(key), now)) localStorage.removeItem(key)
    localStorage.setItem(`${PREFIX}${pollId}`, JSON.stringify({ id: guestId, savedAt: now }))
  } catch {
    // 保存できない設定のブラウザでは、覚えない（表の名前から直せる）
  }
  window.dispatchEvent(new Event(CHANGED))
}

/** この端末で答えた回答の ID。無ければ null */
export function readOwnAnswer(pollId: string, now: number): string | null {
  try {
    return parse(localStorage.getItem(`${PREFIX}${pollId}`), now)
  } catch {
    return null
  }
}

/** 覚えた回答が変わったら呼ぶ。返り値は、やめるための関数 */
export function watchOwnAnswer(onChange: () => void): () => void {
  window.addEventListener(CHANGED, onChange)
  return () => window.removeEventListener(CHANGED, onChange)
}
