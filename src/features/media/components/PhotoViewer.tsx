'use client'

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { motionAllowed } from '@/lib/view-transition'
import { Photo } from './Photo'

export type OpenPhoto = {
  index: number
  /** すでに読み込んである小さな写真。大きい写真が届くまでの間に見せる */
  preview: string | null
  /** 写真の横と縦の比。分かっていれば、はじめからその形の枠で開く */
  ratio: number | null
}

type Props = {
  urls: string[]
  opened: OpenPhoto
  /** 一覧の写真と、なめらかにつなぐための名前 */
  sharedName: string
  onClose: (index: number) => void
}

/** 拡大表示を開くとき、履歴に1つ足す。スマホの「戻る」で、ページごと戻らずに写真だけを閉じるため */
export function pushViewerHistory(): void {
  window.history.pushState(null, '')
}

/** いま見えている写真が何枚目か。画面の実際の位置から数える */
function shownIndex(track: HTMLElement): number {
  return Math.round(track.scrollLeft / Math.max(1, track.clientWidth))
}

/** 写真を画面いっぱいに見る。指で左右に送れる。PC では左右の矢印キーと Esc も使える。端末の「戻る」でも閉じる */
export function PhotoViewer({ urls, opened, sharedName, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const [index, setIndex] = useState(opened.index)
  // 送っている途中の行き先。続けて押したら、画面の位置ではなく、ここから数える
  const heading = useRef<number | null>(null)
  const closing = useRef(false)
  // 枠を写真と同じ形にする（一覧の小さな写真から広がるとき、ずれて二重に見えないように）
  const [ratios, setRatios] = useState<Record<number, number>>(opened.ratio ? { [opened.index]: opened.ratio } : {})

  // showModal は、後ろの画面を操作できなくし、キーボードの移動も中に閉じ込めてくれる
  useLayoutEffect(() => {
    const element = dialog.current
    if (element && !element.open) element.showModal()
    track.current?.scrollTo({ left: opened.index * track.current.clientWidth, behavior: 'instant' })
  }, [opened.index])

  // 開いている間は、後ろの画面を動かさない
  useEffect(() => {
    const before = document.documentElement.style.overflow
    document.documentElement.style.overflow = 'hidden'
    return () => {
      document.documentElement.style.overflow = before
    }
  }, [])

  const onBack = useEffectEvent(() => onClose(index))
  // 閉じるのは、履歴が戻ったとき。ボタンや Esc で閉じるときも、足した履歴を戻すことで閉じる。
  // 開いている間は付け替えない。履歴が戻る瞬間に付け替わると、知らせを受け取れず、閉じられなくなる
  useEffect(() => {
    // ブラウザは popstate のあとで、画面を開く前の位置に戻す。そのあとで閉じないと、見ていた写真の位置に動かせない
    const onPopState = () => requestAnimationFrame(() => onBack())
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  function close() {
    // 続けて押したときに、ページまで戻ってしまわないように1回だけにする
    if (closing.current) return
    closing.current = true
    window.history.back()
  }

  function go(step: 1 | -1) {
    const element = track.current
    if (!element) return
    // 続けて押すと、index は書き換わる前の値のことがあるので使わない
    const to = (heading.current ?? shownIndex(element)) + step
    if (to < 0 || to >= urls.length) return
    heading.current = to
    element.scrollTo({ left: to * element.clientWidth, behavior: motionAllowed() ? 'smooth' : 'instant' })
  }

  return (
    <dialog
      ref={dialog}
      className="viewer"
      aria-label="写真"
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
      onKeyDown={(event) => {
        if (event.key === 'ArrowRight') go(1)
        else if (event.key === 'ArrowLeft') go(-1)
        else return
        event.preventDefault()
      }}
    >
      <div
        ref={track}
        className="viewer-track"
        onPointerDown={() => (heading.current = null)}
        onScroll={(event) => {
          const shown = shownIndex(event.currentTarget)
          if (shown === heading.current) heading.current = null
          setIndex(shown)
        }}
      >
        {urls.map((url, i) => (
          <div
            key={url}
            className="viewer-page"
            // 写真の外側を押したら閉じる
            onClick={(event) => event.target === event.currentTarget && close()}
          >
            <div
              className="viewer-photo"
              style={{
                ...(ratios[i] && { width: `min(100%, calc((100dvh - 116px) * ${ratios[i]}))`, height: 'auto', aspectRatio: ratios[i] }),
                ...(i === index && { viewTransitionName: sharedName }),
                ...(i === opened.index && opened.preview && { backgroundImage: `url(${JSON.stringify(opened.preview)})` }),
              }}
            >
              {/* 前後の1枚だけ先に読み込む（全部を読むと、写真の多い報告で通信を使いすぎる） */}
              {Math.abs(i - index) <= 1 && (
                <Photo
                  url={url}
                  alt={`写真 ${i + 1}`}
                  sizes="100vw"
                  eager
                  onLoad={({ currentTarget: image }) => setRatios((known) => (known[i] ? known : { ...known, [i]: image.naturalWidth / image.naturalHeight }))}
                />
              )}
            </div>
          </div>
        ))}
      </div>
      <div className="viewer-bar">
        <span aria-live="polite">
          {index + 1} / {urls.length}
        </span>
        <a href={urls[index]} target="_blank" rel="noopener noreferrer">
          元の写真
        </a>
        <button type="button" onClick={close}>
          閉じる
        </button>
      </div>
      {/* 端の写真でもボタンは消さない（消すと、押した人のキーボードの位置が失われ、矢印キーが効かなくなる） */}
      {urls.length > 1 && (
        <>
          <button type="button" className="viewer-prev" aria-label="前の写真" aria-disabled={index === 0} onClick={() => go(-1)}>
            ‹
          </button>
          <button type="button" className="viewer-next" aria-label="次の写真" aria-disabled={index === urls.length - 1} onClick={() => go(1)}>
            ›
          </button>
        </>
      )}
    </dialog>
  )
}
