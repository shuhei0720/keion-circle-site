// メンバーへのお知らせ。メールと、スマホ・パソコンの通知で送る。メールの文面は素朴なテキスト中心にする。
import { log } from '@/lib/logging/logger'
import { mailSender } from '@/lib/mail'
import { sendPush, type PushMessage } from '@/lib/push'
import { cutText } from '@/lib/text'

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

export type Recipient = {
  /** 利用者の ID。通知を送る端末を探すのに使う */
  id: string
  /** お知らせメールを止めている人は null（通知だけを送る） */
  email: string | null
  name: string | null
  /** この人だけの本文。みんなと同じ行の前に入る */
  lines?: string[]
}

export function siteBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || process.env.AUTH_URL || process.env.NEXTAUTH_URL || 'http://localhost:3000').replace(/\/$/, '')
}

const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

/** 1通ぶんの件名と本文を組み立てる（純粋関数） */
export function buildNoticeEmail(notice: Notice, recipientName: string | null, baseUrl: string): { subject: string; text: string; html: string } {
  const url = `${baseUrl}${notice.path}`
  const greeting = `${recipientName?.trim() || 'メンバー'} さん`
  const footer = 'BOLD 軽音 メンバーサイト\nお知らせメールの停止はマイページから'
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
const PUSH_BODY_MAX = 150

/** 通知に出す題名と本文（純粋関数）。件名の「【BOLD軽音】」は、通知にはサイトの名前が付くので外す */
export function buildPushMessage(notice: Notice): PushMessage {
  return { title: notice.subject.replace(/^【BOLD ?軽音】\s*/, ''), body: cutText(notice.lines.join('\n'), PUSH_BODY_MAX), path: notice.path }
}

/**
 * お知らせを、メールと通知の両方で送る。送信に失敗しても例外を投げない（お知らせの失敗で本体の操作を失敗にしないため）。
 * @returns sent = どちらかが届いた人の数、failed = どちらも届かなかった人の ID。送り先の無い人は、どちらにも入れない
 */
export async function sendNotice(recipients: Recipient[], notice: Notice): Promise<{ sent: number; failed: string[] }> {
  if (recipients.length === 0) return { sent: 0, failed: [] }
  const people = recipients.map(({ lines = [], ...person }) => ({ ...person, notice: { ...notice, lines: [...lines, ...notice.lines] } }))
  const [mail, push] = await Promise.all([sendMails(people), sendPush(new Map(people.map((person) => [person.id, buildPushMessage(person.notice)])), siteBaseUrl())])
  const sent = new Set([...mail.sent, ...push.sent])
  const failed = [...new Set([...mail.failed, ...push.failed])].filter((id) => !sent.has(id))
  if (sent.size > 0) log.info('notice.send', { path: notice.path, sent: sent.size, mail: mail.sent.size, push: push.sent.size, failed: failed.length })
  return { sent: sent.size, failed }
}

/** メールを送る。まとめて送る（1通ずつ同時に送ると、送信サービスの回数制限に当たって届かない人が出る） */
async function sendMails(people: { id: string; email: string | null; name: string | null; notice: Notice }[]): Promise<{ sent: Set<string>; failed: Set<string> }> {
  const result = { sent: new Set<string>(), failed: new Set<string>() }
  const sender = mailSender()
  if (!sender) return result
  const baseUrl = siteBaseUrl()
  const receivers = people.flatMap(({ email, ...person }) => (email ? [{ ...person, email }] : []))
  for (let i = 0; i < receivers.length; i += BATCH_SIZE) {
    const batch = receivers.slice(i, i + BATCH_SIZE)
    try {
      const { error } = await sender.resend.batch.send(batch.map(({ email, name, notice }) => ({ from: sender.from, to: email, ...buildNoticeEmail(notice, name, baseUrl) })))
      if (error) throw new Error(error.message)
      batch.forEach(({ id }) => result.sent.add(id))
    } catch (err) {
      batch.forEach(({ id }) => result.failed.add(id))
      log.error('notice.send', err, { path: batch[0].notice.path, count: batch.length })
    }
  }
  return result
}
