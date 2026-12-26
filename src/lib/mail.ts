// メールの送信（Resend）の入り口。
import { Resend } from 'resend'

/** 送信元。このドメインは Resend に登録してある（登録していない送信元からは、契約者本人にしか届かない） */
const DEFAULT_SENDER = 'noreply@bold-osaka-keion.fyi'

/** 送信に使うもの一式。送信用の鍵が無い環境（ローカル開発・CI）では null（メールを送らない） */
export function mailSender(): { resend: Resend; from: string } | null {
  const apiKey = process.env.RESEND_API_KEY?.trim()
  if (!apiKey || apiKey.startsWith('re_dev_') || apiKey.startsWith('re_test_')) return null
  return { resend: new Resend(apiKey), from: process.env.RESEND_FROM_EMAIL?.trim() || DEFAULT_SENDER }
}
