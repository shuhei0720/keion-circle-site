'use client'

import { useRef } from 'react'
import { formatBytes } from '@/features/media/media.logic'
import { UploadError, withRetry } from '@/features/media/upload/upload-api'
import { reconvertVideo, type VideoUploadResult } from '@/features/media/upload/video-upload'
import { discardUnsavedMediaAction, registerLightVideoAction } from '../posts.actions'
import { useVideoJobs, type VideoTarget } from './useVideoJobs'
import { VideoJobList } from './VideoJobList'

type LightenTarget = VideoTarget & { bytes: number | null }

const FAILED = '処理できませんでした。通信状態を確認してやり直してください。'
const REGISTER_FAILED = '軽くした動画を登録できませんでした。通信状態を確認して「軽くする」を押すと、続きから始まります。'

/** 保存済みの動画を、このブラウザの中で軽くして、再生用として登録する */
export function VideoLightener({ videos }: { videos: LightenTarget[] }) {
  // 送り終えたが、まだ登録できていない軽い動画（やり直すときに、変換からやり直さないため）
  const sent = useRef(new Map<string, VideoUploadResult>())

  const jobs = useVideoJobs(videos, {
    failedText: FAILED,
    onFailure: 'next',
    run: async ({ url }, { signal, onProgress }) => {
      const light = sent.current.get(url) ?? (await reconvertVideo(url, { signal, onProgress }))
      sent.current.set(url, light)
      const { error } = await withRetry(
        () =>
          registerLightVideoAction(url, light.url).catch(() => {
            throw new UploadError(REGISTER_FAILED, { retryable: true })
          }),
        { signal }
      )
      sent.current.delete(url)
      // 登録できなかった動画は、保存先に残さない
      if (error) void discardUnsavedMediaAction([light.url]).catch(() => undefined)
      return { error, newBytes: light.bytes }
    },
  })
  const restBytes = jobs.rest.reduce((sum, item) => sum + (item.bytes ?? 0), 0)

  if (jobs.items.length === 0) return null
  return (
    <VideoJobList
      jobs={jobs}
      verb="軽くする"
      busyText="処理中です。"
      note={({ bytes }) => (bytes === null ? null : formatBytes(bytes))}
      doneText={({ bytes, newBytes }) => (
        <>
          <strong>軽くしました</strong>
          {newBytes !== null && `（${bytes !== null ? `${formatBytes(bytes)} → ` : ''}${formatBytes(newBytes)}）`}
        </>
      )}
    >
      {!jobs.busy && restBytes > 0 && <p className="meta">合計 {formatBytes(restBytes)}</p>}
    </VideoJobList>
  )
}
