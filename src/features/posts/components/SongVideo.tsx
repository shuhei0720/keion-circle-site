'use client'

import { useRef } from 'react'
import type { VideoHandle } from '@/features/media/media.types'
import { InstrumentMarks } from '@/features/members/components/InstrumentMarks'
import type { OwnVideo } from '../post-songs.types'
import { PostVideoPlayer } from './PostVideoPlayer'
import { VideoSongList } from './VideoSongList'

/** 担当した曲の入った動画。はじめは、1つめの曲から再生する */
export function SongVideo({ video, songs }: Pick<OwnVideo, 'video' | 'songs'>) {
  const player = useRef<VideoHandle>(null)
  return (
    <div className="post-video">
      <PostVideoPlayer video={video} start={songs[0].start} ref={player} />
      <VideoSongList songs={songs.map(({ title, start, instruments }) => ({ title, start, note: <InstrumentMarks names={instruments} /> }))} onPlay={(seconds) => player.current?.playFrom(seconds)} />
    </div>
  )
}
