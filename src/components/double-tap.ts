// 続けて2回押したとき、2回目が、同じ場所に入れ替わって出た別のボタンに当たるのを防ぐ
// （「担当に入る」を2回押すと「外れる」まで押す、確認の窓の「取り消す」を2回押すと後ろの「変更する」まで押す、など）。
// 送信では、ボタンが入れ替わるのは返事が来たときなので、返事が来た時刻から数える。
// 「出てから少しの間は押せないボタン」にはしない。開いた直後に押せなくなるうえ、窓の後ろにもとからあるボタンには効かない。
import { useLayoutEffect } from 'react'

const SPAN_MS = 500
/** 指で続けて押したときの、位置のずれ。ボタンの高さ（44px）の半分ほど */
const REACH_PX = 24

export type Press = { currentTarget: Element; timeStamp: number; clientX: number; clientY: number; detail: number }

/** 何のボタンか。「済みにする」と「取り消す」のように、字だけが変わる同じボタンもある */
const nameOf = (button: Element) => button.getAttribute('aria-label') ?? button.textContent

let last: { button: Element; name: string | null; time: number; x: number; y: number } | null = null

// 画面を送ったあとは、同じ場所でも、見て選んで押している。指で送り始めると pointercancel が、マウスでは wheel が来る
if (typeof window !== 'undefined') {
  for (const type of ['pointercancel', 'wheel']) window.addEventListener(type, () => void (last = null), { passive: true })
}

/**
 * ボタンの onClick で呼ぶ。押したことを覚えて、直前に別のボタンを押した場所を、続けて押しただけなら true を返す（呼ぶ側は preventDefault する）。
 * 覚え直すので、1回押すごとに1度だけ呼ぶ。
 * 同じボタンの続け押しと、キーボードでの操作は、いつも false
 */
export function isDoubleTap({ currentTarget: button, timeStamp: time, clientX: x, clientY: y, detail }: Press): boolean {
  // キーボードで押したときは 0
  if (detail === 0) {
    last = null
    return false
  }
  const name = nameOf(button)
  if (last && (last.button !== button || last.name !== name) && time - last.time < SPAN_MS && Math.hypot(x - last.x, y - last.y) < REACH_PX) {
    // 3回目も同じ場所なら、まだ続けて押している。最初に押したボタンを覚えたまま、時刻と場所だけを進める
    Object.assign(last, { time, x, y })
    return true
  }
  last = { button, name, time, x, y }
  return false
}

/** 送信が始まったときに呼ぶ。返した関数を、返事が来た時刻で呼ぶと、そこから数え直す（待つ間に別のボタンを押していたら、そちらは変えない） */
export function awaitReply(): (time: number) => void {
  const sent = last
  return (time) => {
    if (sent) sent.time = Math.max(sent.time, time)
  }
}

/** 送信のボタンで使う。返事を待っている間のボタンは押しても伝わらないので、待ち終わったとき（ボタンが画面から消えたときも）から数え直す */
export function useCountFromReply(pending: boolean): void {
  // useEffect だと、ボタンが入れ替わって見えてから動くので、その間に押した分が漏れる
  useLayoutEffect(() => {
    if (!pending) return
    const replied = awaitReply()
    return () => replied(performance.now())
  }, [pending])
}
