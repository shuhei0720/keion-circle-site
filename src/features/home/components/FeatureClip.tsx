'use client'

import { ClipScreen } from '@/features/guide/components/ClipScreen'
import { useClipPlayer } from '@/features/guide/components/useClipPlayer'
import type { Clip } from '@/features/guide/guide.logic'

/** 機能の紹介の動画 */
export function FeatureClip(props: { name: string; title: string; clip: Clip }) {
  return <ClipScreen player={useClipPlayer()} {...props} />
}
