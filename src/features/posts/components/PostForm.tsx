'use client'

import Link from 'next/link'
import { useCallback, useState } from 'react'
import { EMPTY_FORM_STATE } from '@/lib/form-state'
import { FormError } from '@/components/FormError'
import { ignoreEnter } from '@/components/ignore-enter'
import { SubmitButton } from '@/components/SubmitButton'
import { useFormAction } from '@/components/useFormAction'
import { displayName, type PersonRef } from '@/features/members/members.types'
import { PhotoPicker } from '@/features/media/components/PhotoPicker'
import { VideoPicker, type ExistingVideo } from '@/features/media/components/VideoPicker'
import { detachNote } from '@/features/youtube/youtube.logic'
import { discardUnsavedMediaAction, savePostAction } from '../posts.actions'
import { extractYouTubeId } from '../posts.logic'
import type { PostSource, PostStatus } from '../posts.types'
import { VIDEO_DESTINATIONS } from './video-destinations'

type PostFormDefaults = {
  /** 編集のときだけ入る */
  id: string | null
  /** 編集のときだけ入る。画面を開いた時点の版（ほかの人の更新に気づくため） */
  version: string | null
  title: string
  content: string
  /** 手で貼った YouTube の URL（サイトから上げた動画は videos に入る） */
  youtubeUrls: string[]
  images: string[]
  videos: ExistingVideo[]
  participantIds: string[]
  /** いまの状態。新規作成のときは null */
  status: PostStatus | null
  source: PostSource | null
}

type Props = {
  defaults: PostFormDefaults
  members: PersonRef[]
  /** YouTube との接続。つないでいなければ、動画はサイトの保存先へ送る */
  youtube: 'none' | 'ready' | 'expired'
  /** 「キャンセル」を押したときの戻り先 */
  cancelHref: string
}

/** 活動報告の作成・編集フォーム */
export function PostForm({ defaults, members, youtube, cancelHref }: Props) {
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
    <form {...form} onKeyDown={ignoreEnter}>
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
              <span className="hint">URL はリンクになります。</span>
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
              <VideoPicker
                destination={youtube === 'expired' ? null : VIDEO_DESTINATIONS[youtube === 'ready' ? 'youtube' : 'site']}
                defaultVideos={defaults.videos}
                onBusyChange={onVideoBusy}
                onDiscard={onDiscard}
              />
              {defaults.videos.length > 0 && (
                <span className="hint">{detachNote(youtube, defaults.videos.some((video) => extractYouTubeId(video.url) !== null))}</span>
              )}
              {youtube === 'expired' && (
                <p className="note-error">
                  YouTube との接続が切れているため、動画を上げられません。サイト管理者が「<Link href="/posts/videos">動画の管理</Link>」でつなぎ直してください。
                </p>
              )}
            </td>
          </tr>
          <tr>
            <th scope="row">
              <label htmlFor="post-youtube">YouTube の URL</label>
            </th>
            <td>
              <textarea id="post-youtube" name="youtubeUrls" rows={2} defaultValue={defaults.youtubeUrls.join('\n')} placeholder="https://www.youtube.com/watch?v=..." />
              <span className="hint">すでに YouTube にある動画（1行に1つ）</span>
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
              <div className="check-grid">
                {members.map((member) => (
                  <label key={member.id} className="check">
                    <input type="checkbox" name="participantIds" value={member.id} checked={checked.has(member.id)} onChange={(event) => toggle(member.id, event.target.checked)} />
                    <span>{displayName(member)}</span>
                  </label>
                ))}
              </div>
            </td>
          </tr>
        </tbody>
      </table>

      {busy && (
        <p className="note" role="status">
          写真・動画の送信が終わるまで保存できません。
        </p>
      )}
      <div className="button-row">
        <SubmitButton className="btn btn-primary" name="intent" value="publish" pendingLabel="保存中…" disabled={busy}>
          {published ? '更新する' : '公開する'}
        </SubmitButton>
        {!published && (
          <SubmitButton name="intent" value="draft" pendingLabel="保存中…" disabled={busy}>
            下書き保存
          </SubmitButton>
        )}
        <Link href={cancelHref}>キャンセル</Link>
      </div>
      {!published && <p className="meta">公開するとメンバーにお知らせメールが届きます。下書きは管理者にだけ見えます。</p>}
    </form>
  )
}
