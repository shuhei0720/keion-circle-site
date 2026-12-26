import { NextResponse } from 'next/server'
import { runScheduledBackup } from '@/features/backup/backup.service'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * 毎日の自動バックアップ（vercel.json の crons から呼ばれる）。
 * 合い言葉は使わない（設定の手間を無くすため）。だれが何度呼んでも、起きるのは「1日1回の保存」だけで、中身も名前も失敗の理由も返さない
 */
export async function GET() {
  try {
    const entry = await runScheduledBackup(new Date())
    return NextResponse.json({ saved: entry !== null })
  } catch {
    // 詳しい内容は service が記録し、サイト管理者にも知らせている。ここでは Vercel の一覧に「失敗」と出るようにする
    return NextResponse.json({ error: '保存できませんでした' }, { status: 500 })
  }
}
