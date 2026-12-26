'use client'

import Link from 'next/link'
import { useId } from 'react'
import { FileInput } from '@/features/media/components/FileInput'
import { IPhoneVideoNote } from '@/features/media/components/IPhoneVideoNote'
import { PickedPhotos } from '@/features/media/components/PickedPhotos'
import type { useUploadQueue } from '@/features/media/components/useUploadQueue'
import { VideoProgress } from '@/features/media/components/VideoProgress'
import { fileKind } from '@/features/media/media.logic'
import { resizePhoto } from '@/features/media/upload/image-resize'
import { UploadError, uploadImageBlob } from '@/features/media/upload/upload-api'
import { VIDEO_DESTINATIONS } from '@/features/posts/components/video-destinations'
import type { PickedFile } from '../assistant.client'
import type { ChatFile } from '../assistant.types'

/** アイコンは小さく表示するだけなので、長辺 512px まで縮めて送る */
const AVATAR_MAX_EDGE = 512

/** この人が会話の中で選べるもの。post は活動報告の写真と動画（管理者）、avatar は自分のアイコンの写真 */
export type Attachable = { photos: 'post'; videos: 'none' | 'ready' | 'expired' } | { photos: 'avatar' }

export type FileUploads = ReturnType<typeof useUploadQueue<{ kind: 'photo' | 'video' }>>

type Props = {
  attachable: Attachable
  uploads: FileUploads
  /** 送り終えて、まだ頼んでいないもの */
  tray: PickedFile[]
  /** この会話ですでに渡したもの（「写真2」「動画2」のような名前を、AI と同じ数え方にする） */
  sent: ChatFile[]
  onPick: (file: PickedFile) => void
  onUnpick: (url: string) => void
  /** 送り終えていないものを、やめる・外す */
  onCancel: (id: number) => void
}

/** 入力欄の下で、写真と動画を選んで送る欄 */
export function FilePicker({ attachable, uploads, tray, sent, onPick, onUnpick, onCancel }: Props) {
  const photoInputId = useId()
  const videoInputId = useId()
  const forPost = attachable.photos === 'post'
  const destination = forPost && attachable.videos !== 'expired' ? VIDEO_DESTINATIONS[attachable.videos === 'ready' ? 'youtube' : 'site'] : null

  function addFiles(files: File[], field: 'photo' | 'video') {
    uploads.add(
      files.map((file) => {
        if (fileKind(file, field) === 'photo') {
          return {
            name: file.name,
            run: async ({ signal }) => {
              const blob = await resizePhoto(file, forPost ? undefined : AVATAR_MAX_EDGE)
              onPick({ kind: 'photo', name: file.name, url: await uploadImageBlob(blob, attachable.photos, signal) })
              return { kind: 'photo' as const }
            },
          }
        }
        return {
          name: file.name,
          run: async (options) => {
            if (!destination) throw new UploadError('ここで選べるのは写真だけです。')
            onPick({ kind: 'video', name: file.name, url: (await destination.upload(file, options)).url })
            return { kind: 'video' as const }
          },
        }
      })
    )
  }

  const countSent = (kind: ChatFile['kind']) => sent.filter((file) => file.kind === kind).length
  const photos = tray.filter((file) => file.kind === 'photo')
  const videos = tray.filter((file) => file.kind === 'video')
  const unfinished = uploads.items.filter((item) => item.state !== 'done')
  const sending = unfinished.filter((item) => item.state !== 'failed').length
  return (
    <div className="chat-files">
      <PickedPhotos urls={photos.map((file) => file.url)} after={countSent('photo')} onRemove={onUnpick} />
      {videos.length + unfinished.length > 0 && (
        <ul className="line-list">
          {videos.map((file, index) => (
            <li key={file.url}>
              動画{countSent('video') + index + 1}（{file.name}）
              <span className="sep">|</span>
              <button type="button" className="linklike danger" onClick={() => onUnpick(file.url)}>
                外す
              </button>
            </li>
          ))}
          {unfinished.map((item) => (
            <li key={item.id}>
              <strong>{item.name}</strong>
              <span className="sep">|</span>
              <button type="button" className="linklike danger" onClick={() => onCancel(item.id)}>
                {item.state === 'failed' ? '外す' : '中止'}
              </button>
              {item.state === 'waiting' && <div className="meta">順番待ち</div>}
              {item.state === 'working' && (item.progress ? <VideoProgress name={item.name} progress={item.progress} /> : <div className="meta">送信中…</div>)}
              {item.state === 'failed' && (
                <div className="note-error" role="alert">
                  {item.error}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {/* 写真と動画を1つの欄にまとめない。1つでも用意に失敗すると、iPhone は選んだものを全部取り消す。動画の失敗に写真を巻き込ませない */}
      <label htmlFor={photoInputId}>写真</label>
      <FileInput id={photoInputId} noun="写真" accept="image/*" multiple={forPost} onFiles={(files) => addFiles(files, 'photo')} />
      {!forPost && <p className="meta">アイコンを変えるときに選びます。</p>}
      {destination && (
        <>
          <label htmlFor={videoInputId}>動画</label>
          <FileInput id={videoInputId} noun="動画" accept={destination.accept} multiple onFiles={(files) => addFiles(files, 'video')} />
          <IPhoneVideoNote />
        </>
      )}
      {forPost && attachable.videos === 'expired' && (
        <p className="meta">
          YouTube との接続が切れているため、動画は選べません。サイト管理者が「<Link href="/posts/videos">動画の管理</Link>」でつなぎ直してください。
        </p>
      )}
      {sending > 0 && (
        <p className="note" role="status">
          送信中です（残り{sending}）。<strong>終わるまでこの画面を閉じないでください。</strong>
        </p>
      )}
    </div>
  )
}
