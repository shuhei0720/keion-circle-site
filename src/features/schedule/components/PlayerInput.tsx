'use client'

import { useEffectEvent, useLayoutEffect, useRef, useState } from 'react'

const OTHER = '__other'

/** いま欄に入っている名前。「そのほか」に変えただけで、名前の欄がまだ出ていないときは空 */
export function readPlayer(row: Element): string {
  const picked = row.querySelector<HTMLSelectElement>('.player-input select')!.value
  return picked === OTHER ? (row.querySelector<HTMLInputElement>('.player-input input')?.value ?? '') : picked
}

type Props = {
  /** フォームで送るときの名前 */
  name?: string
  value: string
  onChange: (player: string) => void
  /** 選べるメンバーの名前 */
  members: string[]
  label: string
  required?: boolean
  /** 選ぶ欄を入れるフォームの id。上のフォームに入れないとき */
  form?: string
}

/** 担当する人の欄。メンバーから選ぶ。登録していない人は「そのほか」で名前を入れる */
export function PlayerInput({ name, value, onChange, members, label, required, form }: Props) {
  const isGuest = (player: string) => player !== '' && !members.includes(player)
  const [typing, setTyping] = useState(isGuest(value))
  const [own, setOwn] = useState(value)
  const other = typing || isGuest(value)
  // 外から値が変わったとき（「戻る」で帰って、書きかけの内容に戻したときなど）
  if (value !== own) {
    setOwn(value)
    setTyping(isGuest(value))
  }

  const root = useRef<HTMLSpanElement>(null)
  // 画面の準備が終わる前に「そのほか」に変えてあるときも、名前の欄を出す
  const readOther = useEffectEvent(() => {
    if (root.current!.querySelector('select')!.value !== OTHER) return
    setTyping(true)
    setOwn(readPlayer(root.current!.parentElement!))
  })
  useLayoutEffect(() => readOther(), [])

  function change(player: string) {
    setOwn(player)
    onChange(player)
  }

  return (
    <span ref={root} className="player-input">
      <select
        form={form}
        aria-label={label}
        name={other ? undefined : name}
        required={required}
        value={other ? OTHER : value}
        onChange={(event) => {
          const isOther = event.target.value === OTHER
          setTyping(isOther)
          change(isOther ? '' : event.target.value)
        }}
      >
        <option value="">人を選ぶ</option>
        {members.map((member) => (
          <option key={member} value={member}>
            {member}
          </option>
        ))}
        <option value={OTHER}>そのほか（名前を入れる）</option>
      </select>
      {other && <input type="text" name={name} aria-label={`${label}（登録していない人）`} placeholder="名前" value={value} maxLength={40} required={required} onChange={(event) => change(event.target.value)} />}
    </span>
  )
}
