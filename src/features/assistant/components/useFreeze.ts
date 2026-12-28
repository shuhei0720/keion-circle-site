import { useEffect, useState } from 'react'

/** 指を離してから、押したことになるまで待つ時間。iPhone では、離した少しあとにクリックが届く */
const CLICK_WAIT_MS = 500
/** 離したことが届かなかったとき（右クリックのメニューを開いたときなど）に、止まったままにしない */
const LONGEST_MS = 10_000

/**
 * ボタンを押している間だけ、画面に出すものを、押したときのままにする。
 * 返事が1行増えるたびに下のボタンが動くので、指を離したときにボタンがそこに無いと、押したことにならない。
 */
export function useFreeze<T>(latest: T): { shown: T; freeze: () => void; thaw: () => void } {
  const [frozen, setFrozen] = useState<{ value: T } | null>(null)
  const shown = frozen ? frozen.value : latest
  const thaw = () => setFrozen(null)

  useEffect(() => {
    if (!frozen) return
    let timer = setTimeout(() => setFrozen(null), LONGEST_MS)
    function release() {
      clearTimeout(timer)
      timer = setTimeout(() => setFrozen(null), CLICK_WAIT_MS)
    }
    window.addEventListener('pointerup', release)
    window.addEventListener('pointercancel', release)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('pointerup', release)
      window.removeEventListener('pointercancel', release)
    }
  }, [frozen])

  return { shown, freeze: () => setFrozen({ value: shown }), thaw }
}
