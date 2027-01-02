'use client'

import { useState } from 'react'
import { FormError } from '@/components/FormError'
import { SubmitButton } from '@/components/SubmitButton'
import { useFormAction } from '@/components/useFormAction'
import type { JoinSongState } from '../schedule.types'
import { InstrumentField } from './InstrumentInput'

type Props = {
  /** ライブの ID を bind 済みの Server Action */
  action: (prev: JoinSongState, formData: FormData) => Promise<JoinSongState>
  /** 課題曲の題名（並び順のまま） */
  titles: string[]
  /** はじめから選んでおく楽器（前に入ったもの。「その他」に書いた名前のこともある）。まだ無ければ空文字 */
  usual: string
  /** いま入っている自分の担当（ownPartKey の値） */
  own: string[]
}

/** 課題曲の担当に、自分が入るフォーム */
export function JoinSongForm({ action, titles, usual, own }: Props) {
  const [state, form] = useFormAction<JoinSongState>(action, { error: null })
  // 入れたら、楽器の欄を作り直す（count を変える）。書いた楽器の名前を、次に入る曲へ持ち越さない。
  // usual が変わっただけでは作り直さない（断られて画面が新しくなったときに、選んだ楽器が別のものに変わる）
  const [count, setCount] = useState(0)
  return (
    <form {...form} className="join-song" onReset={() => setCount((n) => n + 1)}>
      <FormError message={state.error} />
      {!state.error && state.joined && own.includes(state.joined) && (
        <p className="note" role="status">
          {state.message}
        </p>
      )}
      <div className="part-form">
        <select name="song" aria-label="担当に入る曲" required defaultValue={titles.length === 1 ? `0:${titles[0]}` : ''}>
          <option value="">曲を選ぶ</option>
          {titles.map((title, index) => (
            // 題名も key に入れる。課題曲が変わったときに、選んでいた番号の、別の曲を選んだままにしない
            <option key={`${index}:${title}`} value={`${index}:${title}`}>
              {title || '（曲名なし）'}
            </option>
          ))}
        </select>
        {/* 以前のデータに残っている値は、新しくは選べない */}
        <InstrumentField key={count} name="instrument" label="楽器" required empty="楽器を選ぶ" initial={usual} />
        <SubmitButton className="btn btn-small">担当に入る</SubmitButton>
      </div>
    </form>
  )
}
