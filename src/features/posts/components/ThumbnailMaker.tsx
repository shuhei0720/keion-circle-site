'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useRef } from 'react'
import { UploadError } from '@/features/media/upload/upload-api'
import { takePhotosFromOriginal } from '@/features/youtube/thumbnail/take-photos'
import { callUploads } from '@/features/youtube/upload/youtube-upload'
import { limitNotice } from '../posts.logic'
import { useVideoJobs, type VideoTarget } from './useVideoJobs'
import { VideoJobList } from './VideoJobList'

const FAILED = 'サムネを付けられませんでした。通信状態を確認してやり直してください。'

/** 一覧が長いと、上の知らせは画面の外にある */
const reveal = (notice: HTMLElement | null) => notice?.scrollIntoView({ block: 'nearest' })

/** サムネの付いていない動画。url は一覧での見分け用（YouTube の URL） */
export type BareVideo = VideoTarget & {
  id: string
  /** 写真を取る、元の動画。もう保存先に無い・写真は取ってあるときは null */
  original: string | null
}

/** すでに YouTube にある動画から写真を取って、サムネを付ける */
export function ThumbnailMaker({ videos }: { videos: BareVideo[] }) {
  const router = useRouter()
  /** 最後まで読み込めなかった動画。次は、取れた分で進める */
  const unreadable = useRef(new Set<string>())
  // 続けて処理している間に、写真を取り終えた動画が増える。いつも最新の一覧を見る
  const latest = useRef(videos)
  useEffect(() => {
    latest.current = videos
  }, [videos])
  const jobs = useVideoJobs(videos, {
    failedText: FAILED,
    onFailure: 'next',
    run: async (video, { signal, onProgress }) => {
      const { id } = video
      const startedAt = Date.now()
      const report = (phase: 'checking' | 'finishing', ratio: number) => onProgress({ phase, ratio, sentBytes: 0, elapsed: (Date.now() - startedAt) / 1000 })
      // 接続が切れると、一覧そのものが空になる。そのときは、はじめに渡された元の動画から取る
      const { original } = latest.current.find((one) => one.id === id) ?? video
      const options = { signal, retried: unreadable.current.has(id), onProgress: (ratio: number) => report('checking', ratio * 0.9) }
      // 写真を渡さなければ、サーバーが、取ってある写真か YouTube の画像を使う
      const taken = original
        ? await takePhotosFromOriginal(original, options).catch((err) => {
            // 「中止」は数えない。数えると、押し直したときに、途中までの写真で済ませてしまう
            if (err instanceof UploadError) unreadable.current.add(id)
            throw err
          })
        : null
      report('finishing', 0.9)
      const { later } = await callUploads<{ later: boolean }>({ action: 'photos', videoId: id, ...(taken ?? { photos: null }) }, signal, 3).catch((err) => {
        // YouTube との接続が切れたときなども、写真は取り終えている。電波が切れているときに読み直すと、画面ごと消える
        if (err instanceof UploadError && !err.retryable) router.refresh()
        throw err
      })
      // 下の一覧に「サムネを変える」を出す
      router.refresh()
      return { later }
    },
  })
  if (jobs.items.length === 0) return null
  const notice = jobs.busy ? null : limitNotice(jobs.items.filter(({ state }) => state === 'later').length, jobs.rest.length)
  return (
    <>
      <h2 className="section-title">サムネの無い動画</h2>
      {jobs.rest.length > 0 && !jobs.busy && (
        <p style={{ marginBottom: 8 }}>動画から写真を選び、曲名と日付を入れて YouTube に付けます。{videos.some(({ original }) => original) && '元の動画を読み込むので、Wi-Fi につないでください。'}</p>
      )}
      <VideoJobList jobs={jobs} verb="付ける" busyText="サムネを付けています。" note={({ state }) => (state === 'later' ? '写真は取りました' : null)} doneText={() => '付けました'}>
        {notice && (
          <p ref={reveal} className="note" role="status" style={{ marginTop: 12 }}>
            <strong>YouTube の上限で、いまはここまでです。</strong>
            <br />
            {notice}
          </p>
        )}
      </VideoJobList>
    </>
  )
}
