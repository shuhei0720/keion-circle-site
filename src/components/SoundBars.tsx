/** 処理している間の合図（音量計のような4本の棒）。言葉は別に出すので、読み上げには入れない */
export function SoundBars() {
  return (
    <span className="sound-bars" aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
    </span>
  )
}
