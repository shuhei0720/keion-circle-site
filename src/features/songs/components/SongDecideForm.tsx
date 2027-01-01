'use client'

import { EMPTY_FORM_STATE, type FormAction } from '@/lib/form-state'
import { CancelLink } from '@/components/CancelLink'
import { FormError } from '@/components/FormError'
import { ignoreEnter } from '@/components/ignore-enter'
import { SubmitButton } from '@/components/SubmitButton'
import { useFormAction } from '@/components/useFormAction'
import { TOP_RANK, formatLength, songLabel } from '../songs.logic'
import type { RankedCandidate } from '../songs.types'
import { EventSelect, type EventChoice } from './EventSelect'
import { useFormValues } from './useFormValues'

type Props = {
  action: FormAction
  cancelHref: string
  /** 点の多い順 */
  songs: RankedCandidate[]
  events: EventChoice[]
  defaultEventId: string
}

/** 演奏する曲を決めるフォーム。上位の曲を、はじめから選んでおく */
export function SongDecideForm({ action, cancelHref, songs, events, defaultEventId }: Props) {
  const [state, form] = useFormAction(action, EMPTY_FORM_STATE)
  const { values, readValues } = useFormValues(form.ref)
  const isTop = ({ rank }: RankedCandidate) => rank !== null && rank <= TOP_RANK
  const picked = songs.filter((song) => (values ? values.getAll('candidateId').includes(song.candidate.id) : isTop(song)))
  const known = picked.flatMap(({ candidate }) => candidate.seconds ?? [])
  const total = known.reduce((sum, seconds) => sum + seconds, 0)
  return (
    <form {...form} onKeyDown={ignoreEnter} onChange={readValues}>
      <FormError message={state.error} />
      <table className="form-table">
        <tbody>
          <tr>
            <th scope="row">
              曲<span className="required">必須</span>
            </th>
            <td>
              {songs.map((song) => (
                <label key={song.candidate.id} className="check song-pick">
                  <input data-pinned type="checkbox" name="candidateId" value={song.candidate.id} defaultChecked={isTop(song)} />
                  <span>
                    {songLabel(song.candidate)}
                    <span className="meta">
                      {'　'}
                      {song.rank !== null && `${song.rank}位・`}
                      {song.points}点{song.candidate.seconds !== null && `・${formatLength(song.candidate.seconds)}`}
                    </span>
                  </span>
                </label>
              ))}
              <p className="song-total" role="status">
                <strong>{picked.length}曲</strong>
                {known.length > 0 && `　合計 ${formatLength(total)}`}
                {known.length > 0 && known.length < picked.length && `（長さの分からない${picked.length - known.length}曲を除く）`}
              </p>
            </td>
          </tr>
          <tr>
            <th scope="row">
              <label htmlFor="song-event">ライブ</label>
            </th>
            <td>
              <EventSelect events={events} defaultValue={defaultEventId} emptyLabel="入れない" />
              <span className="hint">選んだライブの課題曲に、動画と担当も入ります。</span>
            </td>
          </tr>
        </tbody>
      </table>
      <div className="button-row">
        {/* 画面の準備の前は、選んだ曲を読めていないので、数を出さずに聞く。1曲も選んでいなければ聞かない（すぐ断られる） */}
        <SubmitButton className="btn btn-primary" pendingLabel="保存中…" confirm={!values || picked.length > 0 ? { text: `${values ? `${picked.length}曲` : '選んだ曲'}に決めますか？\nメンバーにお知らせメールが届きます。`, yes: '決める' } : undefined}>
          この曲に決める
        </SubmitButton>
        <CancelLink href={cancelHref} />
      </div>
      <p className="meta">決めるとメンバーにお知らせメールが届きます。</p>
    </form>
  )
}
