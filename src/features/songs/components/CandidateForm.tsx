'use client'

import Link from 'next/link'
import { useRef, useState } from 'react'
import { FormError } from '@/components/FormError'
import { ignoreEnter } from '@/components/ignore-enter'
import { SubmitButton } from '@/components/SubmitButton'
import { useFormAction } from '@/components/useFormAction'
import { VideoSearchNotice } from '@/features/youtube/components/VideoSearchNotice'
import { searchVideo, type VideoSearchResult } from '@/features/youtube/search.client'
import { formatLength } from '../songs.logic'
import type { CandidateInput, SongFormState } from '../songs.types'

type Props = {
  action: (prev: SongFormState, formData: FormData) => Promise<SongFormState>
  /** 直すときだけ。いまの内容と、やめたときの行き先 */
  editing?: { song: CandidateInput; cancelHref: string }
}

/** 候補を1曲出す・直すフォーム */
export function CandidateForm({ action, editing }: Props) {
  const [state, form] = useFormAction<SongFormState>(action, { error: null })
  const url = useRef<HTMLInputElement>(null)
  const [searching, setSearching] = useState(false)
  const [result, setResult] = useState<VideoSearchResult | null>(null)
  const song = editing?.song

  async function search() {
    const read = (name: string) => String(new FormData(form.ref.current!).get(name)).trim()
    const [title, artist, before] = [read('title'), read('artist'), read('youtubeUrl')]
    setSearching(true)
    setResult(null)
    const found = await searchVideo(title && `${title} ${artist}`)
    setSearching(false)
    // 待っている間に、別の曲へ移ったか、URL を自分で入れていたら、上書きしない
    if (!form.ref.current || read('title') !== title || (artist && read('artist') !== artist) || read('youtubeUrl') !== before) return
    if ('url' in found && url.current) url.current.value = found.url
    setResult(found)
  }

  return (
    <form {...form} onKeyDown={ignoreEnter}>
      <FormError message={state.error} />
      {!state.error && state.message && (
        <p className="note" role="status">
          {state.message}
        </p>
      )}
      <table className="form-table">
        <tbody>
          <tr>
            <th scope="row">
              <label htmlFor="song-title">曲名</label>
              <span className="required">必須</span>
            </th>
            <td>
              <input id="song-title" name="title" type="text" required maxLength={100} defaultValue={song?.title} />
            </td>
          </tr>
          <tr>
            <th scope="row">
              <label htmlFor="song-artist">アーティスト</label>
            </th>
            <td>
              <input id="song-artist" name="artist" type="text" maxLength={100} defaultValue={song?.artist ?? ''} />
            </td>
          </tr>
          <tr>
            <th scope="row">
              <label htmlFor="song-youtube">動画の URL</label>
            </th>
            <td>
              <div className="song-url">
                <input id="song-youtube" ref={url} name="youtubeUrl" type="url" defaultValue={song?.youtubeUrl ?? ''} />
                <button type="button" className="btn btn-small" onClick={search} disabled={searching}>
                  {searching ? '検索中…' : '曲名で探す'}
                </button>
              </div>
              {result && !('url' in result) && (
                <p className="note-error" role="alert">
                  <VideoSearchNotice result={result} />
                </p>
              )}
            </td>
          </tr>
          <tr>
            <th scope="row">そのほか</th>
            <td>
              {/* 閉じた中に正しくない欄があると、ブラウザは何も言わずに送信をやめるので、開いて見せる */}
              <details open={Boolean(song?.lyricsUrl || song?.seconds || song?.note)} onInvalidCapture={(event) => (event.currentTarget.open = true)}>
                <summary>歌詞・曲の長さ・ひとこと</summary>
                <label className="hint" htmlFor="song-lyrics">
                  歌詞の URL
                </label>
                <input id="song-lyrics" name="lyricsUrl" type="url" defaultValue={song?.lyricsUrl ?? ''} />
                <label className="hint" htmlFor="song-length">
                  曲の長さ（例: 4:30）
                </label>
                <input id="song-length" name="length" type="text" maxLength={10} defaultValue={song?.seconds ? formatLength(song.seconds) : ''} style={{ width: '7em' }} />
                <label className="hint" htmlFor="song-note">
                  ひとこと
                </label>
                <input id="song-note" name="note" type="text" maxLength={200} defaultValue={song?.note ?? ''} />
              </details>
            </td>
          </tr>
        </tbody>
      </table>
      <div className="button-row">
        <SubmitButton className={editing ? 'btn btn-primary' : 'btn'} pendingLabel="保存中…">
          {editing ? '更新する' : '候補に足す'}
        </SubmitButton>
        {editing && <Link href={editing.cancelHref}>キャンセル</Link>}
      </div>
    </form>
  )
}
