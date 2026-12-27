'use client'

import { useState } from 'react'

const OTHER = '__other'

type Props = {
  /** フォームで送るときの名前 */
  name?: string
  value: string
  onChange: (player: string) => void
  /** 選べるメンバーの名前 */
  members: string[]
  label: string
  required?: boolean
}

/** 担当する人の欄。メンバーから選ぶ。登録していない人は「そのほか」で名前を入れる */
export function PlayerInput({ name, value, onChange, members, label, required }: Props) {
  const isGuest = (player: string) => player !== '' && !members.includes(player)
  const [typing, setTyping] = useState(isGuest(value))
  const [own, setOwn] = useState(value)
  const other = typing || isGuest(value)
  // 上の行が外れて、別の人の欄になったとき
  if (value !== own) {
    setOwn(value)
    setTyping(isGuest(value))
  }

  function change(player: string) {
    setOwn(player)
    onChange(player)
  }

  return (
    <span className="player-input">
      <select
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
