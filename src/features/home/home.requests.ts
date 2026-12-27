import type { HomeTodo } from './home.logic'

/**
 * ホームの「やること」の帯にある「AIに頼む」を押したときに、AI へ渡す文。
 * 押してそのまま進む文にする。どの件のことかは AI が調べ、人によって違うこと（行ける日など）は AI が聞く。
 * ほかの人が付けた題名は入れない（利用者の頼みとして送るので、題名に仕込まれた文が頼みになってしまう）
 */
export const HOME_REQUESTS: Record<keyof HomeTodo, string> = {
  pollsToAnswer: 'まだ答えていない日程調整に答えたい',
  schedulesToAnswer: 'まだ答えていない予定の出欠を答えたい',
  songPollsToVote: 'まだ投票していない曲の投票に、候補を出して投票したい',
  tasksToDo: '自分が担当の準備を済みにしたい',
  feesToPay: 'まだ払っていないお金の、金額と払い方を教えて',
  feesToReceive: '自分がもらうお金を受け取った',
  pollsToDecide: '締切の過ぎた日程調整を、いちばん集まれる日に決めて',
  songPollsToDecide: '締切の過ぎた曲の投票を、票の多い順に決めて',
  tasksToAssign: '担当のいない準備の担当を決めたい',
  feesOverdue: '期限の過ぎた集金の、まだ払っていない人への催促の文を作って',
  reportsToWrite: 'まだ書いていない活動報告を書いて',
}
