'use client'

import Link from 'next/link'
import { useCallback, useState } from 'react'
import { EMPTY_FORM_STATE } from '@/lib/form-state'
import { FormError } from '@/components/FormError'
import { SubmitButton } from '@/components/SubmitButton'
import { useFormAction } from '@/components/useFormAction'
import { displayName, type PersonRef } from '@/features/members/members.types'
import { PhotoPicker } from '@/features/media/components/PhotoPicker'
import { VideoPicker } from '@/features/media/components/VideoPicker'
import { discardUnsavedMediaAction, savePostAction } from '../posts.actions'
import type { PostSource, PostStatus } from '../posts.types'

export type PostFormDefaults = {
  /** 編集のときだけ入る */
  id: string | null
  /** 編集のときだけ入る。画面を開いた時点の版（ほかの人の更新に気づくため） */
  version: string | null
  title: string
  content: string
  youtubeUrls: string[]
  images: string[]
  videos: { url: string; posterUrl: string | null }[]
  participantIds: string[]
  /** いまの状態。新規作成のときは null */
  status: PostStatus | null
  source: PostSource | null
}

type Props = {
  defaults: PostFormDefaults
  members: PersonRef[]
  /** 「やめる」を押したときの戻り先 */
  cancelHref: string
}

/** 活動報告の作成・編集フォーム */
export function PostForm({ defaults, members, cancelHref }: Props) {
  const [state, form] = useFormAction(savePostAction, EMPTY_FORM_STATE)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [videoBusy, setVideoBusy] = useState(false)
  const [checked, setChecked] = useState(() => new Set(defaults.participantIds))
  const onPhotoBusy = useCallback((busy: boolean) => setPhotoBusy(busy), [])
  const onVideoBusy = useCallback((busy: boolean) => setVideoBusy(busy), [])
  // 送ったあとで「外す」とした写真・動画は、保存先に残さない
  const onDiscard = useCallback((url: string) => void discardUnsavedMediaAction([url]), [])
  const busy = photoBusy || videoBusy
  const published = defaults.status === 'published'

  const toggle = (id: string, on: boolean) =>
    setChecked((current) => {
      const next = new Set(current)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })

  return (
    <form {...form}>
      <FormError message={state.error} />
      {/* 名前を "id" にしない。form.id が隠し項目に置き換わり、押したボタンの値（公開か下書きか）が送られなくなる */}
      {defaults.id && <input type="hidden" name="targetId" value={defaults.id} />}
      {defaults.version && <input type="hidden" name="baseVersion" value={defaults.version} />}
      {defaults.source && (
        <>
          <input type="hidden" name="sourceKind" value={defaults.source.kind} />
          <input type="hidden" name="sourceId" value={defaults.source.id} />
        </>
      )}

      <table className="form-table">
        <tbody>
          <tr>
            <th scope="row">
              <label htmlFor="post-title">題名</label>
              <span className="required">必須</span>
            </th>
            <td>
              <input id="post-title" name="title" type="text" required maxLength={100} defaultValue={defaults.title} />
            </td>
          </tr>
          <tr>
            <th scope="row">
              <label htmlFor="post-content">本文</label>
            </th>
            <td>
              <textarea id="post-content" name="content" rows={12} maxLength={20000} defaultValue={defaults.content} />
              <span className="hint">改行はそのまま表示されます。URL は自動でリンクになります。</span>
            </td>
          </tr>
          <tr>
            <th scope="row">写真</th>
            <td>
              <PhotoPicker name="images" defaultUrls={defaults.images} onBusyChange={onPhotoBusy} onDiscard={onDiscard} />
            </td>
          </tr>
          <tr>
            <th scope="row">動画</th>
            <td>
              <VideoPicker name="videoUrls" defaultVideos={defaults.videos} onBusyChange={onVideoBusy} onDiscard={onDiscard} />
            </td>
          </tr>
          <tr>
            <th scope="row">
              <label htmlFor="post-youtube">YouTube</label>
            </th>
            <td>
              <textarea id="post-youtube" name="youtubeUrls" rows={2} defaultValue={defaults.youtubeUrls.join('\n')} placeholder="https://www.youtube.com/watch?v=..." />
              <span className="hint">YouTube の URL を、1行に1つずつ書きます。</span>
            </td>
          </tr>
          <tr>
            <th scope="row">参加メンバー</th>
            <td>
              <p className="hint" style={{ marginBottom: 6 }}>
                {checked.size}名を選択中
                <span className="sep">|</span>
                <button type="button" className="linklike" onClick={() => setChecked(new Set(members.map((m) => m.id)))}>
                  全員を選ぶ
                </button>
                <span className="sep">|</span>
                <button type="button" className="linklike" onClick={() => setChecked(new Set())}>
                  すべて外す
                </button>
              </p>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '4px 12px' }}>
                {members.map((member) => (
                  <label key={member.id} style={{ display: 'block', padding: '3px 0' }}>
                    <input type="checkbox" name="participantIds" value={member.id} checked={checked.has(member.id)} onChange={(event) => toggle(member.id, event.target.checked)} />{' '}
                    {displayName(member)}
                  </label>
                ))}
              </div>
            </td>
          </tr>
        </tbody>
      </table>

      {busy && (
        <p className="note" role="status">
          写真・動画の送信が終わると、保存できるようになります。
        </p>
      )}
      <div className="button-row">
        <SubmitButton className="btn btn-primary" name="intent" value="publish" pendingLabel="保存中…" disabled={busy}>
          {published ? '更新する' : '公開する'}
        </SubmitButton>
        {!published && (
          <SubmitButton name="intent" value="draft" pendingLabel="保存中…" disabled={busy}>
            下書きとして保存
          </SubmitButton>
        )}
        <Link href={cancelHref}>やめる</Link>
      </div>
      {!published && <p className="meta">公開すると、メール通知を受け取る設定のメンバーにお知らせが届きます。下書きは管理者にしか見えません。</p>}
    </form>
  )
}
