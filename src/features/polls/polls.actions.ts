'use server'

import { after } from 'next/server'
import { redirect } from 'next/navigation'
import { actionError, formText, formTexts, refreshSite, runButtonAction } from '@/lib/action'
import type { FormState } from '@/lib/form-state'
import { log } from '@/lib/logging/logger'
import { requireUser } from '@/lib/session'
import { schedulePath } from '@/features/schedule/schedule.logic'
import { answersFrom } from './polls.logic'
import {
  answerPoll,
  cancelPoll,
  createPollAsMember,
  decidePoll,
  deletePollAsManager,
  notifyPollCreated,
  notifyPollDecided,
  reopenPoll,
  updatePollAsManager,
  withdrawAnswer,
} from './polls.service'

/** 日程調整の作成・更新 */
export async function savePollAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireUser('/polls')
  const id = formText(formData, 'targetId')
  // 候補は、日付・始まり・終わりの欄が同じ順に並んで届く
  const starts = formTexts(formData, 'optionTimes')
  const ends = formTexts(formData, 'optionEnds')
  const raw = {
    title: formText(formData, 'title'),
    description: formText(formData, 'description'),
    kind: formText(formData, 'kind'),
    location: formText(formData, 'location'),
    locationUrl: formText(formData, 'locationUrl'),
    afterParty: formText(formData, 'afterParty'),
    deadline: formText(formData, 'deadline'),
    options: formTexts(formData, 'optionDays').map((day, i) => `${day}T${starts[i] ?? ''}${ends[i] ? `/${ends[i]}` : ''}`),
  }
  let pollId = id
  try {
    if (id) {
      await updatePollAsManager(actor, id, raw, formText(formData, 'baseVersion'), new Date())
    } else {
      pollId = await createPollAsMember(actor, raw, new Date())
      const created = pollId
      // お知らせメールは応答を返したあとに送る。失敗しても日程調整の作成は成功のままにする
      after(() => notifyPollCreated(actor.id, created).catch((err) => log.error('poll.notifyCreated', err, { pollId: created })))
    }
  } catch (err) {
    return actionError('poll.save', err)
  }
  refreshSite()
  redirect(`/polls/${pollId}`)
}

/** 回答する */
export async function answerPollAction(pollId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireUser(`/polls/${pollId}`)
  try {
    await answerPoll(actor, pollId, answersFrom(formData), formText(formData, 'comment'))
  } catch (err) {
    return actionError('poll.answer', err)
  }
  refreshSite()
  return { error: null, saved: true }
}

export async function withdrawAnswerAction(pollId: string): Promise<void> {
  const actor = await requireUser(`/polls/${pollId}`)
  await runButtonAction('poll.withdraw', () => withdrawAnswer(actor, pollId))
}

/** 日程を確定して、予定を作る */
export async function decidePollAction(pollId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireUser(`/polls/${pollId}`)
  let schedule: Awaited<ReturnType<typeof decidePoll>>
  try {
    schedule = await decidePoll(
      actor,
      pollId,
      {
        optionId: formText(formData, 'optionId'),
        kind: formText(formData, 'kind'),
        title: formText(formData, 'title'),
        location: formText(formData, 'location'),
        locationUrl: formText(formData, 'locationUrl'),
        afterParty: formText(formData, 'afterParty'),
        booking: formText(formData, 'booking'),
      },
      { baseVersion: formText(formData, 'baseVersion'), now: new Date() }
    )
  } catch (err) {
    return actionError('poll.decide', err)
  }
  after(() => notifyPollDecided(actor.id, pollId).catch((err) => log.error('poll.notifyDecided', err, { pollId })))
  refreshSite()
  redirect(schedulePath(schedule.kind, schedule.id))
}

export async function cancelPollAction(pollId: string): Promise<void> {
  const actor = await requireUser(`/polls/${pollId}`)
  await runButtonAction('poll.cancel', () => cancelPoll(actor, pollId))
}

export async function reopenPollAction(pollId: string): Promise<void> {
  const actor = await requireUser(`/polls/${pollId}`)
  await runButtonAction('poll.reopen', () => reopenPoll(actor, pollId))
}

export async function deletePollAction(pollId: string): Promise<void> {
  const actor = await requireUser('/polls')
  await runButtonAction('poll.delete', () => deletePollAsManager(actor, pollId))
  redirect('/polls')
}
