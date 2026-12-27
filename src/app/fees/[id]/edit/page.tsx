import type { Metadata } from 'next'
import { FeeSheetEditPage } from '@/features/fees/components/FeePages'

export const metadata: Metadata = { title: '集金の表を編集する' }

type Props = { params: Promise<{ id: string }> }

export default async function Page({ params }: Props) {
  return <FeeSheetEditPage id={(await params).id} />
}
