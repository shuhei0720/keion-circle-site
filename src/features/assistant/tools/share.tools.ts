// 部のチャットなどに貼る文面を作る道具。文は、画面の「文面をコピー」と同じ関数で作る。
import { ForbiddenError, ValidationError } from '@/lib/errors'
import { siteBaseUrl } from '@/lib/notifications'
import { isAdminRole } from '@/lib/roles'
import { isPastDay } from '@/lib/wallclock'
import { buildFeeReminderText, feeTotals } from '@/features/fees/fees.logic'
import { getFeeSheet } from '@/features/fees/fees.service'
import { inviteText } from '@/features/members/members.logic'
import { listActiveMembers } from '@/features/members/members.service'
import { displayName } from '@/features/members/members.types'
import { buildPollCopyText, buildReminderText, partlyAnswered, unansweredMembers } from '@/features/polls/polls.logic'
import { getPoll } from '@/features/polls/polls.service'
import { buildPostCopyText } from '@/features/posts/posts.logic'
import { getPost } from '@/features/posts/posts.service'
import { buildAttendanceReminderText } from '@/features/schedule/notices.logic'
import { buildScheduleCopyText, schedulePath, unansweredAttendance } from '@/features/schedule/schedule.logic'
import { getSchedule } from '@/features/schedule/schedule.service'
import { buildSongPollText, buildSongReminderText, notVoted } from '@/features/songs/songs.logic'
import { getSongPoll } from '@/features/songs/songs.service'
import { feePath } from './fee.tools'
import { pollPath } from './poll.tools'
import { requiredKind } from './schedule.tools'
import { songPollPath } from './song.tools'
import { ID_SCHEMA, KIND_SCHEMA, readTool, requiredText, type AssistantTool, type ToolContext, type ToolInput } from './tool'

type ShareText = { text: string } | { text: null; note: string }

const siteUrl = (path: string) => `${siteBaseUrl()}${path}`
const noNeed = (note: string): ShareText => ({ text: null, note })

async function poll({ actor }: ToolContext, input: ToolInput): Promise<ShareText> {
  const found = await getPoll(actor, requiredText(input, 'id'))
  return found.status === 'open' ? { text: buildPollCopyText(found, siteUrl(pollPath(found.id))) } : noNeed('受付が終わっているので、お願いは要らない')
}

/** あとから足された候補だけ答えていない人も入れる（画面のボタンと同じ） */
async function pollReminder({ actor, now }: ToolContext, input: ToolInput): Promise<ShareText> {
  const found = await getPoll(actor, requiredText(input, 'id'))
  if (found.status !== 'open') return noNeed('受付が終わっているので、催促は要らない')
  const waiting = [...unansweredMembers(await listActiveMembers(), found.responses), ...partlyAnswered(found.options, found.responses, now).map((response) => response.user)]
  return waiting.length === 0 ? noNeed('全員が回答済みなので、催促は要らない') : { text: buildReminderText(found, waiting.map(displayName), siteUrl(pollPath(found.id))) }
}

async function schedule({ actor, now }: ToolContext, input: ToolInput): Promise<ShareText> {
  const found = await getSchedule(actor, requiredKind(input), requiredText(input, 'id'))
  if (found.date && isPastDay(found.date, now)) return noNeed('終わった予定なので、案内は要らない')
  return { text: buildScheduleCopyText(found, siteUrl(schedulePath(found.kind, found.id))) }
}

async function scheduleReminder({ actor, now }: ToolContext, input: ToolInput): Promise<ShareText> {
  const found = await getSchedule(actor, requiredKind(input), requiredText(input, 'id'))
  if (found.date && isPastDay(found.date, now)) return noNeed('終わった予定なので、催促は要らない')
  const waiting = unansweredAttendance(await listActiveMembers(), found.attendees)
  return waiting.length === 0 ? noNeed('全員が回答済みなので、催促は要らない') : { text: buildAttendanceReminderText(found, waiting.map(displayName), siteUrl(schedulePath(found.kind, found.id))) }
}

async function post({ actor }: ToolContext, input: ToolInput): Promise<ShareText> {
  const found = await getPost(actor, requiredText(input, 'id'))
  if (found.status === 'draft') throw new ValidationError('下書きの活動報告は、公開するまでほかの人には見えません')
  return { text: buildPostCopyText(found, siteUrl(`/posts/${found.id}`)) }
}

async function songPoll({ actor }: ToolContext, input: ToolInput): Promise<ShareText> {
  const found = await getSongPoll(actor, requiredText(input, 'id'))
  return found.status === 'open' ? { text: buildSongPollText(found, siteUrl(songPollPath(found.id))) } : noNeed('受付が終わっているので、お願いは要らない')
}

async function songPollReminder({ actor }: ToolContext, input: ToolInput): Promise<ShareText> {
  const found = await getSongPoll(actor, requiredText(input, 'id'))
  if (found.status !== 'open') return noNeed('受付が終わっているので、催促は要らない')
  if (found.candidates.length === 0) return noNeed('候補がまだ無いので、催促はできない。候補を出してもらうなら song_poll を使う')
  const waiting = notVoted(await listActiveMembers(), found.candidates)
  return waiting.length === 0 ? noNeed('全員が投票済みなので、催促は要らない') : { text: buildSongReminderText(found, waiting.map(displayName), siteUrl(songPollPath(found.id))) }
}

async function feeReminder({ actor }: ToolContext, input: ToolInput): Promise<ShareText> {
  if (!isAdminRole(actor.role)) throw new ForbiddenError('集金の催促の文面を作れるのは管理者だけです')
  const found = await getFeeSheet(actor, requiredText(input, 'id'))
  return feeTotals(found.entries).restCount === 0 ? noNeed('全員が済んでいるので、催促は要らない') : { text: buildFeeReminderText(found, siteUrl(feePath(found.id))) }
}

/** 文面の種類と、AI に渡す説明 */
const TARGETS: Record<string, { about: string; build: (ctx: ToolContext, input: ToolInput) => Promise<ShareText> }> = {
  poll: { about: '日程調整の回答のお願い', build: poll },
  poll_reminder: { about: '日程調整にまだ答えていない人への催促', build: pollReminder },
  schedule: { about: '予定の案内', build: schedule },
  schedule_reminder: { about: '予定の出欠をまだ答えていない人への催促', build: scheduleReminder },
  post: { about: '活動報告の案内', build: post },
  song_poll: { about: '曲の投票のお願い', build: songPoll },
  song_poll_reminder: { about: '曲の投票にまだ投票していない人への催促', build: songPollReminder },
  fee_reminder: { about: '集金の表で、まだ済んでいない人への催促（管理者だけ）', build: feeReminder },
  invite: { about: '新しいメンバーを招待する文。登録の画面の URL が入る', build: async () => ({ text: inviteText(siteBaseUrl()) }) },
}

export const shareTools: AssistantTool[] = [
  readTool({
    name: 'get_share_text',
    description: `部のチャットなどに貼る文面を作る。${Object.entries(TARGETS).map(([target, { about }]) => `${target} = ${about}`).join('、')}。URL と、催促する相手の名前も入る。できた文面は、省略せずにそのまま利用者に見せる。`,
    properties: {
      target: { type: 'string', enum: Object.keys(TARGETS) },
      id: { ...ID_SCHEMA, description: `${ID_SCHEMA.description}。invite では要らない` },
      kind: { ...KIND_SCHEMA, description: 'target が schedule か schedule_reminder のときだけ指定する。activity か event' },
    },
    required: ['target'],
    status: '文面を作成中',
    read: async (ctx, input) => {
      const target = typeof input.target === 'string' && Object.hasOwn(TARGETS, input.target) ? TARGETS[input.target] : null
      if (!target) throw new ValidationError('target が正しくありません')
      return target.build(ctx, input)
    },
  }),
]
