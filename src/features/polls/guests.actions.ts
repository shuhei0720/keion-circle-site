'use server'

import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { actionError, formText, refreshSite, runButtonAction } from '@/lib/action'
import type { FormState } from '@/lib/form-state'
import { clientAddress } from '@/lib/login-guard'
import { answerPath } from './guests.logic'
import { deleteGuestAnswer, saveGuestAnswer, TakenNameError } from './guests.service'
import { answersFrom } from './polls.logic'
import type { AnswerState } from './polls.types'

/** 登録していない人の回答を保存する。ログインしていなくても呼べる。鍵を確かめるのは service */
export async function saveGuestAnswerAction(shareKey: string, guestId: string | null, _prev: FormState, formData: FormData): Promise<AnswerState> {
  let guest: { id: string; name: string }
  try {
    const raw = { guestId, name: formText(formData, 'name'), answers: answersFrom(formData), comment: formText(formData, 'comment') }
    guest = await saveGuestAnswer(shareKey, raw, clientAddress(await headers()), new Date())
  } catch (err) {
    return { ...actionError('poll.guestAnswer', err), ...(err instanceof TakenNameError ? { takenId: err.guestId } : {}) }
  }
  refreshSite()
  return { error: null, saved: true, guest }
}

/** 登録していない人の回答を消す。消した回答を直す欄が残らないように、回答のページを開き直す（ログインしている人は、そこから日程調整のページへ移る） */
export async function deleteGuestAnswerAction(shareKey: string, guestId: string): Promise<void> {
  await runButtonAction('poll.guestDelete', () => deleteGuestAnswer(shareKey, guestId))
  redirect(answerPath(encodeURIComponent(shareKey)))
}
