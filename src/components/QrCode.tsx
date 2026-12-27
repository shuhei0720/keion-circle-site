import { encode } from 'uqr'

/** 読み取りに要る、まわりの余白（マスの数） */
const BORDER = 4

/** QR コード。外のサービスに文字を送らず、ここで作る */
export function QrCode({ text, label }: { text: string; label: string }) {
  const { data, size } = encode(text, { ecc: 'M', border: BORDER })
  const dots = data.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : '')))
  return (
    <svg className="qr-code" role="img" aria-label={label} viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges">
      <path d={dots.join('')} />
    </svg>
  )
}
