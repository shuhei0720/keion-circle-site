'use server'

import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { runButtonAction } from '@/lib/action'
import { siteBaseUrl } from '@/lib/notifications'
import { requireUser } from '@/lib/session'
import { OAUTH_STATE_COOKIE } from './youtube.logic'
import { beginConnection, disconnectYouTube } from './youtube-connection.service'

/** 「YouTube とつなぐ」。Google の許可の画面へ送る */
export async function connectYouTubeAction(): Promise<void> {
  const actor = await requireUser('/posts/videos')
  const { url, state } = beginConnection(actor)
  const jar = await cookies()
  // lax: Google の画面からの戻りで送られる必要がある
  jar.set(OAUTH_STATE_COOKIE, state, { httpOnly: true, secure: siteBaseUrl().startsWith('https:'), sameSite: 'lax', path: '/api/youtube', maxAge: 600 })
  redirect(url)
}

export async function disconnectYouTubeAction(): Promise<void> {
  const actor = await requireUser('/posts/videos')
  await runButtonAction('youtube.disconnect', () => disconnectYouTube(actor))
}
