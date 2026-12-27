'use client'

import { FormError } from '@/components/FormError'
import { SubmitButton } from '@/components/SubmitButton'
import { useFormAction } from '@/components/useFormAction'
import type { SongFormState } from '../songs.types'

/** 表などから貼り付けて、候補をまとめて出すフォーム */
export function PasteSongsForm({ action }: { action: (prev: SongFormState, formData: FormData) => Promise<SongFormState> }) {
  const [state, form] = useFormAction<SongFormState>(action, { error: null })
  return (
    // 画面の準備が終わる前に押すと、ページが作り直される。そのときも結果が見えるように、開いておく
    <details className="paste-songs" open={Boolean(state.error || state.message)}>
      <summary>まとめて貼る</summary>
      <form {...form}>
        <FormError message={state.error} />
        {!state.error && state.message && (
          <p className="note" role="status">
            {state.message}
          </p>
        )}
        <label htmlFor="song-lines">1行に1曲ずつ書く。エクセルの表も貼れる（「曲名」などの見出しの行から選んで写す）。</label>
        <textarea id="song-lines" name="songs" rows={6} required maxLength={50_000} placeholder={'曲名 / アーティスト / 動画の URL\n曲名 / アーティスト'} />
        <div className="button-row">
          <SubmitButton pendingLabel="保存中…">まとめて足す</SubmitButton>
        </div>
      </form>
    </details>
  )
}
