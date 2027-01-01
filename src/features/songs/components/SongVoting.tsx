'use client'

import { useState } from 'react'
import { EMPTY_FORM_STATE, type FormAction } from '@/lib/form-state'
import { FormError } from '@/components/FormError'
import { SubmitButton } from '@/components/SubmitButton'
import { useFormAction } from '@/components/useFormAction'
import { displayName } from '@/features/members/members.types'
import { VOTE_FORM_ID, VOTE_LIMITS, VOTE_MARK, VOTE_POINTS, countVotes, isVoteValue, overLimitMessage, songLabel } from '../songs.logic'
import { VOTE_VALUES, type RankedCandidate, type VoteValue } from '../songs.types'
import { SongLinks } from './SongLinks'
import { SongPanel, type SongViewer } from './SongPanel'
import { useFormValues } from './useFormValues'

type Props = {
  pollId: string
  voteAction: FormAction
  partAction: FormAction
  /** 投票できるか（受付中か） */
  open: boolean
  /** 点の多い順 */
  songs: RankedCandidate[]
  /** 候補の ID を、出した順に並べたもの */
  addedOrder: string[]
  viewer: SongViewer
  /** 担当に選べるメンバーの名前 */
  members: string[]
}

/** 候補の一覧。受付中は ◎○△ を選び、下に付いてくる棒のボタンでまとめて保存する */
export function SongVoting({ pollId, voteAction, partAction, open, songs, addedOrder, viewer, members }: Props) {
  const [state, form, saving] = useFormAction(voteAction, EMPTY_FORM_STATE)
  const savedVote = ({ candidate }: RankedCandidate): VoteValue | 'none' => candidate.votes.find((vote) => vote.user.id === viewer.id)?.value ?? 'none'
  const { values, readValues, forgetValues } = useFormValues(form.ref, saving, songs.map((song) => `${song.candidate.id}:${savedVote(song)}`).join())
  const [byPoints, setByPoints] = useState(!open)
  const [shown, setShown] = useState<string | null>(null)

  const listed = byPoints ? songs : addedOrder.flatMap((id) => songs.find((song) => song.candidate.id === id) ?? [])
  const chosenVote = (song: RankedCandidate) => values?.get(`vote:${song.candidate.id}`) ?? savedVote(song)
  /**
   * 選択のもとの値。別の画面で入れた票が届いたら、それに合わせる（前のままだと、送ったときに「取り消した」と読まれる）。
   * ただし、この画面で選び直して、まだ保存していない曲は、はじめの値のままにする（選択を消さないため）
   */
  const openedVote = (song: RankedCandidate) => {
    const opened = values?.get(`was:${song.candidate.id}`) ?? savedVote(song)
    const touched = chosenVote(song) !== opened && chosenVote(song) !== savedVote(song)
    return touched ? String(opened) : savedVote(song)
  }
  // 前に自分を入れた楽器を、次の曲でも選んでおく
  const usual = songs.flatMap(({ candidate }) => candidate.parts).findLast((part) => part.player === viewer.name)?.instrument ?? ''
  const counts = countVotes(songs.map(chosenVote).filter(isVoteValue))
  const over = overLimitMessage(counts)
  const unsaved = songs.some((song) => chosenVote(song) !== savedVote(song))
  // 保存を断られたあとに票を選び直したら、前の知らせは出さない（直したのに、赤い文が残らないように）
  const picked = songs.map((song) => `${song.candidate.id}:${chosenVote(song)}`).join()
  const [answered, setAnswered] = useState({ state, picked })
  if (answered.state !== state) setAnswered({ state, picked })
  const error = answered.state === state && answered.picked !== picked ? null : state.error

  return (
    <div onChange={readValues}>
      {songs.length > 1 && (
        <p className="song-order" role="group" aria-label="並べ方">
          {[false, true].map((points) => (
            <button key={String(points)} type="button" className="btn btn-small" aria-pressed={byPoints === points} onClick={() => setByPoints(points)}>
              {points ? '点の多い順' : '出した順'}
            </button>
          ))}
        </p>
      )}
      <ul className="line-list songs">
        {listed.map((song) => {
          const { candidate, points, rank } = song
          const { id } = candidate
          const label = songLabel(candidate)
          return (
            <li key={id}>
              <div className="song-head">
                <p className="row-title">
                  {candidate.chosen && <span className="tag">決定</span>} {candidate.title}
                  {candidate.artist && <small> {candidate.artist}</small>}
                </p>
                <span className="song-points">
                  {rank !== null && `${rank}位 `}
                  <strong>{points}</strong>点
                </span>
              </div>
              <p className="meta facts">
                <SongLinks song={candidate} />
                <span>推薦: {displayName(candidate.createdBy)}</span>
              </p>
              {candidate.note && <p className="song-note">{candidate.note}</p>}
              <div className="song-foot">
                {/* もとの値が変わったら、選択を作り直す（ブラウザは、一度選んだ欄を、もとの値が変わっても動かさない） */}
                {open && (
                  <span key={openedVote(song)} className="choice votes" role="radiogroup" aria-label={`${label} への票`}>
                    {[...VOTE_VALUES, 'none' as const].map((value) => (
                      <span key={value} className="opt">
                        <input type="radio" id={`vote-${id}-${value}`} form={VOTE_FORM_ID} name={`vote:${id}`} value={value} defaultChecked={openedVote(song) === value} disabled={saving} />
                        <label htmlFor={`vote-${id}-${value}`} className={value}>
                          <span aria-hidden="true">{value === 'none' ? '−' : VOTE_MARK[value]}</span>
                          <span className="sr-only">{value === 'none' ? '入れない' : `${VOTE_MARK[value]} ${VOTE_POINTS[value]}点`}</span>
                        </label>
                      </span>
                    ))}
                  </span>
                )}
                <button type="button" className="linklike song-more" aria-expanded={shown === id} aria-label={`${label} の担当と投票した人`} onClick={() => setShown(shown === id ? null : id)}>
                  担当{candidate.parts.length}・票{candidate.votes.length} <span aria-hidden="true">{shown === id ? '▲' : '▼'}</span>
                </button>
              </div>
              {shown === id && <SongPanel pollId={pollId} open={open} candidate={candidate} viewer={viewer} members={members} usual={usual} partAction={partAction} />}
            </li>
          )
        })}
      </ul>
      {open && (
        <form {...form} id={VOTE_FORM_ID} className="vote-bar" onReset={forgetValues}>
          <FormError message={error} />
          {songs.map((song) => (
            <input key={song.candidate.id} type="hidden" name={`was:${song.candidate.id}`} value={openedVote(song)} />
          ))}
          <p>
            {over ? (
              // 上の知らせと同じ文は、2つ出さない
              !error?.startsWith(over) && <strong className="danger">{over}</strong>
            ) : (
              <>
                残り{' '}
                {VOTE_VALUES.map((value) => (
                  <span key={value} className="vote-left">
                    {VOTE_MARK[value]} <strong>{VOTE_LIMITS[value] - counts[value]}</strong>
                  </span>
                ))}
              </>
            )}
            <span className="meta" role="status">
              {unsaved ? '未保存' : state.saved ? '投票を保存しました' : ''}
            </span>
          </p>
          <SubmitButton className="btn btn-primary" pendingLabel="保存中…">
            投票を保存
          </SubmitButton>
        </form>
      )}
    </div>
  )
}
