'use client'

import { usePathname } from 'next/navigation'

/** ログインしていない人の帯。トップだけ、写真を並べた大きな帯にする */
export function GuestHeader({ top, other }: { top: React.ReactNode; other: React.ReactNode }) {
  return usePathname() === '/' ? top : other
}
