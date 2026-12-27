'use client'

import { useRef, useState } from 'react'
import { FormError } from '@/components/FormError'
import { SubmitButton } from '@/components/SubmitButton'
import { useFormAction } from '@/components/useFormAction'
import { EMPTY_FORM_STATE, type FormAction } from '@/lib/form-state'
import { formatDuration } from '@/features/media/media.logic'
import type { VideoHandle } from '@/features/media/media.types'
import { parseStart } from '../post-songs.logic'
import type { PlayableVideo, SongChoices, VideoSong } from '../post-songs.types'
import { PostVideoPlayer } from './PostVideoPlayer'
import { VideoSongList } from './VideoSongList'
import { VideoSongsEditor, type DraftSong } from './VideoSongsEditor'

type Props = {
  videos: PlayableVideo[]
  songs: VideoSong[]
  /** 曲を直せる人（管理者）にだけ渡す。choices は、付けられる曲（無ければ、付いている曲を直すだけ） */
  editor: { choices: SongChoices | null; action: FormAction } | null
  /** サイトに保存した動画の、ダウンロードのリンクを出すか */
  canDownload: boolean
}

/** 報告の動画と、動画に付いた曲。曲を押すと、そこから再生する。管理者は、再生しながら曲を付けられる */
export function PostVideos({ videos, songs, editor, canDownload }: Props) {
  const players = useRef(new Map<string, VideoHandle>())
  // 直している途中の曲。直していなければ null
  const [draft, setDraft] = useState<DraftSong[] | null>(null)
  // 直しはじめたときに付いていた曲。開いている間に songs が新しくなっても、ほかの人の変更に気づけるように変えない
  const [base, setBase] = useState<VideoSong[]>([])
  const [problem, setProblem] = useState<string | null>(null)
  // 付いた行は、棒の下に隠れることがあるので、押した結果を棒にも出す
  const [added, setAdded] = useState('')
  const [state, form, saving] = useFormAction(editor?.action ?? (async () => EMPTY_FORM_STATE), EMPTY_FORM_STATE)
  const [seen, setSeen] = useState(state)
  if (state !== seen) {
    setSeen(state)
    setProblem(state.error ?? null)
    if (state.saved) setDraft(null)
  }

  const start = () => {
    setProblem(null)
    setAdded('')
    setBase(songs)
    setDraft(songs.map((song) => ({ ...song, key: crypto.randomUUID(), text: formatDuration(song.start) })))
  }

  function add(video: PlayableVideo, title: string) {
    const position = Math.floor(players.current.get(video.url)?.now() ?? 0)
    const same = draft!.find((song) => song.videoUrl === video.url && parseStart(song.text) === position)
    setAdded(same ? '' : `「${title}」を ${formatDuration(position)} に付けました`)
    if (same) return setProblem(`${formatDuration(position)} には「${same.title}」が付いています。動画を再生して、次の曲が始まったら押してください。`)
    setProblem(null)
    setDraft([...draft!, { videoUrl: video.url, title, start: position, text: formatDuration(position), key: crypto.randomUUID() }])
  }

  function change(key: string, text: string) {
    setProblem(null)
    setDraft(draft!.map((song) => (song.key === key ? { ...song, text, start: parseStart(text) ?? -1 } : song)))
  }

  function remove(key: string) {
    setProblem(null)
    setDraft(draft!.filter((song) => song.key !== key))
  }

  return (
    <>
      {videos.map((video) => (
        <div key={video.url} className="post-video">
          <PostVideoPlayer
            video={video}
            ref={(handle) => {
              if (handle) players.current.set(video.url, handle)
              else players.current.delete(video.url)
            }}
          />
          {canDownload && video.info && (
            <p className="meta">
              <a href={`/api/media/download?url=${encodeURIComponent(video.url)}`}>{video.label} をダウンロード</a>
            </p>
          )}
          {draft && editor ? (
            <VideoSongsEditor
              label={video.label}
              titles={editor.choices?.titles ?? []}
              songs={draft.filter((song) => song.videoUrl === video.url)}
              saving={saving}
              onAdd={(title) => add(video, title)}
              onChange={change}
              onRemove={remove}
              onPlay={(seconds) => players.current.get(video.url)?.playFrom(seconds)}
            />
          ) : (
            <VideoSongList songs={songs.filter((song) => song.videoUrl === video.url)} onPlay={(seconds) => players.current.get(video.url)?.playFrom(seconds)} />
          )}
        </div>
      ))}
      {editor && !draft && (
        <p className="button-row">
          <button type="button" className="btn btn-small" onClick={start}>
            {songs.length > 0 ? '動画の曲を直す' : '動画に曲を付ける'}
          </button>
        </p>
      )}
      {editor?.choices && draft && <p className="meta">曲は「{editor.choices.eventTitle}」の課題曲。新しく付くと、弾いた人に知らせが届く。</p>}
      {editor && draft && (
        <form {...form} className="vote-bar video-songs-bar">
          <FormError message={problem} />
          <span role="status" className="meta">
            {added}
          </span>
          <input type="hidden" name="songs" value={JSON.stringify(draft.map(({ videoUrl, title, start }) => ({ videoUrl, title, start })))} />
          <input type="hidden" name="base" value={JSON.stringify(base)} />
          <button type="button" className="linklike" onClick={() => setDraft(null)}>
            やめる
          </button>
          <SubmitButton className="btn btn-primary" pendingLabel="保存中…">
            曲を保存
          </SubmitButton>
        </form>
      )}
    </>
  )
}
