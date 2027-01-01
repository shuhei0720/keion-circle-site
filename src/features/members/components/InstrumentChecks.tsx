'use client'

import { useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { InstrumentChoice } from '@/components/InstrumentMark'
import { useKeptState } from '@/components/useKeptState'
import { OWN_INSTRUMENT_MAX, OWN_INSTRUMENTS_MAX } from '../members.logic'
import { INSTRUMENT_CHOICES, OTHER_CHOICE, isInstrumentChoice } from '../members.types'

/** 書いてある名前のあとに、空の欄を1つだけ置く（書ける数まで）。まだ書けることが、見て分かるようにする */
function withSpare(names: string[]): string[] {
  const written = names.slice(0, names.findLastIndex((name) => name.trim() !== '') + 1).slice(0, OWN_INSTRUMENTS_MAX)
  return written.length < OWN_INSTRUMENTS_MAX ? [...written, ''] : written
}

/** 最後の欄に書いたら、次の欄を足す。打っている間は、欄を減らさない（打っている欄が消えると、キーボードが閉じる） */
const grown = (names: string[]): string[] => (names.at(-1)?.trim() && names.length < OWN_INSTRUMENTS_MAX ? [...names, ''] : names)

/** 入力の続きに残す形。「その他」のチェックと、書いた名前を、ひとまとまりで残す */
type Kept = { other: boolean; names: string[] }

function isKept(value: unknown): value is Kept {
  if (typeof value !== 'object' || value === null || !('other' in value) || !('names' in value)) return false
  return typeof value.other === 'boolean' && Array.isArray(value.names) && value.names.every((name) => typeof name === 'string')
}

/** 「演奏できる楽器」のチェック。「その他」を選ぶと、楽器の名前を書く欄が出る。1つ書くと、次の欄が出る */
export function InstrumentChecks({ instruments }: { instruments: string[] }) {
  const own = instruments.filter((name) => !isInstrumentChoice(name))
  const [other, setOther] = useState(own.length > 0 || instruments.includes(OTHER_CHOICE))
  const [names, setNames] = useState(() => withSpare(own))
  const root = useRef<HTMLDivElement>(null)
  // 「その他」にチェックを入れたら、そのまま名前を書けるように、欄へ移す（読み込みや、入力の続きで出たときは移さない）
  const first = useRef<HTMLInputElement>(null)
  const justChecked = useRef(false)
  useLayoutEffect(() => {
    if (other && justChecked.current) first.current?.focus()
    justChecked.current = false
  }, [other])
  // 遅い回線では、画面の準備が終わる前にチェックや名前を入れられる。React はそれを取り込まないので、最初に1度だけ読む
  const readTyped = useEffectEvent(() => {
    setOther(root.current!.querySelector<HTMLInputElement>(`input[value="${OTHER_CHOICE}"]`)!.checked)
    const typed = [...root.current!.querySelectorAll<HTMLInputElement>('input[type="text"]')].map((input) => input.value)
    if (typed.length > 0) setNames(withSpare(typed))
  })
  useLayoutEffect(() => readTyped(), [])
  // 「その他」のチェックと書いた名前は、欄の値だけでは入力の続き（KeepInput）に残らない（同じ名前の欄がいくつもあり、数も変わる）。上の読み取りより、あとに置く。
  // - もとの名前ごとに残す。離れている間に、ほかの端末で楽器を保存していたら、続きを使わない（使うと、そこで足した楽器が消える）
  // - 残すのは、うしろの空の欄を1つにそろえた形。打って消しただけなら、続きにしない
  const kept = useKeptState(`otherInstruments:${JSON.stringify(own)}`, { other, names: withSpare(names) }, (value) => {
    if (!isKept(value)) return
    setOther(value.other)
    setNames(withSpare(value.names.map((name) => name.slice(0, OWN_INSTRUMENT_MAX))))
  })
  return (
    <div ref={root} role="group" aria-label="演奏できる楽器" className="check-grid">
      {INSTRUMENT_CHOICES.map((instrument) =>
        instrument === OTHER_CHOICE ? (
          <label key={instrument} className="check">
            <input type="checkbox" name="instruments" value={instrument} data-keep="off" autoComplete="off" checked={other}
              onChange={(event) => {
                justChecked.current = event.target.checked
                setOther(event.target.checked)
              }}
            />
            <InstrumentChoice name={instrument} />
          </label>
        ) : (
          <label key={instrument} className="check">
            <input type="checkbox" name="instruments" value={instrument} defaultChecked={instruments.includes(instrument)} />
            <InstrumentChoice name={instrument} />
          </label>
        ),
      )}
      {/* 行の幅いっぱいに出す。チェックと同じ列に置くと、スマホでは左の列（別の楽器の下）に回り、その楽器の名前の欄に見える */}
      {other && (
        <div className="other-names">
          <span aria-hidden="true">その他:</span>
          {names.map((name, index) => (
            <input
              key={index}
              ref={index === 0 ? first : undefined}
              type="text"
              name="otherInstruments"
              data-keep="off"
              // 読み直したときに、ブラウザが欄の値を自分で戻さないようにする（戻すのは、入力の続きだけ）
              autoComplete="off"
              aria-label={`その他の楽器の名前（${index + 1}つめ）`}
              placeholder={index === 0 ? '楽器の名前' : 'ほかにもあれば'}
              value={name}
              maxLength={OWN_INSTRUMENT_MAX}
              onChange={(event) => setNames((now) => grown(now.map((name, at) => (at === index ? event.target.value : name))))}
            />
          ))}
        </div>
      )}
      <input {...kept} />
    </div>
  )
}
