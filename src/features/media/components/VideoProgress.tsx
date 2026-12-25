'use client'

import { formatBytes, formatRemaining } from '../media.logic'
import type { VideoUploadProgress } from '../upload/video-upload'

const PHASE_LABEL: Record<VideoUploadProgress['phase'], string> = {
  checking: '動画を調べています',
  converting: '再生しやすい形に変換しながら送信しています',
  sending: '送信しています',
  finishing: '仕上げています',
}

/** 動画の変換・送信の進み具合（棒・割合・残り時間の目安） */
export function VideoProgress({ name, progress }: { name: string; progress: VideoUploadProgress | null }) {
  const ratio = progress?.ratio ?? 0
  const elapsed = progress?.elapsed ?? 0
  const remaining = ratio > 0.03 && elapsed > 5 ? formatRemaining((elapsed * (1 - ratio)) / ratio) : ''
  return (
    <div role="status">
      <progress className="progress" max={1} value={ratio} aria-label={`${name} の進み具合`} />
      <div className="meta">
        {PHASE_LABEL[progress?.phase ?? 'checking']}… {Math.floor(ratio * 100)}%
        {remaining && `（残り ${remaining}）`}
        {progress && progress.sentBytes > 0 && ` ／ 送信済み ${formatBytes(progress.sentBytes)}`}
      </div>
    </div>
  )
}
