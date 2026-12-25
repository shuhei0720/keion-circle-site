'use server'

import { actionError, refreshSite } from '@/lib/action'
import type { FormState } from '@/lib/form-state'
import { requireUser } from '@/lib/session'
import { takeBackupNow } from './backup.service'

/** いまの内容を、すぐにバックアップする（サイト管理者） */
export async function takeBackupAction(): Promise<FormState> {
  const user = await requireUser('/backup')
  try {
    await takeBackupNow(user, new Date())
  } catch (err) {
    return actionError('backup.takeNow', err)
  }
  refreshSite()
  return { error: null, saved: true }
}
