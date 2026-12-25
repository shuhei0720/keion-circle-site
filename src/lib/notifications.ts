// メンバーへのお知らせメール。文面は素朴なテキスト中心にする。
import { Resend } from 'resend'
import { log } from '@/lib/logging/logger'

export type Notice = {
  /** 件名 */
  subject: string
  /** 本文の行（1要素が1段落） */
  lines: string[]
  /** リンクの説明（例: 「活動報告を読む」） */
  linkLabel: string
  /** サイト内のパス（例: /posts/abc） */
  path: string
}

export type Recipient = { email: string; name: string | null }

export function siteBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || process.env.AUTH_URL || process.env.NEXTAUTH_URL || 'http://localhost:3000').replace(/\/$/, '')
}

const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

/** 1通ぶんの件名と本文を組み立てる（純粋関数） */
export function buildNoticeEmail(notice: Notice, recipientName: string | null, baseUrl: string): { subject: string; text: string; html: string } {
  const url = `${baseUrl}${notice.path}`
  const greeting = `${recipientName?.trim() || 'メンバー'} さん`
  const footer = 'このメールは BOLD 軽音 メンバーサイトからお送りしています。\nお知らせメールが不要な場合は、マイページで止められます。'
  const text = [greeting, '', ...notice.lines, '', `${notice.linkLabel}:`, url, '', '--', footer, `${baseUrl}/profile`].join('\n')
  const html = [
    '<div style="font-family:sans-serif;font-size:15px;line-height:1.7;color:#222">',
    `<p>${escapeHtml(greeting)}</p>`,
    ...notice.lines.map((line) => `<p>${escapeHtml(line).replace(/\n/g, '<br>')}</p>`),
    `<p><a href="${escapeHtml(url)}">${escapeHtml(notice.linkLabel)}</a><br><span style="font-size:12px;color:#666">${escapeHtml(url)}</span></p>`,
    '<hr style="border:0;border-top:1px dotted #999">',
    `<p style="font-size:12px;color:#666">${escapeHtml(footer).replace(/\n/g, '<br>')}<br><a href="${escapeHtml(baseUrl)}/profile">${escapeHtml(baseUrl)}/profile</a></p>`,
    '</div>',
  ].join('')
  return { subject: notice.subject, text, html }
}

const BATCH_SIZE = 100

/**
 * お知らせメールを送る。送信に失敗しても例外を投げない（お知らせの失敗で本体の操作を失敗にしないため）。
 * 送信はまとめて行う（1通ずつ同時に送ると、送信サービスの回数制限に当たって届かない人が出る）。
 */
export async function sendNotice(recipients: Recipient[], notice: Notice): Promise<{ sent: number; failed: number }> {
  if (recipients.length === 0) return { sent: 0, failed: 0 }
  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey || apiKey.startsWith('re_dev_') || apiKey.startsWith('re_test_')) {
    // 送信用の鍵が無い環境（ローカル開発・CI）では送らない
    return { sent: 0, failed: 0 }
  }
  const resend = new Resend(apiKey)
  const from = process.env.RESEND_FROM_EMAIL || 'noreply@bold-osaka-keion.fyi'
  const baseUrl = siteBaseUrl()
  let sent = 0
  let failed = 0
  for (let i = 0; i < recipients.length; i += BATCH_SIZE) {
    const batch = recipients.slice(i, i + BATCH_SIZE)
    try {
      const { error } = await resend.batch.send(
        batch.map((recipient) => ({ from, to: recipient.email, ...buildNoticeEmail(notice, recipient.name, baseUrl) }))
      )
      if (error) throw new Error(error.message)
      sent += batch.length
    } catch (err) {
      failed += batch.length
      log.error('notice.send', err, { path: notice.path, count: batch.length })
    }
  }
  if (sent > 0) log.info('notice.send', { path: notice.path, sent, failed })
  return { sent, failed }
}
