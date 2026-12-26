'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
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

/** 写真を画面いっぱいに見る。指で左右に送れる。PC では左右の矢印キーと Esc も使える */
export function PhotoViewer({ urls, opened, sharedName, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const [index, setIndex] = useState(opened.index)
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

  function go(to: number) {
    const element = track.current
    if (!element || to < 0 || to >= urls.length) return
    element.scrollTo({ left: to * element.clientWidth, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
  }

  return (
    <dialog
      ref={dialog}
      className="viewer"
      aria-label="写真"
      onCancel={(event) => {
        event.preventDefault()
        onClose(index)
      }}
      onKeyDown={(event) => {
        if (event.key === 'ArrowRight') go(index + 1)
        else if (event.key === 'ArrowLeft') go(index - 1)
        else return
        event.preventDefault()
      }}
    >
      <div
        ref={track}
        className="viewer-track"
        onScroll={(event) => setIndex(Math.round(event.currentTarget.scrollLeft / Math.max(1, event.currentTarget.clientWidth)))}
      >
        {urls.map((url, i) => (
          <div
            key={url}
            className="viewer-page"
            // 写真の外側を押したら閉じる
            onClick={(event) => event.target === event.currentTarget && onClose(index)}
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
        <button type="button" onClick={() => onClose(index)}>
          閉じる
        </button>
      </div>
      {index > 0 && (
        <button type="button" className="viewer-prev" aria-label="前の写真" onClick={() => go(index - 1)}>
          ‹
        </button>
      )}
      {index < urls.length - 1 && (
        <button type="button" className="viewer-next" aria-label="次の写真" onClick={() => go(index + 1)}>
          ›
        </button>
      )}
    </dialog>
  )
}
