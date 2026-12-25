import type { Metadata } from 'next'
import { isAiConfigured } from '@/lib/ai'
import { isAdminRole, isSiteAdminRole } from '@/lib/roles'
import { requireUser } from '@/lib/session'
import { AssistantChat } from '@/features/assistant/components/AssistantChat'
import { exampleRequests } from '@/features/assistant/assistant.logic'

export const metadata: Metadata = { title: 'AIに頼む' }

export default async function AssistantPage() {
  const user = await requireUser('/assistant')
  if (!isAiConfigured()) {
    return (
      <>
        <h1 className="page-title">AIに頼む</h1>
        <p>この機能は、まだ使えるようになっていません。</p>
        {isSiteAdminRole(user.role) && (
          <>
            <h2 className="section-title">使えるようにするには（サイト管理者の方へ）</h2>
            <ol className="step-list">
              <li>
                <a href="https://platform.claude.com/" target="_blank" rel="noopener noreferrer">
                  Claude Console
                </a>
                に登録して、利用料を前払いし、API キーを作る（使った分だけ料金がかかります）
              </li>
              <li>同じ画面の Billing と Limits で、1か月の上限を決めて、残高の自動追加（Auto-reload）を切っておく（使いすぎを防ぐため）</li>
              <li>Vercel の Settings → Environment Variables に、名前 ANTHROPIC_API_KEY、値に作ったキーを入れて保存する</li>
              <li>Vercel の Deployments から、いちばん新しいものを Redeploy する</li>
            </ol>
            <p className="meta">キーは、チャットやメールに貼らないでください。終わると、メニューに「AIに頼む」が出ます。</p>
          </>
        )}
      </>
    )
  }
  return (
    <>
      <h1 className="page-title">AIに頼む</h1>
      <AssistantChat userId={user.id} examples={exampleRequests(isAdminRole(user.role))} />
      <p className="meta">
        入力した内容と、答えるために調べたサイトの内容（予定・回答・名前など）を、AI の提供元（Anthropic）に送ります。パスワードなどは書かないでください。
        答えは間違うことがあります。会話は、このタブを閉じると消えます。
      </p>
    </>
  )
}
