import type { Metadata } from 'next'
import { FeeSheetListPage } from '@/features/fees/components/FeeSheetListPage'

export const metadata: Metadata = { title: '集金' }

export default function Page() {
  return <FeeSheetListPage />
}
