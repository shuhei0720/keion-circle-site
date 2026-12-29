'use client'

import { CancelLink } from '@/components/CancelLink'
import { FormError } from '@/components/FormError'
import { ignoreEnter } from '@/components/ignore-enter'
import { SubmitButton } from '@/components/SubmitButton'
import { useFormAction } from '@/components/useFormAction'
import { SongTitleInput } from '@/features/schedule/components/SongTitleInput'
import { useVideoSearch } from '@/features/youtube/components/useVideoSearch'
import { VideoUrlInput } from '@/features/youtube/components/VideoUrlInput'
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
  const song = editing?.song

  const read = (name: string) => String(new FormData(form.ref.current!).get(name)).trim()
  const fill = (name: string, value: string) => {
    const field = form.ref.current?.elements.namedItem(name)
    if (field instanceof HTMLInputElement) field.value = value
  }

  const video = useVideoSearch((url) => fill('youtubeUrl', url))
  const query = () => read('title') && `${read('title')} ${read('artist')}`

  return (
    <form {...form} onKeyDown={ignoreEnter} onReset={video.clear}>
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
              <SongTitleInput
                id="song-title"
                name="title"
                required
                maxLength={100}
                defaultValue={song?.title}
                onChange={video.stop}
                onPick={({ title, artist, seconds }) => {
                  fill('title', title)
                  fill('artist', artist)
                  fill('length', seconds ? formatLength(seconds) : '')
                  // 前の曲の動画が残らないように、空にしてから探す
                  fill('youtubeUrl', '')
                  void video.find(query())
                }}
              />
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
              <VideoUrlInput id="song-youtube" name="youtubeUrl" defaultValue={song?.youtubeUrl ?? ''} video={video} query={query} />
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
        {editing && <CancelLink href={editing.cancelHref} />}
      </div>
    </form>
  )
}
