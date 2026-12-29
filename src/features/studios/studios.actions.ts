'use server'

import { actionError } from '@/lib/action'
import type { FormState } from '@/lib/form-state'
import { requireUser } from '@/lib/session'
import { setUsualStudio } from './studios.service'

/** 「次からも上に出す」。開いている画面の並びは変えないので、画面の再検証はしない */
export async function setUsualStudioAction(studioId: string, usual: boolean): Promise<FormState> {
  const actor = await requireUser('/polls')
  try {
    await setUsualStudio(actor, String(studioId), usual === true)
  } catch (err) {
    return actionError('studio.usual', err)
  }
  return { error: null, saved: true }
}
