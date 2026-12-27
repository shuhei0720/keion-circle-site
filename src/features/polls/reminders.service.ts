// 日程調整が未回答の人への、締切前の自動の催促メール。毎日の定時実行（/api/cron/reminders）から呼ばれる。
import { DEADLINE_REMINDER, isReminderDay } from '@/lib/reminder-time'
import { reminderRange, sendDailyReminders } from '@/lib/reminders'
import { dayKey, formatWallClock, isPastDay } from '@/lib/wallclock'
import { listActiveMembers, listNotificationRecipients } from '@/features/members/members.service'
import { guestsAsMembers } from './guests.logic'
import { partlyAnswered, unansweredMembers } from './polls.logic'
import { findOpenPollAnswers } from './polls.repository'

/** 締切が近い日程調整の催促を送る。あとから候補が足されて、答えていない候補が残っている人にも送る */
export function sendPollReminders(now: Date): Promise<void> {
  return sendDailyReminders('poll-reminder', now, async () => {
    const polls = await findOpenPollAnswers(reminderRange(DEADLINE_REMINDER, now))
    const targets = polls.filter((poll) => isReminderDay({ date: poll.deadline, createdAt: poll.createdAt }, DEADLINE_REMINDER, now) && poll.options.some((option) => !isPastDay(option.startsAt, now)))
    if (targets.length === 0) return []
    // 同じ名前の人がいるかは、お知らせを止めている人も入れて確かめる
    const [members, everyone] = await Promise.all([listNotificationRecipients(), listActiveMembers()])
    return targets.map((poll) => {
      const answered = [...poll.responses, ...guestsAsMembers(everyone, poll).map(({ member, guest }) => ({ user: member, answers: guest.answers }))]
      const partly = partlyAnswered(poll.options, answered, now).map((response) => response.user.id)
      const waiting = new Set([...unansweredMembers(everyone, poll).map((member) => member.id), ...partly])
      const deadline = formatWallClock(poll.deadline, 'shortDate')
      return {
        mark: `${poll.id}:${dayKey(poll.deadline)}`,
        recipients: members.filter((member) => waiting.has(member.id)),
        notice: {
          subject: `【BOLD軽音】日程調整の締切は${deadline}です「${poll.title}」`,
          lines: ['未回答の候補があります。', `${poll.title}\n締切: ${deadline}`],
          linkLabel: '日程調整に回答する',
          path: `/polls/${poll.id}`,
        },
      }
    })
  })
}
