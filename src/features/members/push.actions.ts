'use server'

import { actionError, refreshSite } from '@/lib/action'
import type { FormState } from '@/lib/form-state'
import { requireUser } from '@/lib/session'
import { addPushDevice, stopPushDevice } from './push.service'

/** ブラウザが作った送り先（PushSubscription を JSON にしたもの）を受け取る */
export async function addPushDeviceAction(device: unknown): Promise<FormState> {
  const user = await requireUser('/profile')
  try {
    await addPushDevice(user, device, new Date())
  } catch (err) {
    return actionError('members.addPushDevice', err)
  }
  refreshSite()
  return { error: null, saved: true }
}

export async function stopPushDeviceAction(endpoint: string): Promise<FormState> {
  const user = await requireUser('/profile')
  try {
    await stopPushDevice(user, String(endpoint))
  } catch (err) {
    return actionError('members.stopPushDevice', err)
  }
  refreshSite()
  return { error: null, saved: true }
}
