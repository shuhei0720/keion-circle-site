import { NextResponse } from 'next/server'
import { log } from '@/lib/logging/logger'
import { runScheduledBackup } from '@/features/backup/backup.service'
import { syncThumbnailsDaily } from '@/features/posts/post-thumbnails.service'
import { switchMovedVideosDaily } from '@/features/posts/post-video-move.service'
import { keepYouTubeConnection } from '@/features/youtube/youtube-connection.service'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

/**
 * 毎日の自動バックアップと、YouTube の接続の維持、YouTube へ移した動画の入れ替え、動画のサムネ（vercel.json の crons から呼ばれる）。
 * 合い言葉は使わない（設定の手間を無くすため）。だれが何度呼んでも、起きるのは「1日1回の保存」「1日1回の接続の確認」「1日1回の入れ替え」「1日1回のサムネの付け直し」だけで、中身も名前も失敗の理由も返さない
 */
export async function GET() {
  const now = new Date()
  const response = await saveBackup(now)
  // バックアップを先に済ませる。YouTube やメールの返事が遅くても、その日の分が取れなくならないように
  await keepYouTubeConnection(now).catch((err) => log.error('cron.keepYouTube', err))
  await switchMovedVideosDaily(now).catch((err) => log.error('cron.switchVideos', err))
  await syncThumbnailsDaily(now).catch((err) => log.error('cron.thumbnails', err))
  return response
}

async function saveBackup(now: Date): Promise<NextResponse> {
  try {
    const entry = await runScheduledBackup(now)
    return NextResponse.json({ saved: entry !== null })
  } catch {
    // 詳しい内容は service が記録し、サイト管理者にも知らせている。ここでは Vercel の一覧に「失敗」と出るようにする
    return NextResponse.json({ error: '保存できませんでした' }, { status: 500 })
  }
}
