import { useEffect, useState } from 'react'
import type { Usage } from '../assistant.types'
import { barsAt } from '../usage.logic'

/** 戻る時刻ちょうどに動いて、まだ切れていないと数えてしまわないための余裕 */
const MARGIN_MS = 1000

/** AI の使用量。5時間と1週間のそれぞれで、どこまで使ったかと、いつ戻るか */
export function UsageMeter({ usage }: { usage: Usage }) {
  const [now, setNow] = useState(usage.at)

  // 戻る時刻が来たら、画面の中だけで0に戻す。サーバーへ読み直しに行くと、電波の弱いときにブラウザのエラーの画面に変わり、書きかけの文が消える
  useEffect(() => {
    const next = Math.min(...usage.bars.flatMap(({ resets }) => (resets && resets.at > now ? [resets.at] : [])))
    if (!Number.isFinite(next)) return
    const update = () => setNow(Date.now())
    const timer = setTimeout(update, Math.max(0, next - Date.now()) + MARGIN_MS)
    // 画面を閉じている間は、時計が止まることがある
    document.addEventListener('visibilitychange', update)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [usage, now])

  return (
    <section className="ai-usage" aria-label="AI の使用量">
      <dl>
        {barsAt(usage, now).map(({ label, percent, resets }) => (
          <div key={label}>
            <dt>{label}の上限</dt>
            <dd>
              <progress className="progress" max={100} value={percent} aria-label={`${label}の使用量`} />
              <span>
                {percent}%{resets && `・${resets.label} に戻る`}
              </span>
            </dd>
          </div>
        ))}
      </dl>
      <p className="meta">同じ端末や回線で使った分も、合わせて数えます。</p>
    </section>
  )
}
