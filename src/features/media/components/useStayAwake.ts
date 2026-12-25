'use client'

import { useEffect } from 'react'

/** 動画の変換・送信中に、画面が消えたり、ページをうっかり閉じたりして中断しないようにする */
export function useStayAwake(busy: boolean): void {
  useEffect(() => {
    if (!busy) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    let lock: { release: () => Promise<void> } | null = null
    let released = false
    const acquire = () => {
      if (document.visibilityState !== 'visible') return
      void navigator.wakeLock
        ?.request('screen')
        .then((sentinel) => {
          if (released) void sentinel.release()
          else lock = sentinel
        })
        .catch(() => undefined)
    }
    acquire()
    document.addEventListener('visibilitychange', acquire)
    return () => {
      released = true
      window.removeEventListener('beforeunload', warn)
      document.removeEventListener('visibilitychange', acquire)
      void lock?.release().catch(() => undefined)
    }
  }, [busy])
}
