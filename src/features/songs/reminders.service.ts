// 曲の投票が未投票の人への、締切前の自動の催促メール。毎日の定時実行（/api/cron/reminders）から呼ばれる。
import { DEADLINE_REMINDER, isReminderDay } from '@/lib/reminder-time'
import { reminderRange, sendDailyReminders } from '@/lib/reminders'
import { dayKey, formatWallClock, isPastDay } from '@/lib/wallclock'
import { listNotificationRecipients } from '@/features/members/members.service'
import { findOpenSongPollVoters } from './songs.repository'

/** 締切が近い曲の投票の催促を送る。候補がまだ無い投票と、演奏するイベントが終わった投票では送らない */
export function sendSongPollReminders(now: Date): Promise<void> {
  return sendDailyReminders('song-poll-reminder', now, async () => {
    const polls = await findOpenSongPollVoters(reminderRange(DEADLINE_REMINDER, now))
    const targets = polls.filter(
      (poll) => isReminderDay({ date: poll.deadline, createdAt: poll.createdAt }, DEADLINE_REMINDER, now) && poll.candidateCount > 0 && !(poll.eventDate && isPastDay(poll.eventDate, now))
    )
    if (targets.length === 0) return []
    const members = await listNotificationRecipients()
    return targets.map((poll) => {
      const deadline = formatWallClock(poll.deadline, 'shortDate')
      return {
        mark: `${poll.id}:${dayKey(poll.deadline)}`,
        recipients: members.filter((member) => !poll.voterIds.has(member.id)),
        notice: {
          subject: `【BOLD軽音】曲の投票の締切は${deadline}です「${poll.title}」`,
          lines: ['未投票です。', `${poll.title}\n締切: ${deadline}`],
          linkLabel: '投票する',
          path: `/songs/${poll.id}`,
        },
      }
    })
  })
}
