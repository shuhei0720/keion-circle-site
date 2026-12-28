'use client'

import Link from 'next/link'
import { useState } from 'react'
import { EMPTY_FORM_STATE, type FormAction } from '@/lib/form-state'
import { ActionForm } from '@/components/ActionForm'
import { FormError } from '@/components/FormError'
import { SubmitButton } from '@/components/SubmitButton'
import { useFormAction } from '@/components/useFormAction'
import { displayName } from '@/features/members/members.types'
import { PartLabel } from '@/features/schedule/components/PartLabel'
import { PlayerInput } from '@/features/schedule/components/PlayerInput'
import { SONG_INSTRUMENTS, instrumentName, partChoice } from '@/features/schedule/schedule.logic'
import { deleteCandidateAction, removeSongPartAction } from '../songs.actions'
import { VOTE_MARK, songLabel } from '../songs.logic'
import { VOTE_VALUES, type SongCandidate } from '../songs.types'

/** 見ている人。manage は、ほかの人の候補と担当も直せるか */
export type SongViewer = { id: string; name: string; manage: boolean }

type Props = {
  pollId: string
  open: boolean
  candidate: SongCandidate
  viewer: SongViewer
  /** 担当に選べるメンバーの名前 */
  members: string[]
  /** はじめから選んでおく楽器。まだ無ければ空文字 */
  usual: string
  partAction: FormAction
}

function PartForm({ partAction, candidate, viewer, members, usual }: Pick<Props, 'partAction' | 'candidate' | 'viewer' | 'members' | 'usual'>) {
  const [state, form] = useFormAction(partAction, EMPTY_FORM_STATE)
  // 足せたら、人の欄を自分に戻す（count を変えて、欄を作り直す）
  const [player, setPlayer] = useState({ name: viewer.name, count: 0 })
  return (
    <form {...form} onReset={() => setPlayer(({ count }) => ({ name: viewer.name, count: count + 1 }))}>
      <FormError message={state.error} />
      <input type="hidden" name="candidateId" value={candidate.id} />
      <div className="part-form">
        <select key={usual} name="instrument" aria-label="楽器" defaultValue={usual} required>
          <option value="" disabled>
            楽器を選ぶ
          </option>
          {SONG_INSTRUMENTS.map((key) => (
            <option key={key} value={key}>
              {partChoice(key)}
            </option>
          ))}
        </select>
        <PlayerInput key={player.count} name="player" label="担当する人" members={members} value={player.name} onChange={(name) => setPlayer(({ count }) => ({ name, count }))} required />
        <SubmitButton className="btn btn-small">担当に入れる</SubmitButton>
      </div>
    </form>
  )
}

/** 候補を開いたときの中身: 担当・投票した人・編集と削除 */
export function SongPanel({ pollId, open, candidate, viewer, members, usual, partAction }: Props) {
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
            <PartLabel instrument={part.instrument} player={part.player} />
            {open && (viewer.manage || part.addedBy === viewer.id) && (
              <ActionForm action={removeSongPartAction.bind(null, pollId, part.id)} style={{ display: 'inline' }}>
                {' '}
                <SubmitButton className="linklike" ariaLabel={`${instrumentName(part.instrument)}の ${part.player} を外す`}>
                  外す
                </SubmitButton>
              </ActionForm>
            )}
          </li>
        ))}
      </ul>
      {open && <PartForm partAction={partAction} candidate={candidate} viewer={viewer} members={members} usual={usual} />}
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
            <SubmitButton className="linklike danger" confirm={{ text: `「${label}」を候補から消しますか？\n票と担当も消えます。`, yes: '候補から消す' }}>
              候補から消す
            </SubmitButton>
          </ActionForm>
        </div>
      )}
    </div>
  )
}
