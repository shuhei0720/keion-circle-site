'use client'

import { useSyncExternalStore } from 'react'

/** iPhone か。サーバーでは分からないので、画面が動きはじめてから決まる */
export const useIsIPhone = () =>
  useSyncExternalStore(
    () => () => undefined,
    () => /iPhone/.test(navigator.userAgent),
    () => false
  )
