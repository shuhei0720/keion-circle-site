import type { Metadata } from 'next'
import { cookies, headers } from 'next/headers'
import { isAiConfigured } from '@/lib/ai'
import { isAdminRole, isSiteAdminRole } from '@/lib/roles'
import { requireUser } from '@/lib/session'
import { KeepInput } from '@/components/KeepInput'
import { AssistantChat } from '@/features/assistant/components/AssistantChat'
import { exampleRequests } from '@/features/assistant/assistant.logic'
import { DEVICE_COOKIE } from '@/features/assistant/usage.logic'
import { getUsage, originOf } from '@/features/assistant/usage.service'
import { youtubeState } from '@/features/youtube/youtube-connection.service'

export const metadata: Metadata = { title: 'AIに頼む' }

export default async function AssistantPage() {
  const user = await requireUser('/assistant')
  if (!isAiConfigured()) {
    return (
      <>
        <h1 className="page-title">AIに頼む</h1>
        <p>この機能は使えません。</p>
        {isSiteAdminRole(user.role) && (
          <>
            <h2 className="section-title">設定の手順（サイト管理者用）</h2>
            <ol className="step-list">
              <li>
                <a href="https://platform.claude.com/" target="_blank" rel="noopener noreferrer">
                  Claude Console
                </a>
                に登録し、残高をチャージして API キーを作る（従量課金）
              </li>
              <li>Limits で1か月の上限を決め、Billing で残高の自動追加（Auto-reload）を切る</li>
              <li>Vercel の Settings → Environment Variables に ANTHROPIC_API_KEY の名前でキーを保存する</li>
              <li>Vercel の Deployments で最新のものを Redeploy する</li>
            </ol>
            <p className="meta">キーはチャットやメールに貼らないでください。設定が終わるとメニューに「AIに頼む」が出ます。</p>
          </>
        )}
      </>
    )
  }
  const isAdmin = isAdminRole(user.role)
  const origin = originOf(await headers(), (await cookies()).get(DEVICE_COOKIE)?.value)
  const [usage, videos] = await Promise.all([getUsage(user.id, origin, new Date()), isAdmin ? youtubeState() : null])
  return (
    <>
      <h1 className="page-title">AIに頼む</h1>
      <KeepInput name="assistant" userId={user.id}>
        <AssistantChat userId={user.id} examples={exampleRequests(isAdmin)} usage={usage} attachable={videos ? { photos: 'post', videos } : { photos: 'avatar' }}>
          <p className="meta">
            入力した内容と、サイト内の予定・回答・名前などは AI の提供元（Anthropic）に送られます。写真と動画は送られません。パスワードなどは書かないでください。
            答えは間違うことがあります。会話はタブを閉じると消えます。送る前の文は、この端末に1日残ります。
          </p>
        </AssistantChat>
      </KeepInput>
    </>
  )
}
