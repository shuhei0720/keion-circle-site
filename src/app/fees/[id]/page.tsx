import type { Metadata } from 'next'
import { FeeSheetDetailPage, feeSheetTitle } from '@/features/fees/components/FeePages'

type Props = { params: Promise<{ id: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: `集金: ${await feeSheetTitle((await params).id)}` }
}

export default async function Page({ params }: Props) {
  return <FeeSheetDetailPage id={(await params).id} />
}
