import { useCallback, useEffect, useRef } from 'react'
import type { ChatItem, PendingConfirm } from '../assistant.client'
import type { Question } from '../questions.logic'

/** これくらいのずれなら、見えている扱いにする（位置は 1px より細かい値になる） */
const SLACK_PX = 4
/** 答えている間、画面の下に貼り付くボタンの行の高さ（assistant.css の .chat-form） */
const FOOT_PX = 72

/**
 * いま見えている範囲。getBoundingClientRect と同じ起点で測る。start は、その起点がページの先頭からどれだけ下か。
 * キーボードが出ている iPhone では、見えている範囲だけが縮んで下へずれるので、innerHeight や scrollY と比べると、送りすぎる
 */
function visible() {
  const { offsetTop, pageTop, height } = window.visualViewport ?? { offsetTop: 0, pageTop: window.scrollY, height: window.innerHeight }
  return { top: offsetTop, floor: offsetTop + height - FOOT_PX, start: pageTop - offsetTop }
}

type Shown = { items: ChatItem[]; /** 確認の枠か、質問 */ confirm: PendingConfirm | Question[] | null; streaming: string; busy: boolean }

/**
 * 答えや確認の枠を、見える所まで動かす。どれも入力欄より上に増えるので、そのままでは画面の外に出ることがある。
 * 返事が書かれている途中は、続きを追っている人の画面だけを動かす（上を読み返している人と、次の頼みを書いている人は、引き戻さない）。
 * @returns log はやり取り、box は確認の枠、questions は質問、tail はその下の、いましていることの行と「再試行」に付ける。showTail は、tail を見える所まで動かす
 */
export function useFollowChat({ items, confirm, streaming, busy }: Shown) {
  const log = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLElement>(null)
  const questions = useRef<HTMLDivElement>(null)
  const tail = useRef<HTMLDivElement>(null)
  const last = useRef<Shown & { end: number }>({ items: [], confirm: null, streaming: '', busy: false, end: 0 })

  const showTail = useCallback(() => {
    const line = tail.current
    if (!line) return
    line.scrollIntoView({ block: 'nearest' })
    // 貼り付いたボタンの行の裏にあれば、その上まで出す。CSS の scroll-margin では、裏にあるものを見えていると数えて動かさないブラウザがある（Chrome 143）
    const under = line.getBoundingClientRect().bottom - visible().floor
    if (under > 0) window.scrollBy(0, Math.ceil(under))
  }, [])

  // 読み込み直すと、ブラウザは写真を読み終えたあとで、元の位置に戻す。最後の返事を見せたあとで上に戻されるので、この画面では止める
  useEffect(() => {
    history.scrollRestoration = 'manual'
    return () => {
      history.scrollRestoration = 'auto'
    }
  }, [])

  useEffect(() => {
    const before = last.current
    const bottom = tail.current?.getBoundingClientRect().bottom ?? 0
    const { top, floor, start } = visible()
    // ページの先頭から測った、やり取りの終わりの位置
    const end = bottom + start
    last.current = { items, confirm, streaming, busy, end }
    if (items.length === 0) return

    const newest = items.at(-1)
    // 書き終わった返事は、書きかけから発言に変わるだけなので、新しいものとは数えない
    const added = newest !== before.items.at(-1) && !(newest?.kind === 'reply' && before.streaming)
    const started = Boolean(streaming && !before.streaming)
    const asked = busy && !before.busy
    // 動く前にやり取りの終わりがあった位置。見える所の下に外れていたら、上を読み返している（開いた直後は、まだ何も読んでいない）
    const position = before.end - start
    const readingBack = before.items.length > 0 && position > floor + SLACK_PX

    if (confirm && confirm !== before.confirm && newest?.kind !== 'error') {
      ;(box.current ?? questions.current)?.scrollIntoView({ block: 'start' })
      // キーボードで押した例や選択肢は、消えるとページの先頭から Tab で戻ることになるので、質問から続けられるようにする
      if (document.activeElement === document.body) questions.current?.focus({ preventScroll: true })
    } else if (asked || (added && newest?.kind === 'error') || ((added || started) && !readingBack)) {
      log.current?.lastElementChild?.scrollIntoView({ block: 'nearest' })
      // 確認の枠があるときは、枠より上に出たエラーのほうを見せる
      if (!confirm) showTail()
    } else if (bottom > floor && !readingBack && position > top) {
      showTail()
    }
  }, [items, confirm, streaming, busy, showTail])

  return { log, box, questions, tail, showTail }
}
