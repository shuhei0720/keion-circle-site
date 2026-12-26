// 張った弦をはじいたときの揺れ。両端を留めた弦の式（倍音の重ね合わせ）をそのまま使う。

/** 重ね合わせる倍音の数。多いほど、はじいた直後の角ばった形に近づく */
const HARMONICS = 7

export type Pluck = {
  /** はじいた位置（0 = 左端、1 = 右端） */
  at: number
  /** はじいた時の振れ幅（px） */
  amount: number
  /** はじいた時刻（ミリ秒） */
  time: number
}

export type StringTone = {
  /** いちばん低い音の速さ（1秒あたりの往復の数）。画面で見えるよう、実際の弦よりずっと遅くする */
  frequency: number
  /** 収まる速さ。大きいほど早く止まる */
  damping: number
}

/** はじいてから、目に見えなくなる（0.2px 未満になる）までの時間（ミリ秒） */
export function ringTime(amount: number, tone: StringTone): number {
  return amount <= 0.2 ? 0 : (Math.log(amount / 0.2) / tone.damping) * 1000
}

/** 位置 x（0〜1）が、いま中心からどれだけ離れているか（px） */
export function displacement(x: number, pluck: Pluck, now: number, tone: StringTone): number {
  const t = Math.max(0, now - pluck.time) / 1000
  // 端をはじいても形が決まるよう、少しだけ内側に寄せる
  const at = Math.min(0.95, Math.max(0.05, pluck.at))
  let sum = 0
  for (let n = 1; n <= HARMONICS; n++) {
    const shape = (2 * Math.sin(n * Math.PI * at)) / (n * n * Math.PI * Math.PI * at * (1 - at))
    // 高い倍音ほど早く消える
    sum += shape * Math.sin(n * Math.PI * x) * Math.cos(2 * Math.PI * tone.frequency * n * t) * Math.exp(-tone.damping * (1 + (n - 1) * 0.35) * t)
  }
  return sum * pluck.amount
}

/** 弦の形を SVG の線にする。plucks が空なら、まっすぐな線 */
export function stringPath(width: number, y: number, plucks: Pluck[], now: number, tone: StringTone, step = 12): string {
  if (plucks.length === 0) return `M0 ${y}H${width}`
  const points = Math.max(8, Math.ceil(width / step))
  let path = `M0 ${y}`
  for (let i = 1; i <= points; i++) {
    const x = i / points
    const offset = plucks.reduce((sum, pluck) => sum + displacement(x, pluck, now, tone), 0)
    path += `L${(x * width).toFixed(1)} ${(y + offset).toFixed(2)}`
  }
  return path
}

type LinkLike = { href: string; target: string; hasAttribute: (name: string) => boolean }
type ClickLike = { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; defaultPrevented: boolean }

/** 押したリンクで、サイトの中のどのページへ移るか。移動にならない押し方（新しいタブなど）や、同じページの中への移動なら null */
export function navigationTarget(link: LinkLike, click: ClickLike, here: string): string | null {
  if (click.button !== 0 || click.metaKey || click.ctrlKey || click.shiftKey || click.altKey) return null
  if ((link.target && link.target !== '_self') || link.hasAttribute('download')) return null
  const to = new URL(link.href, here)
  const from = new URL(here)
  if (to.origin !== from.origin || to.pathname.startsWith('/api/')) return null
  // 同じページの中への移動（#comments など）は、読み込みが起きない
  if (to.hash && to.pathname === from.pathname && to.search === from.search) return null
  return to.pathname + to.search
}
