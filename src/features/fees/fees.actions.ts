'use server'

import { after } from 'next/server'
import { redirect } from 'next/navigation'
import { actionError, formText, formTexts, refreshSite, runButtonAction } from '@/lib/action'
import type { FormState } from '@/lib/form-state'
import { log } from '@/lib/logging/logger'
import { requireUser } from '@/lib/session'
import { createFeeSheetAsAdmin, deleteFeeSheetAsAdmin, notifyFeeSheetCreated, settleFeeEntry, updateFeeSheetAsAdmin } from './fees.service'

const feePath = (id: string) => `/fees/${id}`

/** 集金の表の作成・更新。選んだメンバーは `member`、その人だけの金額は `amount:<メンバーのID>` の名前で届く */
export async function saveFeeSheetAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireUser('/fees')
  const id = formText(formData, 'targetId')
  const raw = {
    title: formText(formData, 'title'),
    direction: formText(formData, 'direction'),
    note: formText(formData, 'note'),
    deadline: formText(formData, 'deadline'),
    amountMode: formText(formData, 'amountMode'),
    amount: formText(formData, 'amount'),
    members: formTexts(formData, 'member').map((userId) => ({ userId, amount: formText(formData, `amount:${userId}`) })),
    guests: formText(formData, 'guests'),
  }
  let sheetId = id
  try {
    if (id) {
      await updateFeeSheetAsAdmin(actor, id, raw, formText(formData, 'baseVersion'), new Date())
    } else {
      sheetId = await createFeeSheetAsAdmin(actor, raw, new Date())
      const created = sheetId
      // お知らせメールは応答を返したあとに送る。失敗しても、作成は成功のままにする
      after(() => notifyFeeSheetCreated(actor.id, created).catch((err) => log.error('fee.notifyCreated', err, { sheetId: created })))
    }
  } catch (err) {
    return actionError('fee.save', err)
  }
  refreshSite()
  redirect(feePath(sheetId))
}

/** 「受け取った」を付ける・取り消す。amount は、押した人に見えていた金額 */
export async function settleFeeEntryAction(sheetId: string, entryId: string, amount: number, settled: boolean): Promise<void> {
  const actor = await requireUser(feePath(sheetId))
  await runButtonAction('fee.settle', () => settleFeeEntry(actor, { sheetId, entryId, amount }, settled === true, new Date()))
}

export async function deleteFeeSheetAction(id: string): Promise<void> {
  const actor = await requireUser('/fees')
  await runButtonAction('fee.delete', () => deleteFeeSheetAsAdmin(actor, id))
  redirect('/fees')
}
