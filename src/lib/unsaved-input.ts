// 入力の途中の内容を、端末（localStorage）に残す。保存・取りやめ・ログアウトで消す。活動報告の書きかけは features/posts/unsaved-post.ts。
import type { ChangedFields } from './changed-fields'

/** どの入力の途中か */
export type InputPlace = {
  /** ログインしていない人は null */
  userId: string | null
  /** ページのパスと検索部分（もとにした予定などで、内容が変わる）。端末に残るので、秘密の入る URL では別の名前にする */
  page: string
  /** ページの中の、どのフォームか */
  form: string
}
/** version は、編集のフォームが持つ、開いたときの版。無ければ null */
export type UnsavedInput = { version: string | null; fields: ChangedFields }
type Saved = UnsavedInput & { savedAt: number }

const PREFIX = 'bold-input:'
/** 電話や予約のために離れて戻るまでの間だけ残す */
const LIFETIME_MS = 24 * 60 * 60 * 1000

/** ログアウトするたびに変わる印を置く所。タブごとに持つと、ほかのタブで開いたままのフォームが、消したものを書き戻す */
const SIGNED_OUT_KEY = 'bold-signed-out'

/** このタブで、最後にフォームを開いたときの印。変わっていたら、そのあとにログアウトしている */
let openedMark: string | null = null

const GUEST_PREFIX = `${PREFIX}guest:`
const ownPrefix = ({ userId }: InputPlace) => (userId === null ? GUEST_PREFIX : `${PREFIX}${userId}:`)
const keyOf = (place: InputPlace) => `${ownPrefix(place)}${place.form}:${place.page}`

const isField = (value: unknown) => typeof value === 'object' && value !== null && 'was' in value && 'now' in value && typeof value.was === 'string' && typeof value.now === 'string'

/** 端末から読んだ値を確かめる。古いものと、形の違うものは null */
function parseSaved(raw: string | null, now: number): UnsavedInput | null {
  try {
    const saved = JSON.parse(raw ?? 'null') as Partial<Saved> | null
    if (typeof saved?.savedAt !== 'number' || now - saved.savedAt >= LIFETIME_MS) return null
    if (typeof saved.fields !== 'object' || saved.fields === null || !Object.values(saved.fields).every(isField)) return null
    return { version: typeof saved.version === 'string' ? saved.version : null, fields: saved.fields }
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

/** 古いものを消す（期限を過ぎても、読むまでは端末に残っている） */
export function removeOldInputs(now: number): void {
  removeKeys((key) => !parseSaved(localStorage.getItem(key), now))
}

/**
 * 入力の途中の内容を読む。版が違うもの（そのあとに、ほかの人が保存した）は使わない。
 * 使えないものと、同じ端末を使った別の人の分は、ここで消す
 */
export function loadUnsavedInput(place: InputPlace, version: string | null, now: number): UnsavedInput | null {
  removeOldInputs(now)
  removeKeys((key) => !key.startsWith(ownPrefix(place)))
  try {
    openedMark = localStorage.getItem(SIGNED_OUT_KEY)
    const saved = parseSaved(localStorage.getItem(keyOf(place)), now)
    if (saved?.version === version) return saved
  } catch {
    // 上と同じ
  }
  removeUnsavedInput(place)
  return null
}

export function saveUnsavedInput(place: InputPlace, input: UnsavedInput, now: number): void {
  try {
    if (place.userId !== null && localStorage.getItem(SIGNED_OUT_KEY) !== openedMark) return
    localStorage.setItem(keyOf(place), JSON.stringify({ savedAt: now, ...input } satisfies Saved))
  } catch {
    // 保存できない設定のブラウザでは、画面を開いている間だけ残る
  }
}

export function removeUnsavedInput(place: InputPlace): void {
  removeKeys((key) => key === keyOf(place))
}

/** ログアウトしたときに、ログインしていた人の分をすべて消す。開いたままのフォームからも、もう残さない */
export function removeUnsavedInputs(now: number): void {
  removeKeys((key) => !key.startsWith(GUEST_PREFIX))
  try {
    localStorage.setItem(SIGNED_OUT_KEY, String(now))
  } catch {
    // 保存できない設定のブラウザでは、書き戻すものも無い
  }
}
