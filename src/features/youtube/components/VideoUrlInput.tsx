'use client'

import { useEffect, useRef, type ComponentProps } from 'react'
import type { useVideoSearch } from './useVideoSearch'
import { VideoSearchNotice } from './VideoSearchNotice'

type Props = Omit<ComponentProps<'input'>, 'ref' | 'type'> & {
  video: ReturnType<typeof useVideoSearch>
  /** 「曲名で探す」を押したときに探す言葉。曲名がまだ無ければ空 */
  query: () => string
}

/** 動画の URL の欄と「曲名で探す」。見つかった動画は、下の欄で替えられる */
export function VideoUrlInput({ video, query, onChange, ...props }: Props) {
  const input = useRef<HTMLInputElement>(null)
  // 探している間に保存すると、動画の無い曲になる。ブラウザに送信を止めさせる
  useEffect(() => input.current!.setCustomValidity(video.searching ? '動画を検索中。終わってから押してください。' : ''), [video.searching])
  return (
    <>
      <div className="song-url">
        <input
          {...props}
          ref={input}
          type="url"
          onChange={(event) => {
            video.clear()
            onChange?.(event)
          }}
        />
        <button type="button" className="btn btn-small" onClick={() => video.find(query())} disabled={video.searching}>
          {video.searching ? '検索中…' : '曲名で探す'}
        </button>
      </div>
      {video.result && <VideoSearchNotice result={video.result} onChoose={video.choose} />}
    </>
  )
}
