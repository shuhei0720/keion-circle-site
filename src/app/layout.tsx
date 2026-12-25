import type { Metadata, Viewport } from 'next'
import './globals.css'
import { SiteFrame } from '@/features/shell/components/SiteFrame'

export const metadata: Metadata = {
  title: { default: 'BOLD 軽音 メンバーサイト', template: '%s - BOLD 軽音' },
  description: 'BOLD 大阪軽音部のメンバーサイト。練習やライブの記録と、これからの予定。',
  manifest: '/manifest.json',
  icons: {
    icon: [{ url: '/icon.svg', type: 'image/svg+xml' }],
    apple: [{ url: '/apple-touch-icon.svg', sizes: '180x180', type: 'image/svg+xml' }],
  },
  appleWebApp: { capable: true, statusBarStyle: 'default', title: 'BOLD軽音' },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#222222',
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ja">
      <body>
        <SiteFrame>{children}</SiteFrame>
      </body>
    </html>
  )
}
