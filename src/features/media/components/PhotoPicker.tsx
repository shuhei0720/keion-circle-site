'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { resizePhoto } from '../upload/image-resize'
import { uploadImageBlob } from '../upload/upload-api'
import { FileInput } from './FileInput'
import { PickedPhotos } from './PickedPhotos'

type Props = {
  /** フォームの項目名（選んだ写真の URL を、この名前の hidden で送る） */
  name: string
  defaultUrls: string[]
  /** defaultUrls のうち、まだ保存していない写真（書きかけの続きから始めたとき） */
  unsavedUrls?: string[]
  /** defaultUrls が、書きかけの続きか。あとから true になったら、1度だけ読み直す（欄を作り直すと、選ぶ画面を開いている間に、選んだものが届かなくなる） */
  resumed: boolean
  /** 送り終えていない枚数が変わるたびに呼ばれる */
  onPendingChange?: (count: number) => void
  /** この画面で送った写真を、保存する前に外したときに呼ばれる（保存先から消すため） */
  onDiscard?: (url: string) => void
}

/** 写真を選んで送る欄。端末の中で小さくしてから送るので、通信量が少なくて済む */
export function PhotoPicker({ name, defaultUrls, unsavedUrls, resumed, onPendingChange, onDiscard }: Props) {
  const inputId = useId()
  const [urls, setUrls] = useState(defaultUrls)
  const [shown, setShown] = useState(resumed)
  if (resumed && !shown) {
    setShown(true)
    setUrls(defaultUrls)
  }
  const [pending, setPending] = useState(0)
  const [errors, setErrors] = useState<string[]>([])
  const controller = useRef<AbortController | null>(null)
  /** この画面で送った写真（はじめから付いていた写真と区別する） */
  const uploaded = useRef(new Set<string>())

  function remove(url: string) {
    setUrls((current) => current.filter((u) => u !== url))
    if (uploaded.current.delete(url) || unsavedUrls?.includes(url)) onDiscard?.(url)
  }

  useEffect(() => onPendingChange?.(pending), [pending, onPendingChange])
  useEffect(() => () => controller.current?.abort(), [])

  async function addFiles(files: File[]) {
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
      <PickedPhotos urls={urls} onRemove={remove} onFirst={(url) => setUrls((current) => [url, ...current.filter((u) => u !== url)])} />
      {urls.length > 1 && <span className="hint">一覧では、1枚目が大きく出ます。</span>}
      <FileInput id={inputId} noun="写真" accept="image/*" multiple button="写真を選ぶ" hint="複数可" onFiles={(files) => void addFiles(files)} />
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
