import Link from 'next/link'
import { isAiConfigured } from '@/lib/ai'
import { getCurrentUser, hasLoginCookie } from '@/lib/session'
import { SITE_DESC } from '../shell.logic'
import { GuestHeader } from './GuestHeader'
import { HeaderWave } from './HeaderWave'
import { PageMotion } from './PageMotion'
import { ReloadButton } from './ReloadButton'
import { Sidebar } from './Sidebar'
import { SiteNav } from './SiteNav'
import { SlowNote } from './SlowNote'
import { ClearDevice } from './ClearDevice'
import { Strings } from './Strings'
import { ThemeSwitch } from './ThemeSwitch'
import { TopHeader } from './TopHeader'

/** 6本の弦の太さ。上から細い順（ギターを構えて見たときと同じ向き） */
const GUITAR = [1, 1.3, 1.6, 2, 2.4, 2.8]

/** すべてのページを包む枠。題名・メニュー・本文・サイドバー・フッター */
export async function SiteFrame({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser()
  const title = (
    <p className="site-title">
      <Link href="/">BOLD 軽音</Link>
    </p>
  )
  return (
    <div className="site">
      {user ? (
        <header className="site-header wave-header">
          {title}
          <p className="site-desc">{SITE_DESC}</p>
          <HeaderWave />
        </header>
      ) : (
        <GuestHeader
          top={<TopHeader />}
          other={
            <header className="site-header">
              {title}
              <p className="site-desc">{SITE_DESC}</p>
              <Strings className="header-strings" gauges={GUITAR} height={56} amount={9} />
            </header>
          }
        />
      )}
      {/* データベースの不調でも、ログインしていない画面になる。そのときは止めない */}
      {!user && !(await hasLoginCookie()) && <ClearDevice />}
      <SiteNav loggedIn={user !== null} userName={user?.name ?? null} aiEnabled={isAiConfigured()} />
      <SlowNote />
      <div className="columns">
        <PageMotion>{children}</PageMotion>
        <aside className="side" aria-label="サイドバー">
          <Sidebar user={user} />
        </aside>
      </div>
      <footer className="site-footer">
        <p>
          <Link href="/guide">使い方</Link>
          <span className="sep">|</span>
          <Link href="/terms">利用規約</Link>
          <span className="sep">|</span>
          <Link href="/privacy">プライバシーポリシー</Link>
          <span className="sep">|</span>
          <ThemeSwitch />
          <ReloadButton />
        </p>
        <p>&copy; BOLD 軽音</p>
      </footer>
    </div>
  )
}
