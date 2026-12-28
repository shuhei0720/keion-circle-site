'use client'

import { useRef, useState } from 'react'

/** 出た場所が画面の外なら、見える所まで動かす */
const reveal = (node: HTMLElement | null) => node?.scrollIntoView({ block: 'nearest' })

/** 文面をクリップボードにコピーするボタン（部のチャットなどに貼る用）。コピーできないときは、手で選べるように文面を出す */
export function CopyButton({ text, children, className = 'btn btn-small' }: { text: string; children: React.ReactNode; className?: string }) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle')
  const timer = useRef<number>(undefined)

  async function copy() {
    window.clearTimeout(timer.current)
    try {
      await navigator.clipboard.writeText(text)
      setState('done')
      timer.current = window.setTimeout(() => setState('idle'), 2500)
    } catch {
      setState('failed')
    }
  }

  return (
    <>
      <button type="button" className={className} onClick={copy} aria-live="polite">
        {state === 'done' ? 'コピーしました' : children}
      </button>
      {state === 'failed' && (
        <label ref={reveal} className="copy-by-hand">
          <span role="alert">コピーできませんでした。下の文を選んでコピーしてください。</span>
          <textarea rows={6} readOnly value={text} onFocus={(event) => event.target.select()} />
        </label>
      )}
    </>
  )
}
