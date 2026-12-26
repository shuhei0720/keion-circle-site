'use client'

import { useId, useState, useTransition } from 'react'
import { Avatar } from '@/components/Avatar'
import { keepPageOnFailure, lostResponseMessage } from '@/components/keepPageOnFailure'
import { resizePhoto } from '@/features/media/upload/image-resize'
import { uploadImageBlob } from '@/features/media/upload/upload-api'
import { removeAvatarAction, saveAvatarAction } from '../members.actions'

/** アイコンは小さく表示するだけなので、長辺 512px まで縮めて送る */
const AVATAR_MAX_EDGE = 512

/** 自分のアイコンを選んで変える欄。選んだらすぐ保存する */
export function AvatarPicker({ url, name }: { url: string | null; name: string | null }) {
  const inputId = useId()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [removing, startRemove] = useTransition()

  async function change(file: File | undefined) {
    if (!file) return
    setBusy(true)
    setError(null)
    try {
      const uploaded = await uploadImageBlob(await resizePhoto(file, AVATAR_MAX_EDGE), 'avatar')
      const result = await saveAvatarAction(uploaded).catch((err: unknown) => ({
        error: lostResponseMessage(err, 'アイコンを変更できませんでした。通信状態を確認してやり直してください。'),
      }))
      if (result.error) setError(result.error)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'アイコンを変更できませんでした')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <Avatar url={url} name={name} size={72} />
        <div>
          <label htmlFor={inputId} className="btn btn-small" aria-disabled={busy} style={busy ? { pointerEvents: 'none', opacity: 0.6 } : undefined}>
            {busy ? '送信中…' : url ? '写真を変える' : '写真を選ぶ'}
          </label>
          {/* 大きさを 1px にするだけでは、iPhone で中のボタンがはみ出し、隣の「写真を削除」にかぶさって押せなくなる。sr-only で切り抜く */}
          <input
            id={inputId}
            type="file"
            className="sr-only"
            accept="image/*"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              void change(file)
            }}
          />
          {url && !busy && (
            <>
              {' '}
              <button type="button" className="linklike" disabled={removing} onClick={() => startRemove(() => keepPageOnFailure(removeAvatarAction, '写真を削除できませんでした。通信状態を確認してやり直してください。'))}>
                {removing ? '削除中…' : '写真を削除'}
              </button>
            </>
          )}
        </div>
      </div>
      {error && (
        <p className="note-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
