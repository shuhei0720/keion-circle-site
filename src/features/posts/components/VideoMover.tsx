'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { UploadError } from '@/features/media/upload/upload-api'
import { forgetMoveSession, savedMoveSession, tidyMoveSessions, type MoveOwner } from '@/features/youtube/upload/move-session'
import { moveToYouTube, type MoveSession } from '@/features/youtube/upload/youtube-move'
import { switchMovedVideosAction } from '../posts.actions'
import { useVideoJobs, type VideoTarget } from './useVideoJobs'
import { VideoJobList } from './VideoJobList'

const FAILED = '移せませんでした。通信状態を確認してやり直してください。'
/** YouTube の処理が終わったかを聞く間隔 */
const CHECK_MS = 20_000

type Props = {
  videos: VideoTarget[]
  owner: MoveOwner
  /** 送り終えて、YouTube の処理を待っている動画の数 */
  waiting: number
  /** 入れ替わったあとで再生できなくなった動画があるか（開いたときに、元の動画に戻す） */
  recheck: boolean
}

/** サイトに保存した動画を、YouTube へ移す */
export function VideoMover({ videos, owner, waiting: initialWaiting, recheck }: Props) {
  const [waiting, setWaiting] = useState(initialWaiting)
  // 動画ごとの送信用 URL。通信が切れて止まっても、画面が読み込み直されても、押し直せば続きから送れる
  const sessions = useRef(new Map<string, MoveSession>())
  const router = useRouter()

  const jobs = useVideoJobs(videos, {
    failedText: FAILED,
    onFailure: 'stop',
    run: async ({ url }, options) => {
      const session = sessions.current.get(url) ?? savedMoveSession(url, owner)
      sessions.current.set(url, session)
      try {
        await moveToYouTube(url, session, options)
      } catch (err) {
        // 断られた URL を残すと、読み込み直しても同じ所で失敗する
        if (err instanceof UploadError && !err.retryable) forgetMoveSession(url)
        throw err
      }
      session.uploadUrl = null
      setWaiting((current) => current + 1)
      return {}
    },
  })

  const { userId, channelId } = owner
  useEffect(() => {
    tidyMoveSessions(
      videos.map(({ url }) => url),
      { userId, channelId }
    )
  }, [videos, userId, channelId])

  // YouTube の処理が終わった動画から、報告の動画を入れ替える。聞けなかったら、次の回に聞き直す
  useEffect(() => {
    if (waiting === 0 && !recheck) return
    let closed = false
    const check = async () => {
      const result = await switchMovedVideosAction().catch(() => null)
      if (closed || !result) return
      // 止められて入れ替わらなかったときも、理由を下の一覧に出す
      if (result.waiting !== waiting) router.refresh()
      setWaiting(result.waiting)
    }
    void check()
    const timer = waiting > 0 ? setInterval(() => void check(), CHECK_MS) : undefined
    return () => {
      closed = true
      clearInterval(timer)
    }
  }, [waiting, recheck, router])

  return (
    <>
      {jobs.rest.length > 0 && !jobs.busy && (
        <ul className="dot-list" style={{ margin: '8px 0 16px' }}>
          <li>サイトから YouTube へ直接送ります。スマホの通信量はほとんど使いません。</li>
          <li>YouTube の処理が終わると、報告の動画が入れ替わります。サイトからのダウンロードはできなくなります。</li>
          <li>元の動画はサイトの保存先に残ります。確かめたあとで消せます。</li>
        </ul>
      )}
      <VideoJobList jobs={jobs} verb="移す" busyText="移しています。" doneText={() => '移しました'}>
        {waiting > 0 && (
          <p className="note" role="status">
            YouTube で処理中: {waiting}本。終わると、報告の動画が入れ替わります。
            <br />
            この画面を閉じても、次に開いたときに入れ替わります。開かなくても、毎朝1回確かめます。
          </p>
        )}
      </VideoJobList>
    </>
  )
}
