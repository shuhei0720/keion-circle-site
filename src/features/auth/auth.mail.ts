// メール確認・パスワード再設定のメールを送る。
import { Resend } from 'resend'
import { AppError } from '@/lib/errors'
import { log } from '@/lib/logging/logger'
import { siteBaseUrl } from '@/lib/notifications'

type AuthMail = { subject: string; lines: string[]; linkLabel: string; url: string; note: string }

const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

/** メールの文面を組み立てる（純粋関数） */
export function buildAuthMail(kind: 'verify' | 'reset', token: string, baseUrl: string): AuthMail {
  if (kind === 'verify') {
    return {
      subject: '【BOLD軽音】メールアドレスの確認',
      lines: ['BOLD 軽音 メンバーサイトへの登録ありがとうございます。', '下のリンクを開くと、メールアドレスの確認が終わり、ログインできるようになります。'],
      linkLabel: 'メールアドレスを確認する',
      url: `${baseUrl}/api/auth/verify-email?token=${token}`,
      note: 'このリンクは24時間有効です。心当たりがない場合は、このメールを無視してください。',
    }
  }
  return {
    subject: '【BOLD軽音】パスワードの再設定',
    lines: ['パスワードの再設定を受け付けました。', '下のリンクを開いて、新しいパスワードを設定してください。'],
    linkLabel: '新しいパスワードを設定する',
    url: `${baseUrl}/auth/reset-password?token=${token}`,
    note: 'このリンクは1時間有効です。心当たりがない場合は、このメールを無視してください（パスワードは変わりません）。',
  }
}

/**
 * メールを送る。送れなかったときは、利用者に見せてよい文面の例外を投げる。
 * リンクはパスワードと同じ働きをするので、記録には残さない。
 */
export async function sendAuthMail(kind: 'verify' | 'reset', to: string, token: string): Promise<void> {
  const mail = buildAuthMail(kind, token, siteBaseUrl())
  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey || apiKey.startsWith('re_dev_') || apiKey.startsWith('re_test_')) {
    // 手元の開発環境ではメールを送らず、リンクを画面（標準出力）に出す
    if (process.env.NODE_ENV === 'development') process.stdout.write(`\n[開発用] ${mail.linkLabel}: ${mail.url}\n\n`)
    else log.warn('auth.sendMail.skipped', { kind })
    return
  }
  const text = [...mail.lines, '', `${mail.linkLabel}:`, mail.url, '', mail.note].join('\n')
  const html = [
    '<div style="font-family:sans-serif;font-size:15px;line-height:1.7;color:#222">',
    ...mail.lines.map((line) => `<p>${escapeHtml(line)}</p>`),
    `<p><a href="${escapeHtml(mail.url)}">${escapeHtml(mail.linkLabel)}</a></p>`,
    `<p style="font-size:12px;color:#666">${escapeHtml(mail.note)}</p>`,
    '</div>',
  ].join('')
  try {
    const { error } = await new Resend(apiKey).emails.send({ from: process.env.RESEND_FROM_EMAIL || 'onboarding@resend.dev', to, subject: mail.subject, text, html })
    if (error) throw new Error(error.message)
  } catch (err) {
    log.error('auth.sendMail', err, { kind })
    throw new AppError('メールを送れませんでした。時間をおいて、もう一度お試しください。')
  }
}
