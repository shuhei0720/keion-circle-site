import type { Metadata } from 'next'
import { FeeSheetNewPage } from '@/features/fees/components/FeePages'

export const metadata: Metadata = { title: '集金の表を作る' }

type Props = { searchParams: Promise<{ from?: string | string[] }> }

export default async function Page({ searchParams }: Props) {
  return <FeeSheetNewPage from={(await searchParams).from} />
}
