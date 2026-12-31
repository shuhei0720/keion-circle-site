'use server'

import { after } from 'next/server'
import { redirect } from 'next/navigation'
import { actionError, formText, formTexts, refreshSite, runButtonAction } from '@/lib/action'
import type { FormState } from '@/lib/form-state'
import { log } from '@/lib/logging/logger'
import { requireUser } from '@/lib/session'
import { pickedInstrument, schedulePath } from '@/features/schedule/schedule.logic'
import { songLabel } from './songs.logic'
import {
  addCandidate,
  addCandidatesFromText,
  addSongPart,
  createSongPollAsAdmin,
  decideSongPoll,
  deleteCandidateAsOwner,
  deleteSongPollAsAdmin,
  notifySongPollCreated,
  notifySongPollDecided,
  removeSongPart,
  reopenSongPoll,
  updateCandidateAsOwner,
  updateSongPollAsAdmin,
  voteSongs,
} from './songs.service'
import type { SongFormState } from './songs.types'

const songPath = (pollId: string) => `/songs/${pollId}`

/** 曲の投票の作成・更新 */
export async function saveSongPollAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireUser('/songs')
  const id = formText(formData, 'targetId')
  const raw = { title: formText(formData, 'title'), description: formText(formData, 'description'), deadline: formText(formData, 'deadline'), eventId: formText(formData, 'eventId') }
  let pollId = id
  try {
    if (id) {
      await updateSongPollAsAdmin(actor, id, raw, formText(formData, 'baseVersion'), new Date())
    } else {
      pollId = await createSongPollAsAdmin(actor, raw, { carryOver: formText(formData, 'carryOver') === 'on' }, new Date())
      const created = pollId
      // お知らせメールは応答を返したあとに送る。失敗しても、作成は成功のままにする
      after(() => notifySongPollCreated(actor.id, created).catch((err) => log.error('song.notifyCreated', err, { songPollId: created })))
    }
  } catch (err) {
    return actionError('song.save', err)
  }
  refreshSite()
  redirect(songPath(pollId))
}

/** 演奏する曲を決める */
export async function decideSongPollAction(pollId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireUser(songPath(pollId))
  let eventId: string | null
  try {
    ;({ eventId } = await decideSongPoll(actor, pollId, { candidateIds: formTexts(formData, 'candidateId'), eventId: formText(formData, 'eventId') }, new Date()))
  } catch (err) {
    return actionError('song.decide', err)
  }
  after(() => notifySongPollDecided(actor.id, pollId).catch((err) => log.error('song.notifyDecided', err, { songPollId: pollId })))
  refreshSite()
  redirect(eventId ? schedulePath('event', eventId) : songPath(pollId))
}

export async function reopenSongPollAction(pollId: string): Promise<void> {
  const actor = await requireUser(songPath(pollId))
  await runButtonAction('song.reopen', () => reopenSongPoll(actor, pollId))
}

export async function deleteSongPollAction(pollId: string): Promise<void> {
  const actor = await requireUser('/songs')
  await runButtonAction('song.delete', () => deleteSongPollAsAdmin(actor, pollId))
  redirect('/songs')
}

/** 投票する。候補ごとの値は `vote:<候補のID>`、画面を開いたときの値は `was:<候補のID>` の名前で届く */
export async function voteSongsAction(pollId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireUser(songPath(pollId))
  const valuesOf = (prefix: string) => Object.fromEntries([...formData.entries()].flatMap(([name, value]) => (name.startsWith(prefix) ? [[name.slice(prefix.length), value]] : [])))
  try {
    await voteSongs(actor, pollId, valuesOf('vote:'), valuesOf('was:'))
  } catch (err) {
    return actionError('song.vote', err)
  }
  refreshSite()
  return { error: null, saved: true }
}

const candidateFields = (formData: FormData) => ({
  title: formText(formData, 'title'),
  artist: formText(formData, 'artist'),
  youtubeUrl: formText(formData, 'youtubeUrl'),
  lyricsUrl: formText(formData, 'lyricsUrl'),
  length: formText(formData, 'length'),
  note: formText(formData, 'note'),
})

/** 候補を1曲出す */
export async function addCandidateAction(pollId: string, _prev: SongFormState, formData: FormData): Promise<SongFormState> {
  const actor = await requireUser(songPath(pollId))
  let message: string
  try {
    message = `「${songLabel(await addCandidate(actor, pollId, candidateFields(formData)))}」を候補に足しました。`
  } catch (err) {
    return actionError('song.candidate.add', err)
  }
  refreshSite()
  return { error: null, message }
}

/** 貼り付けた文字から、候補をまとめて出す */
export async function pasteCandidatesAction(pollId: string, _prev: SongFormState, formData: FormData): Promise<SongFormState> {
  const actor = await requireUser(songPath(pollId))
  let message: string
  try {
    const { added, skipped } = await addCandidatesFromText(actor, pollId, formText(formData, 'songs'))
    message = `${added}曲を足しました。${skipped > 0 ? `${skipped}曲は、もう出ているのでとばしました。` : ''}`
  } catch (err) {
    return actionError('song.candidate.paste', err)
  }
  refreshSite()
  return { error: null, message }
}

export async function updateCandidateAction(pollId: string, candidateId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireUser(songPath(pollId))
  try {
    await updateCandidateAsOwner(actor, pollId, candidateId, candidateFields(formData))
  } catch (err) {
    return actionError('song.candidate.update', err)
  }
  refreshSite()
  redirect(songPath(pollId))
}

export async function deleteCandidateAction(pollId: string, candidateId: string): Promise<void> {
  const actor = await requireUser(songPath(pollId))
  await runButtonAction('song.candidate.delete', () => deleteCandidateAsOwner(actor, pollId, candidateId))
}

/** 担当に入る */
export async function addSongPartAction(pollId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireUser(songPath(pollId))
  try {
    const instrument = pickedInstrument(formText(formData, 'instrument'), formText(formData, 'instrumentName'))
    await addSongPart(actor, pollId, formText(formData, 'candidateId'), { instrument, player: formText(formData, 'player') })
  } catch (err) {
    return actionError('song.part.add', err)
  }
  refreshSite()
  return { error: null, saved: true }
}

export async function removeSongPartAction(pollId: string, partId: string): Promise<void> {
  const actor = await requireUser(songPath(pollId))
  await runButtonAction('song.part.remove', () => removeSongPart(actor, pollId, partId))
}
