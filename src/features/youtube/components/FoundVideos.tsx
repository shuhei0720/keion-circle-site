'use client'

import { useId, useState } from 'react'
import type { FoundVideo } from '../youtube.types'

/** 曲名で見つかった動画。どれを入れたかを題名で見せて、ほかの動画に替えられるようにする */
export function FoundVideos({ videos, onChoose }: { videos: FoundVideo[]; onChoose: (url: string) => void }) {
  const id = useId()
  const [chosen, setChosen] = useState(videos[0])
  return (
    <>
      <label className="hint" htmlFor={id}>
        入れた動画
      </label>
      <div className="song-url">
        <select
          id={id}
          value={chosen.url}
          onChange={(event) => {
            const video = videos[event.target.selectedIndex]
            setChosen(video)
            onChoose(video.url)
          }}
        >
          {videos.map((video) => (
            <option key={video.url} value={video.url}>
              {video.title}（{video.channel}）
            </option>
          ))}
        </select>
        <a className="btn btn-small" href={chosen.url} target="_blank" rel="noopener noreferrer">
          見る
        </a>
      </div>
    </>
  )
}
