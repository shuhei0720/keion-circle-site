import { useEffect, useState, type ComponentProps } from 'react'

/** 出てから、これだけの間は押せない */
const SECOND_PRESS_MS = 500

/**
 * 出てすぐは押せないボタン。ほかのボタンと入れかわる所に使う。
 * 続けて2回押した指や、前にあったボタンを押すつもりの指が当たっても、何も起きないようにする。
 */
export function LateButton({ onPointerDown, onClick, ...props }: ComponentProps<'button'>) {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), SECOND_PRESS_MS)
    return () => clearTimeout(timer)
  }, [])

  return <button {...props} aria-disabled={!ready || undefined} onPointerDown={ready ? onPointerDown : undefined} onClick={ready ? onClick : (event) => event.preventDefault()} />
}
