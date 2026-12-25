import Link from 'next/link'
import { isAiConfigured } from '@/lib/ai'
import { getCurrentUser } from '@/lib/session'
import { Sidebar } from './Sidebar'
import { SiteNav } from './SiteNav'
import { ThemeSwitch } from './ThemeSwitch'

/** すべてのページを包む枠。題名・メニュー・本文・サイドバー・フッター */
export async function SiteFrame({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser()
  return (
    <div className="site">
      <header className="site-header">
        <p className="site-title">
          <Link href="/">BOLD 軽音</Link>
        </p>
        <p className={user ? 'site-desc pc-only' : 'site-desc'}>BOLD 大阪軽音部のメンバーサイト。練習やライブの記録と、これからの予定。</p>
      </header>
      <SiteNav loggedIn={user !== null} userName={user?.name ?? null} aiEnabled={isAiConfigured()} />
      <div className="columns">
        <main className="main">{children}</main>
        <aside className="side" aria-label="サイドバー">
          <Sidebar user={user} />
        </aside>
      </div>
      <footer className="site-footer">
        <p>
          <Link href="/terms">利用規約</Link>
          <span className="sep">|</span>
          <Link href="/privacy">プライバシーポリシー</Link>
          <span className="sep">|</span>
          <ThemeSwitch />
        </p>
        <p>Copyright &copy; BOLD 軽音 All Rights Reserved.</p>
      </footer>
    </div>
  )
}
