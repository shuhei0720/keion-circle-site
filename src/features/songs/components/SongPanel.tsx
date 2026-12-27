'use client'

import Link from 'next/link'
import { EMPTY_FORM_STATE, type FormAction } from '@/lib/form-state'
import { ActionForm } from '@/components/ActionForm'
import { FormError } from '@/components/FormError'
import { SubmitButton } from '@/components/SubmitButton'
import { useFormAction } from '@/components/useFormAction'
import { displayName } from '@/features/members/members.types'
import { SONG_INSTRUMENTS, instrumentLabel } from '@/features/schedule/schedule.logic'
import { deleteCandidateAction, removeSongPartAction } from '../songs.actions'
import { VOTE_MARK, songLabel } from '../songs.logic'
import { VOTE_VALUES, type SongCandidate } from '../songs.types'

/** 見ている人。manage は、ほかの人の候補と担当も直せるか */
export type SongViewer = { id: string; name: string; manage: boolean }

type Props = { pollId: string; open: boolean; candidate: SongCandidate; viewer: SongViewer; partAction: FormAction }

function PartForm({ partAction, candidate, viewer }: Pick<Props, 'partAction' | 'candidate' | 'viewer'>) {
  const [state, form] = useFormAction(partAction, EMPTY_FORM_STATE)
  return (
    <form {...form}>
      <FormError message={state.error} />
      <input type="hidden" name="candidateId" value={candidate.id} />
      <div className="part-form">
        <select name="instrument" aria-label="楽器" defaultValue="" required>
          <option value="" disabled>
            楽器を選ぶ
          </option>
          {SONG_INSTRUMENTS.map((key) => (
            <option key={key} value={key}>
              {instrumentLabel(key)}
            </option>
          ))}
        </select>
        <input type="text" name="player" aria-label="担当する人の名前" defaultValue={viewer.name} required maxLength={40} />
        <SubmitButton className="btn btn-small">担当に入れる</SubmitButton>
      </div>
    </form>
  )
}

/** 候補を開いたときの中身: 担当・投票した人・編集と削除 */
export function SongPanel({ pollId, open, candidate, viewer, partAction }: Props) {
  const label = songLabel(candidate)
  return (
    <div className="song-panel">
      <p>
        <strong>担当</strong>
      </p>
      {candidate.parts.length === 0 && <p className="meta">なし</p>}
      <ul>
        {candidate.parts.map((part) => (
          <li key={part.id}>
            {instrumentLabel(part.instrument)}: {part.player}
            {open && (viewer.manage || part.addedBy === viewer.id) && (
              <ActionForm action={removeSongPartAction.bind(null, pollId, part.id)} style={{ display: 'inline' }}>
                {' '}
                <SubmitButton className="linklike" ariaLabel={`${instrumentLabel(part.instrument)}の ${part.player} を外す`}>
                  外す
                </SubmitButton>
              </ActionForm>
            )}
          </li>
        ))}
      </ul>
      {open && <PartForm partAction={partAction} candidate={candidate} viewer={viewer} />}
      <p>
        <strong>投票した人</strong>
      </p>
      {candidate.votes.length === 0 && <p className="meta">なし</p>}
      {VOTE_VALUES.map((value) => {
        const names = candidate.votes.filter((vote) => vote.value === value).map((vote) => displayName(vote.user))
        return (
          names.length > 0 && (
            <p key={value}>
              {VOTE_MARK[value]} {names.join('、')}
            </p>
          )
        )
      })}
      {open && (viewer.manage || candidate.createdBy?.id === viewer.id) && (
        <div className="entry-footer">
          <Link href={`/songs/${pollId}/candidates/${candidate.id}`} aria-label={`${label} を編集`}>
            編集
          </Link>
          <span className="sep">|</span>
          <ActionForm action={deleteCandidateAction.bind(null, pollId, candidate.id)} style={{ display: 'inline' }}>
            <SubmitButton className="linklike danger" confirm={`「${label}」を候補から消しますか？\n票と担当も消えます。`}>
              候補から消す
            </SubmitButton>
          </ActionForm>
        </div>
      )}
    </div>
  )
}
