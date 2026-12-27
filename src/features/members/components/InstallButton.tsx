'use client'

import { useSyncExternalStore } from 'react'
import { canInstall, installApp, onInstallChange } from '../install-prompt'

/** Android の Chrome で、サイトをホーム画面に追加できるか */
export const useInstallable = () => useSyncExternalStore(onInstallChange, canInstall, () => false)

/** 「ホーム画面に追加」のボタン。追加できる端末でだけ出す */
export function InstallButton() {
  if (!useInstallable()) return null
  return (
    <p className="button-row">
      <button type="button" className="btn" onClick={installApp}>
        ホーム画面に追加
      </button>
    </p>
  )
}
