import { useCallback, useEffect, useRef, type RefObject } from 'react'
import type { ChatItem, PendingConfirm } from '../assistant.client'
import type { Question } from '../questions.logic'

/** これくらいのずれなら、見えている扱いにする（位置は 1px より細かい値になる） */
const SLACK_PX = 4
/** 答えている間、画面の下に貼り付くボタンの行の高さ（assistant.css の .chat-form） */
const FOOT_PX = 72

/**
 * いま見えている範囲。getBoundingClientRect と同じ起点で測る。start は、その起点がページの先頭からどれだけ下か。
 * 起点は、Chrome では画面の枠の上端、iPhone の Safari ではキーボードの上に見えている範囲の上端になる。
 * visualViewport.offsetTop は、どちらでも枠の上端から測るので、start の計算には使わない（使うと iPhone で、書いている欄が1行ごとに上下した）
 */
function visible() {
  const { offsetTop, pageTop, height } = window.visualViewport ?? { offsetTop: 0, pageTop: window.scrollY, height: window.innerHeight }
  const start = -document.documentElement.getBoundingClientRect().top
  // iPhone の pageTop は、動かした直後だけ、動かす前の値のまま残る。見えている範囲が枠の中で下がっている量（offsetTop）より大きくは読み違えない
  const bottom = Math.min(offsetTop, Math.max(0, pageTop - start)) + height
  return { bottom, floor: bottom - FOOT_PX, start }
}

type Shown = { items: ChatItem[]; /** 確認の枠か、質問 */ confirm: PendingConfirm | Question[] | null; streaming: string; busy: boolean; input: RefObject<HTMLTextAreaElement | null> }

/**
 * 答えや確認の枠を、見える所まで動かす。どれも入力欄より上に増えるので、そのままでは画面の外に出ることがある。
 * 返事が書かれている途中は、続きを追っている人の画面だけを動かす（上を読み返している人は、引き戻さない）。次の頼みを書いている人には、書いている欄（input）を画面の同じ所に置く。
 * @returns log はやり取り、box は確認の枠、questions は質問、tail はその下の、いましていることの行と「再試行」に付ける。showTail は、tail を見える所まで動かす
 */
export function useFollowChat({ items, confirm, streaming, busy, input }: Shown) {
  const log = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLElement>(null)
  const questions = useRef<HTMLDivElement>(null)
  const tail = useRef<HTMLDivElement>(null)
  const last = useRef<Omit<Shown, 'input'> & { end: number; field: number }>({ items: [], confirm: null, streaming: '', busy: false, end: 0, field: 0 })

  /**
   * tail が下に隠れていたら、貼り付いたボタンの行の上まで出す。scrollIntoView は使わない。
   * キーボードが出ている iPhone では、tail を画面のいちばん上に合わせてしまい、その上の答えが隠れる。Chrome 143 は、ボタンの行の裏にあるものを見えていると数えて、動かさない
   */
  const followTail = useCallback(() => {
    const under = (tail.current?.getBoundingClientRect().bottom ?? 0) - visible().floor
    if (under > 0) window.scrollBy(0, Math.ceil(under))
  }, [])
  /** 上に隠れているときも出す */
  const showTail = useCallback(() => {
    tail.current?.scrollIntoView({ block: 'nearest' })
    followTail()
  }, [followTail])

  // 読み込み直すと、ブラウザは写真を読み終えたあとで、元の位置に戻す。最後の返事を見せたあとで上に戻されるので、この画面では止める
  useEffect(() => {
    history.scrollRestoration = 'manual'
    return () => {
      history.scrollRestoration = 'auto'
    }
  }, [])

  // useLayoutEffect にすると、サイトの中で移ってきたとき、このあとで Next が画面を先頭へ戻す。返事が増えたときは、useEffect でも描く前に動く
  useEffect(() => {
    const before = last.current
    const bottom = tail.current?.getBoundingClientRect().bottom ?? 0
    const { bottom: edge, floor, start } = visible()
    // ページの先頭から測った、やり取りの終わりの位置
    const end = bottom + start
    const line = input.current
    const field = (line?.getBoundingClientRect().top ?? 0) + start
    last.current = { items, confirm, streaming, busy, end, field }
    if (items.length === 0) return

    const newest = items.at(-1)
    // 書き終わった返事は、書きかけから発言に変わるだけなので、新しいものとは数えない
    const added = newest !== before.items.at(-1) && !(newest?.kind === 'reply' && before.streaming)
    const started = Boolean(streaming && !before.streaming)
    const asked = busy && !before.busy
    // 動く前にやり取りの終わりがあった位置。見える所の下に外れていたら、上を読み返している（開いた直後は、まだ何も読んでいない）
    const position = before.end - start
    const readingBack = before.items.length > 0 && position > floor + SLACK_PX
    // 書きかけのまま上を読み返しているときは、欄が画面の下に外れている
    const middle = before.field - start + (line?.offsetHeight ?? 0) / 2
    const writing = line?.dataset.written !== undefined && document.activeElement === line && middle < edge

    if (confirm && confirm !== before.confirm && newest?.kind !== 'error') {
      ;(box.current ?? questions.current)?.scrollIntoView({ block: 'start' })
      // キーボードで押した例や選択肢は、消えるとページの先頭から Tab で戻ることになるので、質問から続けられるようにする
      if (document.activeElement === document.body) questions.current?.focus({ preventScroll: true })
    } else if (writing && !asked && newest?.kind !== 'error') {
      const grown = field - before.field
      const step = Math.round(grown)
      if (step !== 0) window.scrollBy(0, step)
      // PC の画面は 1px より細かくは動かない。端数は次に足す（捨てると、1行ごとにずれていく）
      last.current.field = field - (grown - step)
    } else if (asked || (added && newest?.kind === 'error') || ((added || started) && !readingBack)) {
      log.current?.lastElementChild?.scrollIntoView({ block: 'nearest' })
      // 確認の枠があるときは、枠より上に出たエラーのほうを見せる
      if (!confirm) followTail()
    } else if (bottom > floor && !readingBack && position > 0) {
      followTail()
    }
  }, [items, confirm, streaming, busy, input, followTail])

  return { log, box, questions, tail, showTail }
}
