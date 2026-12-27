'use client'

import { FormError } from '@/components/FormError'
import { SubmitButton } from '@/components/SubmitButton'
import { useFormAction } from '@/components/useFormAction'
import { SONG_INSTRUMENTS, instrumentLabel } from '../schedule.logic'
import type { JoinSongState } from '../schedule.types'

type Props = {
  /** ライブの ID を bind 済みの Server Action */
  action: (prev: JoinSongState, formData: FormData) => Promise<JoinSongState>
  /** 課題曲の題名（並び順のまま） */
  titles: string[]
  /** はじめから選んでおく楽器（前に入ったもの）。まだ無ければ空文字 */
  usual: string
  /** いま入っている自分の担当（ownPartKey の値） */
  own: string[]
}

/** 課題曲の担当に、自分が入るフォーム */
export function JoinSongForm({ action, titles, usual, own }: Props) {
  const [state, form] = useFormAction<JoinSongState>(action, { error: null })
  return (
    <form {...form} className="join-song">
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
            <option key={index} value={`${index}:${title}`}>
              {title || '（曲名なし）'}
            </option>
          ))}
        </select>
        <select key={usual} name="instrument" aria-label="楽器" required defaultValue={SONG_INSTRUMENTS.includes(usual) ? usual : ''}>
          <option value="">楽器を選ぶ</option>
          {SONG_INSTRUMENTS.map((key) => (
            <option key={key} value={key}>
              {instrumentLabel(key)}
            </option>
          ))}
        </select>
        <SubmitButton className="btn btn-small">担当に入る</SubmitButton>
      </div>
    </form>
  )
}
