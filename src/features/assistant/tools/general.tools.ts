// 全体のようす・メンバー・貼り付け用の文面などの道具。
import { ValidationError } from '@/lib/errors'
import { siteBaseUrl } from '@/lib/notifications'
import { isAdminRole, roleLabel } from '@/lib/roles'
import { buildHomeView } from '@/features/home/home.logic'
import { getOwnProfile, listActiveMembers, listMemberProfiles, saveOwnProfile } from '@/features/members/members.service'
import { parseProfileInput } from '@/features/members/members.logic'
import { INSTRUMENT_CHOICES, displayName } from '@/features/members/members.types'
import { buildPollCopyText, buildReminderText, unansweredMembers } from '@/features/polls/polls.logic'
import { getPoll, listPolls } from '@/features/polls/polls.service'
import { buildPostCopyText } from '@/features/posts/posts.logic'
import { getPost, listDrafts } from '@/features/posts/posts.service'
import { buildScheduleCopyText, schedulePath } from '@/features/schedule/schedule.logic'
import { getSchedule, listSchedules } from '@/features/schedule/schedule.service'
import { searchYouTube } from '@/features/schedule/youtube.service'
import { describePoll } from './poll.tools'
import { describeSchedule, requiredKind } from './schedule.tools'
import { ID_SCHEMA, KIND_SCHEMA, changedRows, optionalText, readTool, requiredText, textList, type AssistantTool } from './tool'

export const generalTools: AssistantTool[] = [
  readTool({
    name: 'get_overview',
    description: '頼んだ人の「やること」（まだ答えていない出欠と日程調整、決める時期の日程調整、まだ書いていない活動報告）と、次の予定をまとめて調べる。「何かやることある？」「今どうなってる？」のような頼みに使う。',
    properties: {},
    status: 'サイト全体のようすを調べています',
    read: async ({ actor, now }) => {
      const isAdmin = isAdminRole(actor.role)
      const [schedules, polls, drafts] = await Promise.all([listSchedules(actor), listPolls(actor), isAdmin ? listDrafts(actor) : Promise.resolve([])])
      const { todo, next } = buildHomeView(schedules, polls, { id: actor.id, isAdmin }, now)
      return {
        attendance_to_answer: todo.schedulesToAnswer.map((item) => describeSchedule(item, now)),
        polls_to_answer: todo.pollsToAnswer.map((poll) => describePoll(poll, now)),
        polls_to_decide: todo.pollsToDecide.map((poll) => describePoll(poll, now)),
        reports_to_write: todo.reportsToWrite.map((item) => describeSchedule(item, now)),
        report_drafts: drafts.map((post) => ({ id: post.id, title: post.title, edit_path: `/posts/${post.id}/edit` })),
        next_schedules: next.map((item) => describeSchedule(item, now)),
      }
    },
  }),
  readTool({
    name: 'list_members',
    description: 'メンバーの名簿（名前・役割・楽器）を調べる。',
    properties: {},
    status: 'メンバーを調べています',
    read: async () => {
      const members = await listMemberProfiles()
      return { total: members.length, members: members.map((m) => ({ name: displayName(m), role: roleLabel(m.role), instruments: m.instruments, path: `/users/${m.id}` })) }
    },
  }),
  readTool({
    name: 'get_share_text',
    description:
      'LINE などに貼る案内の文面を作る。poll = 日程調整の回答のお願い、poll_reminder = まだ答えていない人への催促、schedule = 予定の案内、post = 活動報告の案内。URL も入る。できた文面は、省略せずにそのまま利用者に見せる。',
    properties: { target: { type: 'string', enum: ['poll', 'poll_reminder', 'schedule', 'post'] }, id: ID_SCHEMA, kind: { ...KIND_SCHEMA, description: 'target が schedule のときだけ指定する。activity か event' } },
    required: ['target', 'id'],
    status: '貼り付け用の文面を作っています',
    read: async ({ actor }, input) => {
      const id = requiredText(input, 'id')
      const url = (path: string) => `${siteBaseUrl()}${path}`
      if (input.target === 'schedule') {
        const kind = requiredKind(input)
        return { text: buildScheduleCopyText(await getSchedule(actor, kind, id), url(schedulePath(kind, id))) }
      }
      if (input.target === 'post') {
        const post = await getPost(actor, id)
        if (post.status === 'draft') throw new ValidationError('下書きの活動報告は、公開するまでほかの人には見えません')
        return { text: buildPostCopyText(post, url(`/posts/${id}`)) }
      }
      const poll = await getPoll(actor, id)
      if (input.target === 'poll') return { text: buildPollCopyText(poll, url(`/polls/${id}`)) }
      if (input.target === 'poll_reminder') {
        const waiting = unansweredMembers(await listActiveMembers(), poll.responses)
        if (poll.status !== 'open' || waiting.length === 0) return { text: null, note: poll.status !== 'open' ? '受付が終わっているので、催促は要らない' : '全員が回答済みなので、催促は要らない' }
        return { text: buildReminderText(poll, waiting.map(displayName), url(`/polls/${id}`)) }
      }
      throw new ValidationError('target が正しくありません')
    },
  }),
  readTool({
    name: 'find_youtube_video',
    description: '曲名から YouTube の動画を1つ探す。イベントの課題曲に動画の URL を付けるときに使う。',
    properties: { query: { type: 'string', description: '曲名とアーティスト名' } },
    required: ['query'],
    adminOnly: true,
    status: 'YouTube で動画を探しています',
    read: async ({ actor }, input) => {
      const found = await searchYouTube(actor, input.query)
      if (!found) return { found: false }
      return found.isSearchUrl ? { found: false, note: '動画を1つに決められない。search_url は検索結果のページなので、課題曲の動画としては使わない', search_url: found.url } : { found: true, url: found.url }
    },
  }),
  {
    name: 'update_my_profile',
    description: '頼んだ人自身のプロフィール（名前・自己紹介・楽器・お知らせメールを受け取るか）を変える。変える項目だけを指定する。実行の前に、画面で利用者の確認が入る。',
    properties: {
      name: { type: 'string', description: '40文字まで' },
      bio: { type: 'string', description: '自己紹介。1000文字まで' },
      instruments: { type: 'array', items: { type: 'string', enum: [...INSTRUMENT_CHOICES] }, description: '残す楽器も含めてすべて並べる' },
      email_notifications: { type: 'boolean', description: 'お知らせメールを受け取るか' },
    },
    status: 'プロフィールの変更を準備しています',
    writes: true,
    prepare: async ({ actor }, input) => {
      const current = await getOwnProfile(actor)
      const unknown = textList(input, 'instruments')?.find((name) => !(INSTRUMENT_CHOICES as readonly string[]).includes(name))
      if (unknown) throw new ValidationError(`「${unknown}」は選べません。選べる楽器: ${INSTRUMENT_CHOICES.join('、')}`)
      const next = parseProfileInput({
        name: optionalText(input, 'name') ?? current.name ?? '',
        bio: optionalText(input, 'bio') ?? current.bio ?? '',
        instruments: textList(input, 'instruments') ?? current.instruments,
        emailNotifications: typeof input.email_notifications === 'boolean' ? input.email_notifications : current.emailNotifications,
      })
      const mail = (on: boolean) => (on ? '受け取る' : '受け取らない')
      const rows = changedRows([
        { label: '名前', before: current.name ?? '', after: next.name },
        { label: '自己紹介', before: current.bio ?? '', after: next.bio ?? '' },
        { label: '楽器', before: current.instruments.join('、'), after: next.instruments.join('、') },
        { label: 'お知らせメール', before: mail(current.emailNotifications), after: mail(next.emailNotifications) },
      ])
      if (rows.length === 0) throw new ValidationError('変わるところがありません')
      return {
        confirm: { title: '自分のプロフィールを変更する', rows, warnings: [] },
        run: async () => {
          await saveOwnProfile(actor, next)
          return { result: { ok: true }, done: { label: 'プロフィールを変更しました', href: '/profile' } }
        },
      }
    },
  },
]
