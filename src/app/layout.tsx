import type { Metadata, Viewport } from 'next'
import localFont from 'next/font/local'
import './globals.css'
import { SiteFrame } from '@/features/shell/components/SiteFrame'
import { SCRIPT_RETRY } from '@/features/shell/script-retry'
import { THEME_BOOT_SCRIPT } from '@/features/shell/shell.logic'

// 題名と日付の数字に使う、太い看板のような書体。使う文字（BOLD 軽音・数字・年月日と曜日）だけを入れてあるので軽い。
// 文字を増やすときは、同じ書体（Dela Gothic One。ライセンスは fonts/OFL.txt）から作り直す
const display = localFont({ src: './fonts/dela-gothic-one-subset.woff2', variable: '--font-display', display: 'swap' })

export const metadata: Metadata = {
  title: { default: 'BOLD 軽音 メンバーサイト', template: '%s - BOLD 軽音' },
  description: 'BOLD 大阪軽音部のメンバーサイト。練習とライブの活動報告。',
  manifest: '/manifest.json',
  icons: {
    icon: [{ url: '/icon.svg', type: 'image/svg+xml' }],
    // iOS 18 までは、ホーム画面のアイコンに SVG を使えない
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  appleWebApp: { capable: true, statusBarStyle: 'black', title: 'BOLD軽音' },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // 題名の帯の色（どちらの配色でも、濃い紫紺の帯が画面の上端に来る）
  themeColor: '#2a1a5e',
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    // data-theme はブラウザ側（下のスクリプト）が付けるので、サーバーが描いた内容との違いを警告させない
    <html lang="ja" className={display.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: SCRIPT_RETRY }} />
        {/* 覚えている配色を、ページを描く前に反映する */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body>
        <SiteFrame>{children}</SiteFrame>
      </body>
    </html>
  )
}
