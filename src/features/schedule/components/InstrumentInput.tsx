'use client'

import { useEffectEvent, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { INSTRUMENT_NAME_MAX, OLD_GUITAR, OTHER_INSTRUMENT, SONG_INSTRUMENTS, partChoice } from '../schedule.logic'

const LISTED = SONG_INSTRUMENTS.filter((key) => key !== OTHER_INSTRUMENT)

/** 選ぶ欄にある楽器か（まだ選んでいないときの空も含む）。ほかは、「その他」と、そこに書いた楽器の名前 */
const isListed = (value: string) => value === '' || value === OLD_GUITAR || LISTED.includes(value)

/** 「その他」に書いてある楽器の名前。書いていなければ空 */
const nameOf = (value: string) => (isListed(value) || value === OTHER_INSTRUMENT ? '' : value)

/** いま欄に入っている楽器。「その他」に名前を書いていなければ、「その他」のまま */
export function readInstrument(row: Element): string {
  const picked = row.querySelector<HTMLSelectElement>('.instrument-input select')!.value
  return picked === OTHER_INSTRUMENT ? row.querySelector<HTMLInputElement>('.instrument-input input')?.value.trim() || OTHER_INSTRUMENT : picked
}

type Props = {
  /** フォームで送るときの名前。選んだ楽器をこの名前、書いた楽器の名前を `${name}Name` で送る（pickedInstrument で1つにする） */
  name?: string
  /** 一覧の楽器のキーか、「その他」に書いた楽器の名前。まだ選んでいなければ空文字 */
  value: string
  onChange: (instrument: string) => void
  label: string
  required?: boolean
  /** 欄を入れるフォームの id。上のフォームに入れないとき */
  form?: string
  /** まだ選んでいないときに出す選択肢。無ければ出さない */
  empty?: string
  ref?: RefObject<HTMLSpanElement | null>
}

/** 担当の楽器の欄。一覧から選ぶ。一覧に無い楽器は「その他」で名前を入れる */
export function InstrumentInput({ name, value, onChange, label, required, form, empty, ref }: Props) {
  const [typing, setTyping] = useState(!isListed(value))
  const [typed, setTyped] = useState(nameOf(value))
  const [own, setOwn] = useState(value)
  // 外から値が変わったとき（「戻る」で帰って、書きかけの内容に戻したときなど）
  if (value !== own) {
    setOwn(value)
    setTyping(!isListed(value))
    setTyped(nameOf(value))
  }

  function change(instrument: string) {
    setOwn(instrument)
    onChange(instrument)
  }

  return (
    <span ref={ref} className="instrument-input">
      <select
        form={form}
        name={name}
        aria-label={label}
        required={required}
        value={typing ? OTHER_INSTRUMENT : value}
        onChange={(event) => {
          const isOther = event.target.value === OTHER_INSTRUMENT
          setTyping(isOther)
          change(isOther ? typed.trim() || OTHER_INSTRUMENT : event.target.value)
        }}
      >
        {empty !== undefined && <option value="">{empty}</option>}
        {/* 以前のデータに残っている値は、選択肢に足して、そのまま保てるようにする */}
        {value === OLD_GUITAR && <option value={OLD_GUITAR}>{partChoice(OLD_GUITAR)}</option>}
        {LISTED.map((key) => (
          <option key={key} value={key}>
            {partChoice(key)}
          </option>
        ))}
        {/* 選んだあとは、横に名前の欄が出る。欄を広く使えるように、短い名前にする */}
        <option value={OTHER_INSTRUMENT}>{typing ? partChoice(OTHER_INSTRUMENT) : `${partChoice(OTHER_INSTRUMENT)}（名前を入れる）`}</option>
      </select>
      {typing && (
        <input
          form={form}
          type="text"
          name={name && `${name}Name`}
          aria-label={`${label}（名前）`}
          placeholder="楽器の名前"
          value={typed}
          maxLength={INSTRUMENT_NAME_MAX}
          onChange={(event) => {
            setTyped(event.target.value)
            change(event.target.value.trim() || OTHER_INSTRUMENT)
          }}
        />
      )}
    </span>
  )
}

type FieldProps = Omit<Props, 'value' | 'onChange' | 'ref'> & {
  name: string
  /** はじめから選んでおく楽器。無ければ空文字。以前の値（guitar）は新しくは選べないので、空として扱う */
  initial: string
}

/** フォームで送る、担当の楽器の欄。入れ直すときは、key を変えて作り直す */
export function InstrumentField({ initial, ...props }: FieldProps) {
  const [value, setValue] = useState(initial === OLD_GUITAR ? '' : initial)
  const root = useRef<HTMLSpanElement>(null)
  // 遅い回線では、画面の準備が終わる前に選べる。React はそれを取り込まないので、最初に1度だけ読む
  const readPicked = useEffectEvent(() => setValue(readInstrument(root.current!)))
  useLayoutEffect(() => readPicked(), [])
  return <InstrumentInput {...props} ref={root} value={value} onChange={setValue} />
}
