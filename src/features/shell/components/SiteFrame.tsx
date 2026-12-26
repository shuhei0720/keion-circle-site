import Link from 'next/link'
import { isAiConfigured } from '@/lib/ai'
import { getCurrentUser } from '@/lib/session'
import { HeaderPhoto } from './HeaderPhoto'
import { PageMotion } from './PageMotion'
import { Sidebar } from './Sidebar'
import { SiteNav } from './SiteNav'
import { Strings } from './Strings'
import { ThemeSwitch } from './ThemeSwitch'

/** 6本の弦の太さ。上から細い順（ギターを構えて見たときと同じ向き） */
const GUITAR = [1, 1.3, 1.6, 2, 2.4, 2.8]

/** すべてのページを包む枠。題名・メニュー・本文・サイドバー・フッター */
export async function SiteFrame({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser()
  return (
    <div className="site">
      <header className="site-header">
        <p className="site-title">
          <Link href="/">BOLD 軽音</Link>
        </p>
        <p className={user ? 'site-desc pc-only' : 'site-desc'}>大阪軽音部のメンバーサイト</p>
        {user ? <HeaderPhoto /> : <Strings className="header-strings" gauges={GUITAR} height={56} amount={9} />}
      </header>
      <SiteNav loggedIn={user !== null} userName={user?.name ?? null} aiEnabled={isAiConfigured()} />
      <div className="columns">
        <PageMotion>{children}</PageMotion>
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
