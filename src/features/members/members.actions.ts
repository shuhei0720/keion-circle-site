'use server'

import { after } from 'next/server'
import { actionError, formText, formTexts, refreshSite, runButtonAction } from '@/lib/action'
import type { FormState } from '@/lib/form-state'
import { log } from '@/lib/logging/logger'
import { requireUser } from '@/lib/session'
import { removeAvatarImages } from '@/features/media/media.service'
import { hideSetup } from './setup-later'
import { changeNotifications, changeRole, removeOwnAvatar, removeUser, saveOwnAvatar, unusedAvatars } from './members.service'
import { saveOwnProfile } from './profile.service'

export async function saveProfileAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser('/profile')
  try {
    const raw = {
      name: formText(formData, 'name'),
      bio: formText(formData, 'bio'),
      instruments: formTexts(formData, 'instruments'),
      otherInstruments: formTexts(formData, 'otherInstruments'),
      emailNotifications: formData.get('emailNotifications') === 'on',
    }
    await saveOwnProfile(user, raw, new Date())
  } catch (err) {
    return actionError('members.saveProfile', err)
  }
  refreshSite()
  return { error: null, saved: true }
}

/** アップロード済みの画像を、自分のアイコンにする */
export async function saveAvatarAction(url: string): Promise<FormState> {
  const user = await requireUser('/profile')
  try {
    const { previousUrl } = await saveOwnAvatar(user, url)
    // 前のアイコンは、応答を返したあとで保存先から消す
    if (previousUrl) after(() => removeAvatarImages([previousUrl]))
  } catch (err) {
    return actionError('members.saveAvatar', err)
  }
  refreshSite()
  return { error: null, saved: true }
}

/** アイコン用に送ったあと、使わなかった自分の写真を片付ける。失敗しても画面は止めない */
export async function discardAvatarsAction(urls: string[]): Promise<void> {
  const user = await requireUser('/profile')
  try {
    await removeAvatarImages(await unusedAvatars(user, urls))
  } catch (err) {
    log.error('members.discardAvatars', err, { userId: user.id })
  }
}

export async function removeAvatarAction(): Promise<void> {
  const user = await requireUser('/profile')
  await runButtonAction('members.removeAvatar', async () => {
    const { previousUrl } = await removeOwnAvatar(user)
    if (previousUrl) after(() => removeAvatarImages([previousUrl]))
  })
}

/** ホームの「通知: 未設定」を、この端末でしばらく出さない */
export async function hideSetupAction(): Promise<void> {
  await requireUser('/')
  await runButtonAction('members.hideSetup', hideSetup)
}

export async function changeRoleAction(userId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser('/users/manage')
  try {
    await changeRole(user, userId, formText(formData, 'role'))
  } catch (err) {
    return actionError('members.changeRole', err)
  }
  refreshSite()
  return { error: null, saved: true }
}

export async function changeNotificationsAction(userId: string, enabled: boolean, _prev: FormState): Promise<FormState> {
  const user = await requireUser('/users/manage')
  try {
    await changeNotifications(user, userId, enabled)
  } catch (err) {
    return actionError('members.changeNotifications', err)
  }
  refreshSite()
  return { error: null, saved: true }
}

export async function removeUserAction(userId: string, _prev: FormState): Promise<FormState> {
  const user = await requireUser('/users/manage')
  try {
    const { avatarUrl } = await removeUser(user, userId)
    if (avatarUrl) after(() => removeAvatarImages([avatarUrl]))
  } catch (err) {
    return actionError('members.removeUser', err)
  }
  refreshSite()
  return { error: null, saved: true }
}
