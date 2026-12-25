import { NextResponse, type NextRequest } from 'next/server'
import { isCronRequest } from '@/lib/cron'
import { runScheduledBackup } from '@/features/backup/backup.service'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** 毎日の自動バックアップ（vercel.json の crons から呼ばれる） */
export async function GET(request: NextRequest) {
  if (!isCronRequest(request.headers.get('authorization'))) return NextResponse.json({ error: '許可されていません' }, { status: 401 })
  try {
    const entry = await runScheduledBackup(new Date())
    return NextResponse.json({ saved: entry.key })
  } catch {
    // 詳しい内容は service が記録し、サイト管理者にも知らせている。ここでは Vercel の一覧に「失敗」と出るようにするだけ
    return NextResponse.json({ error: '保存できませんでした' }, { status: 500 })
  }
}
