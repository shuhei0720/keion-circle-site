// AI アシスタントの型。画面とサーバーの両方で使う（サーバー専用の部品を import しない）。
import type { BetaMessageParam } from '@anthropic-ai/sdk/resources/beta/messages/messages'
import type { Answers, Question } from './questions.logic'

/** AI とのやり取り1つぶん。画面はこれをそのまま預かり、次に頼むときに送り返す（書き換えると API に断られる） */
export type HistoryMessage = BetaMessageParam

/** 実行する前に、利用者に見せて確かめる内容。AI の文章ではなく、サーバーが実際の操作から作る */
export type Confirmation = {
  /** 何をするか（例:「日程調整を作る」） */
  title: string
  /** names は、名前の並ぶ行。名前の途中で折り返さない */
  rows: { label: string; value: string; names?: true }[]
  /** 小さく並べて見せる写真 */
  photos?: string[]
  /** 気をつけてほしいこと（全員にメールが届く、元に戻せない、など） */
  warnings: string[]
}

/** 会話の中で選び、保存先へ送り終えた写真・動画 */
export type ChatFile = { kind: 'photo' | 'video'; url: string }

export type AssistantRequest =
  /** 新しい頼みごと。added は、一緒に選んだ写真・動画の数（要求に付ける一覧の、末尾の分） */
  | { type: 'message'; text: string; added?: number }
  /** AI の質問への答え。text は、質問の下の入力欄に書いたこと */
  | ({ type: 'answer'; text: string; added?: number } & Answers)
  /** 確認の枠への返事。digest は、枠に出ていた内容を表す値 */
  | { type: 'decision'; approved: boolean; digest: string }
  /** 途中で止まったところから続ける */
  | { type: 'continue' }

/** percent は0〜100。resets は、0に戻る時刻（at はミリ秒、label は画面に出す文字。まだ使っていなければ null） */
export type UsageBar = { label: string; percent: number; resets: { at: number; label: string } | null }
/** AI の使用量。at は数えた時刻（ミリ秒） */
export type Usage = { at: number; bars: UsageBar[] }

/** サーバーから画面へ、1行に1つずつ届く */
export type AssistantEvent =
  /** いましていること（「予定を調べています」など） */
  | { type: 'status'; text: string }
  /** 返事の文章の続き */
  | { type: 'text'; text: string }
  /** 実行した操作 */
  | { type: 'done'; label: string; href: string | null }
  /** やり取りに加える1つぶん */
  | { type: 'history'; message: HistoryMessage }
  /** 確認を求めて止まった。changed は、「実行する」が押されるまでの間に内容が変わったので、もう一度見てほしいとき */
  | { type: 'confirm'; items: Confirmation[]; also: string[]; digest: string; changed: boolean }
  /** 質問をして止まった */
  | { type: 'question'; questions: Question[] }
  /** 時間がかかっているので、いったん区切った。画面は続けて `continue` を送る */
  | { type: 'paused' }
  /** 数え直した使用量 */
  | { type: 'usage'; usage: Usage }
  | { type: 'error'; message: string }
  | { type: 'end' }
