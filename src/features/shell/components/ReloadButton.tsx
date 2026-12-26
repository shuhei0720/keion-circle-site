'use client'

/** ホーム画面から開いたときだけ出す、読み込み直すボタン（アドレス欄が無く、ほかに読み込み直す方法が無い） */
export function ReloadButton() {
  return (
    <span className="app-only">
      <span className="sep">|</span>
      <button type="button" className="linklike" onClick={() => window.location.reload()}>
        読み込み直す
      </button>
    </span>
  )
}
