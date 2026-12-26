'use client'

import { useEffect, useRef, useState } from 'react'
import { transitionView } from '@/lib/view-transition'
import { Photo } from './Photo'
import { PhotoViewer, type OpenPhoto } from './PhotoViewer'

/** 広げる元・戻す先の写真に、一時的に付ける名前。同じ名前どうしが、なめらかにつながる */
const SHARED = 'photo'

/**
 * 写真の一覧。押すと、その場で大きく開く。
 * リンクとしても働く（新しいタブで開く・長押しで保存する、という使い方を残すため）
 */
export function PhotoGrid({ urls }: { urls: string[] }) {
  const [open, setOpen] = useState<OpenPhoto | null>(null)
  // 閉じたら、いま見ていた写真にキーボードの位置を戻す（拡大表示が消えるまでは、後ろの写真を選べない）
  const returnTo = useRef<HTMLElement | null>(null)
  useEffect(() => {
    if (!open) returnTo.current?.focus({ preventScroll: true })
  }, [open])
  if (urls.length === 0) return null

  const thumbnail = (index: number) => document.querySelector<HTMLElement>(`[data-photo="${CSS.escape(urls[index])}"]`)

  function show(index: number, tile: HTMLElement) {
    tile.style.viewTransitionName = SHARED
    transitionView(() => {
      tile.style.viewTransitionName = ''
      const image = tile.querySelector('img')
      setOpen({ index, preview: image?.currentSrc ?? null, ratio: image?.naturalWidth ? image.naturalWidth / image.naturalHeight : null })
    })
  }

  function close(index: number) {
    const tile = thumbnail(index)
    returnTo.current = tile
    // 送って別の写真を見ていたときは、その写真の場所まで動かしてから閉じる
    tile?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
    const transition = transitionView(() => {
      setOpen(null)
      if (tile) tile.style.viewTransitionName = SHARED
    })
    const clear = () => {
      if (tile) tile.style.viewTransitionName = ''
    }
    if (transition) transition.finished.then(clear, clear)
    else clear()
  }

  return (
    <>
      <div className="photo-grid">
        {urls.map((url, index) => (
          <a
            key={url}
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`写真 ${index + 1} を開く`}
            data-photo={url}
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey) return
              event.preventDefault()
              show(index, event.currentTarget)
            }}
          >
            <Photo url={url} alt={`写真 ${index + 1}`} sizes="(max-width: 760px) 33vw, 240px" />
          </a>
        ))}
      </div>
      {open && <PhotoViewer urls={urls} opened={open} sharedName={SHARED} onClose={close} />}
    </>
  )
}
