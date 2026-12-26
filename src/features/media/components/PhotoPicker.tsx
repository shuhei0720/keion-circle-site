'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { resizePhoto } from '../upload/image-resize'
import { uploadImageBlob } from '../upload/upload-api'
import { PickedPhotos } from './PickedPhotos'

type Props = {
  /** フォームの項目名（選んだ写真の URL を、この名前の hidden で送る） */
  name: string
  defaultUrls: string[]
  /** 送信中かどうかを親に伝える（送信中は保存ボタンを押せなくする） */
  onBusyChange?: (busy: boolean) => void
  /** この画面で送った写真を、保存する前に外したときに呼ばれる（保存先から消すため） */
  onDiscard?: (url: string) => void
}

/** 写真を選んで送る欄。端末の中で小さくしてから送るので、通信量が少なくて済む */
export function PhotoPicker({ name, defaultUrls, onBusyChange, onDiscard }: Props) {
  const inputId = useId()
  const [urls, setUrls] = useState(defaultUrls)
  const [pending, setPending] = useState(0)
  const [errors, setErrors] = useState<string[]>([])
  const controller = useRef<AbortController | null>(null)
  /** この画面で送った写真（はじめから付いていた写真と区別する） */
  const uploaded = useRef(new Set<string>())

  function remove(url: string) {
    setUrls((current) => current.filter((u) => u !== url))
    if (uploaded.current.delete(url)) onDiscard?.(url)
  }

  useEffect(() => onBusyChange?.(pending > 0), [pending, onBusyChange])
  useEffect(() => () => controller.current?.abort(), [])

  async function addFiles(files: File[]) {
    if (files.length === 0) return
    controller.current ??= new AbortController()
    const { signal } = controller.current
    setErrors([])
    setPending((n) => n + files.length)
    // 1枚ずつ処理する（何十枚選ばれても、端末のメモリを使い切らないようにする）
    for (const file of files) {
      try {
        const blob = await resizePhoto(file)
        const url = await uploadImageBlob(blob, 'post', signal)
        uploaded.current.add(url)
        setUrls((current) => [...current, url])
      } catch (err) {
        if (signal.aborted) return
        setErrors((current) => [...current, `${file.name}: ${err instanceof Error ? err.message : '送信できませんでした'}`])
      } finally {
        setPending((n) => n - 1)
      }
    }
  }

  return (
    <div>
      {urls.map((url) => (
        <input key={url} type="hidden" name={name} value={url} />
      ))}
      <PickedPhotos urls={urls} onRemove={remove} />
      <label htmlFor={inputId} className="hint">
        写真を選ぶ（複数可）
      </label>
      <input
        id={inputId}
        type="file"
        accept="image/*"
        multiple
        onChange={(event) => {
          const files = [...(event.target.files ?? [])]
          event.target.value = ''
          void addFiles(files)
        }}
      />
      {pending > 0 && (
        <p className="note" role="status">
          写真を送信中…（残り {pending} 枚）
        </p>
      )}
      {errors.map((message) => (
        <p key={message} className="note-error" role="alert">
          {message}
        </p>
      ))}
    </div>
  )
}
