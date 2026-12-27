'use client'

import type { Ref } from 'react'
import { LazyVideo } from '@/features/media/components/LazyVideo'
import { LiteYouTube } from '@/features/media/components/LiteYouTube'
import type { VideoHandle } from '@/features/media/media.types'
import type { PlayableVideo } from '../post-songs.types'

/** 報告の動画1本。YouTube と、サイトに保存した動画で、部品を分ける */
export function PostVideoPlayer({ video, start, ref }: { video: PlayableVideo; start?: number; ref?: Ref<VideoHandle> }) {
  if (video.youtubeId !== null) return <LiteYouTube videoId={video.youtubeId} label={video.label} start={start} ref={ref} />
  return <LazyVideo video={video.info} label={video.label} start={start} ref={ref} />
}
