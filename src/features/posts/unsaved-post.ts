// 書いている途中の活動報告を、端末（localStorage）に残す。保存・公開したら消す。
import type { ExistingVideo } from '@/features/media/components/VideoPicker'
import { leaveSignedOutMark, readSignedOutMark } from '@/lib/signed-out-mark'

/** 残しておく内容。フォームの初期値と同じ形で、続きから始めるときに差し替える */
export type UnsavedPost = {
  title: string
  content: string
  youtubeUrls: string[]
  images: string[]
  videos: ExistingVideo[]
  participantIds: string[]
}

/** どの報告の書きかけか */
export type UnsavedPlace = {
  userId: string
  /** 報告の ID。新しい報告なら、もとの予定か「new」 */
  target: string
  /** 編集を始めたときの報告の版。新しい報告では null */
  version: string | null
}
type Saved = { savedAt: number; version: string | null; post: UnsavedPost }

/** このタブで、最後にフォームを開いたときの、ログアウトの印 */
let openedMark: string | null = null

const PREFIX = 'bold-post:'
const LIFETIME_MS = 14 * 24 * 60 * 60 * 1000

const keyOf = ({ userId, target }: UnsavedPlace) => `${PREFIX}${userId}:${target}`

function removeKeys(chosen: (key: string) => boolean): void {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(PREFIX) && chosen(key)) localStorage.removeItem(key)
  } catch {
    // 保存できない設定のブラウザでは、残っているものも無い
  }
}

const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === 'string')
const isVideo = (video: Partial<ExistingVideo> | null) => (video?.name === 'youtubeUrls' || video?.name === 'videoUrls') && typeof video.url === 'string'

/** 端末から読んだ値を確かめて、決まった項目だけを取り出す（フォームの項目名と初期値にそのまま使うため）。形が違えば null */
function parsePost(raw: Partial<UnsavedPost> | undefined): UnsavedPost | null {
  if (typeof raw?.title !== 'string' || typeof raw.content !== 'string') return null
  if (!isTexts(raw.youtubeUrls) || !isTexts(raw.images) || !isTexts(raw.participantIds)) return null
  if (!Array.isArray(raw.videos) || !raw.videos.every(isVideo)) return null
  const { title, content, youtubeUrls, images, participantIds } = raw
  const videos = raw.videos.map(({ name, url, posterUrl }) => ({ name, url, posterUrl: typeof posterUrl === 'string' ? posterUrl : null }))
  return { title, content, youtubeUrls, images, videos, participantIds }
}

/**
 * 書きかけを読む。使えないもの（古い・壊れている・そのあとに報告が更新された）は消して、null を返す。
 * 同じ端末で別の人がフォームを開いたときは、前の人の書きかけを消す
 */
export function loadUnsavedPost(place: UnsavedPlace, now: number): UnsavedPost | null {
  removeKeys((key) => !key.startsWith(`${PREFIX}${place.userId}:`))
  try {
    openedMark = readSignedOutMark()
    const saved = JSON.parse(localStorage.getItem(keyOf(place)) ?? 'null') as Partial<Saved> | null
    if (!saved) return null
    if (saved.version === place.version && typeof saved.savedAt === 'number' && now - saved.savedAt < LIFETIME_MS) {
      const post = parsePost(saved.post)
      if (post) return post
    }
  } catch {
    // 壊れた値は、下で消す
  }
  removeUnsavedPost(place)
  return null
}

export function saveUnsavedPost(place: UnsavedPlace, post: UnsavedPost, now: number): void {
  try {
    if (readSignedOutMark() !== openedMark) return
    localStorage.setItem(keyOf(place), JSON.stringify({ savedAt: now, version: place.version, post } satisfies Saved))
  } catch {
    // 保存できない設定のブラウザでは、画面を開いている間だけ覚えておく
  }
}

/** この報告の書きかけを消す。フォームを開いたあとにログアウトしていれば、入り直して新しく書いた分なので残す */
export function removeUnsavedPost(place: UnsavedPlace): void {
  removeKeys((key) => key === keyOf(place) && readSignedOutMark() === openedMark)
}

/** ログアウトしたときに、すべて消す。開いたままのフォームからも、もう残さない */
export function removeUnsavedPosts(now: number): void {
  removeKeys(() => true)
  leaveSignedOutMark(now)
}

/** このタブの印。同じ報告を書いているほかのタブと見分ける */
const TAB = Math.random().toString(36).slice(2)

/** 報告を書いている間、ほかのタブから分かるようにする（タブを閉じると外れる）。@returns 書き終えたときに呼ぶ関数 */
export function markWriting(place: UnsavedPlace): () => void {
  let done = () => {}
  const writing = new Promise<void>((resolve) => {
    done = resolve
  })
  void navigator.locks?.request(`${keyOf(place)}#${TAB}`, () => writing)
  return done
}

/** 同じ報告を、ほかのタブでも書いているか。分からないときは true（送った写真・動画を、使っているかもしれないので消さない） */
export async function isWrittenElsewhere(place: UnsavedPlace): Promise<boolean> {
  try {
    const { held = [] } = await navigator.locks.query()
    return held.some(({ name }) => name?.startsWith(`${keyOf(place)}#`) && !name.endsWith(`#${TAB}`))
  } catch {
    return true
  }
}

/** 保存できたときに移る、報告のページか。編集なら、その報告のページだけ */
export function isSavedPage(pathname: string, { target, version }: UnsavedPlace): boolean {
  return version === null ? /^\/posts\/c[a-z0-9]{20,}$/.test(pathname) : pathname === `/posts/${target}`
}
