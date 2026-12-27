// 全体のようす・メンバー・貼り付け用の文面などの道具。
import { ValidationError } from '@/lib/errors'
import { siteBaseUrl } from '@/lib/notifications'
import { isAdminRole, roleLabel } from '@/lib/roles'
import { listFeeSheets } from '@/features/fees/fees.service'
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
import { searchSongVideo } from '@/features/schedule/song-search.service'
import { listOpenTasks } from '@/features/schedule/tasks.service'
import type { OpenTask } from '@/features/schedule/tasks.types'
import { buildSongPollText, buildSongReminderText, notVoted } from '@/features/songs/songs.logic'
import { getSongPoll, listSongPolls } from '@/features/songs/songs.service'
import { describeFeeSheet } from './fee.tools'
import { describePoll } from './poll.tools'
import { dateLabel, describeSchedule, requiredKind } from './schedule.tools'
import { describeSongPoll, songPollPath } from './song.tools'
import { ID_SCHEMA, KIND_SCHEMA, changedRows, optionalText, readTool, requiredText, textList, type AssistantTool } from './tool'

export const generalTools: AssistantTool[] = [
  readTool({
    name: 'get_overview',
    description: '頼んだ人の「やること」（まだ答えていない出欠と日程調整、まだ入れていない曲の投票、払っていない集金、担当の準備と担当の決まっていない準備、決める時期の日程調整と曲の投票、まだ書いていない活動報告）と、次の予定をまとめて調べる。「何かやることある？」「今どうなってる？」のような頼みに使う。',
    properties: {},
    status: 'サイトを確認中',
    read: async ({ actor, now }) => {
      const isAdmin = isAdminRole(actor.role)
      const [schedules, polls, songPolls, fees, openTasks, drafts] = await Promise.all([listSchedules(actor), listPolls(actor), listSongPolls(actor), listFeeSheets(actor), listOpenTasks(actor), isAdmin ? listDrafts(actor) : Promise.resolve([])])
      const { todo, next } = buildHomeView(schedules, polls, { id: actor.id, isAdmin }, now, songPolls, fees, openTasks)
      const describeFees = (sheets: typeof fees) => sheets.map((sheet) => describeFeeSheet(sheet, actor.id, now))
      const describeTarget = ({ kind, id, title, date }: OpenTask['schedule']) => ({ kind, id, path: schedulePath(kind, id), schedule: title, date: dateLabel(date) })
      return {
        attendance_to_answer: todo.schedulesToAnswer.map((item) => describeSchedule(item, now)),
        polls_to_answer: todo.pollsToAnswer.map((poll) => describePoll(poll, now)),
        polls_to_decide: todo.pollsToDecide.map((poll) => describePoll(poll, now)),
        song_polls_to_vote: todo.songPollsToVote.map(describeSongPoll),
        song_polls_to_decide: todo.songPollsToDecide.map(describeSongPoll),
        fees_to_pay: describeFees(todo.feesToPay),
        fees_to_receive: describeFees(todo.feesToReceive),
        fees_overdue: describeFees(todo.feesOverdue),
        tasks_to_do: todo.tasksToDo.map(({ title, schedule }) => ({ task: title, ...describeTarget(schedule) })),
        tasks_without_assignee: todo.tasksToAssign.map(({ titles, schedule }) => ({ tasks: titles, ...describeTarget(schedule) })),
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
    status: 'メンバーを確認中',
    read: async () => {
      const members = await listMemberProfiles()
      return { total: members.length, members: members.map((m) => ({ name: displayName(m), role: roleLabel(m.role), instruments: m.instruments, path: `/users/${m.id}` })) }
    },
  }),
  readTool({
    name: 'get_share_text',
    description:
      '部のチャットなどに貼る案内の文面を作る。poll = 日程調整の回答のお願い、poll_reminder = まだ答えていない人への催促、schedule = 予定の案内、post = 活動報告の案内、song_poll = 曲の投票のお願い、song_poll_reminder = まだ投票していない人への催促。URL も入る。できた文面は、省略せずにそのまま利用者に見せる。',
    properties: { target: { type: 'string', enum: ['poll', 'poll_reminder', 'schedule', 'post', 'song_poll', 'song_poll_reminder'] }, id: ID_SCHEMA, kind: { ...KIND_SCHEMA, description: 'target が schedule のときだけ指定する。activity か event' } },
    required: ['target', 'id'],
    status: '文面を作成中',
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
      if (input.target === 'song_poll' || input.target === 'song_poll_reminder') {
        const songPoll = await getSongPoll(actor, id)
        if (songPoll.status !== 'open') return { text: null, note: '受付が終わっているので、お願いは要らない' }
        if (input.target === 'song_poll') return { text: buildSongPollText(songPoll, url(songPollPath(id))) }
        const waiting = notVoted(await listActiveMembers(), songPoll.candidates)
        return waiting.length === 0 ? { text: null, note: '全員が投票済みなので、催促は要らない' } : { text: buildSongReminderText(songPoll, waiting.map(displayName), url(songPollPath(id))) }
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
    description: '曲名から YouTube の動画を1つ探す。曲の候補やイベントの課題曲に、動画の URL を付けるときに使う。1人1日30回まで。',
    properties: { query: { type: 'string', description: '曲名とアーティスト名' } },
    required: ['query'],
    status: 'YouTube で動画を検索中',
    read: async ({ actor, now }, input) => {
      const found = await searchSongVideo(actor, input.query, now)
      if (!found) return { found: false }
      return found.isSearchUrl ? { found: false, note: '動画を1つに決められない。search_url は検索結果のページなので、曲の動画としては使わない', search_url: found.url } : { found: true, url: found.url }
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
    status: 'プロフィールの変更を準備中',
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
