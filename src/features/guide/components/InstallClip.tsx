'use client'

import clips from '../clips.json'
import { ClipScreen } from './ClipScreen'
import { useClipPlayer } from './useClipPlayer'

/** iPhone のホーム画面に追加する動画（使い方のページと同じもの） */
export function InstallClip() {
  return (
    <div className="guide-clip">
      <ClipScreen player={useClipPlayer()} name="install" title="iPhone のホーム画面に追加する" clip={clips.install} />
    </div>
  )
}
