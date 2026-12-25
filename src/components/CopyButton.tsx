'use client'

import { useState } from 'react'

/** 文面をクリップボードにコピーするボタン（LINE などに貼る用） */
export function CopyButton({ text, children, className = 'btn btn-small' }: { text: string; children: React.ReactNode; className?: string }) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle')

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setState('done')
    } catch {
      setState('failed')
    }
    window.setTimeout(() => setState('idle'), 2500)
  }

  return (
    <button type="button" className={className} onClick={copy} aria-live="polite">
      {state === 'done' ? 'コピーしました' : state === 'failed' ? 'コピーできませんでした' : children}
    </button>
  )
}
