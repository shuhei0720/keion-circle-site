// 全体のようす・メンバー・動画探し・自分のプロフィールの道具。
import { ValidationError } from '@/lib/errors'
import { instrumentMark } from '@/lib/instruments'
import { isAdminRole, roleLabel } from '@/lib/roles'
import { listFeeSheets } from '@/features/fees/fees.service'
import { buildHomeView } from '@/features/home/home.logic'
import { getOwnProfile, listMemberProfiles } from '@/features/members/members.service'
import { saveOwnProfile } from '@/features/members/profile.service'
import { OWN_INSTRUMENTS_MAX, OWN_INSTRUMENT_MAX, parseProfileInput } from '@/features/members/members.logic'
import { INSTRUMENT_CHOICES, OTHER_CHOICE, displayName } from '@/features/members/members.types'
import { listPolls } from '@/features/polls/polls.service'
import { listDrafts } from '@/features/posts/posts.service'
import { schedulePath } from '@/features/schedule/schedule.logic'
import { listSchedules } from '@/features/schedule/schedule.service'
import { searchSongVideos } from '@/features/schedule/song-search.service'
import { listOpenTasks } from '@/features/schedule/tasks.service'
import type { ScheduleSummary } from '@/features/schedule/schedule.types'
import type { OpenTask } from '@/features/schedule/tasks.types'
import { listSongPolls } from '@/features/songs/songs.service'
import { describeFeeSheet } from './fee.tools'
import { describePoll } from './poll.tools'
import { draftSchedule, nextSchedules, withoutDraft } from './schedule-result.logic'
import { dateLabel, describeSchedule } from './schedule.tools'
import { describeSongPoll } from './song.tools'
import { changedRows, listRow, optionalText, readTool, textList, type AssistantTool } from './tool'

export const generalTools: AssistantTool[] = [
  readTool({
    name: 'get_overview',
    description:
      '頼んだ人の「やること」（まだ答えていない出欠と日程調整、まだ入れていない曲の投票、払っていない集金、担当の準備、決める時期の日程調整）と、近い予定をまとめて調べる。fees_to_pay は頼んだ人がこれから払うお金、fees_to_receive は頼んだ人がまだ受け取っていない補助など。next_schedules は、出欠を答えたかに関わらず、まだ始まっていない近い3件（きょう、もう始まった予定と、きのう始まってまだ終わっていない予定があれば、その前に入り、progress が付く）。頼んだ人が管理者のときだけ、song_polls_to_decide（決める時期の曲の投票）、fees_overdue（期限を過ぎてもほかの人が払っていない集金）、tasks_without_assignee（担当の決まっていない準備）、reports_to_write（始まった時刻を過ぎたのに、活動報告も下書きもまだ無い予定。新しい順で、きょう始まった予定も入る。60日より前の予定は入らない）、report_drafts（活動報告の下書き。新しく保存した順。schedule は、もとの予定。予定から書きはじめた下書きでないときと、もとの予定が削除されているときは null。古い予定は、title と date が付かない）も返る。メンバーには、この5つは項目ごと返らないので、「無い」とは答えない。メンバーが担当の決まっていない準備を知りたいときは、get_schedule の tasks（assignee が「未定」で、done が false のもの）を予定ごとに調べる。「何かやることある？」「今どうなってる？」のような頼みに使う。',
    properties: {},
    status: 'サイトを確認中',
    read: async ({ actor, now }) => {
      const isAdmin = isAdminRole(actor.role)
      const [schedules, polls, songPolls, fees, openTasks, drafts] = await Promise.all([listSchedules(actor), listPolls(actor), listSongPolls(actor), listFeeSheets(actor), listOpenTasks(actor), isAdmin ? listDrafts(actor) : Promise.resolve([])])
      // ホームは、答えたばかりの予定を同じ場所に残す（myAnsweredAt）。AI には、まだ答えていないものだけを渡す
      const { todo } = buildHomeView(schedules.map((item) => ({ ...item, myAnsweredAt: null })), polls, { id: actor.id, isAdmin }, now, songPolls, fees, openTasks)
      const describe = (item: ScheduleSummary) => describeSchedule(item, now, isAdmin)
      const describeFees = (sheets: typeof fees) => sheets.map((sheet) => describeFeeSheet(sheet, actor.id, now))
      const describeTarget = ({ kind, id, title, date }: OpenTask['schedule']) => ({ kind, id, path: schedulePath(kind, id), schedule: title, date: dateLabel({ date }) })
      return {
        // 必ず3件ほどで終わる一覧を先に置く（結果が長くて、うしろが切れたときに、近い予定が消えないように）
        next_schedules: nextSchedules(schedules, now).map(describe),
        attendance_to_answer: todo.schedulesToAnswer.map(describe),
        polls_to_answer: todo.pollsToAnswer.map((poll) => describePoll(poll, now)),
        polls_to_decide: todo.pollsToDecide.map((poll) => describePoll(poll, now)),
        song_polls_to_vote: todo.songPollsToVote.map(describeSongPoll),
        fees_to_pay: describeFees(todo.feesToPay),
        fees_to_receive: describeFees(todo.feesToReceive),
        tasks_to_do: todo.tasksToDo.map(({ title, schedule }) => ({ task: title, ...describeTarget(schedule) })),
        // 管理者だけの「やること」。メンバーには、空の一覧ではなく、項目ごと返さない（AI に「無い」と答えさせない）
        ...(isAdmin
          ? {
              song_polls_to_decide: todo.songPollsToDecide.map(describeSongPoll),
              fees_overdue: describeFees(todo.feesOverdue),
              tasks_without_assignee: todo.tasksToAssign.map(({ titles, schedule }) => ({ tasks: titles, ...describeTarget(schedule) })),
              reports_to_write: withoutDraft(todo.reportsToWrite).map(describe),
              report_drafts: drafts.map((post) => ({ id: post.id, title: post.title, edit_path: `/posts/${post.id}/edit`, schedule: draftSchedule(post.source, schedules, dateLabel) })),
            }
          : {}),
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
      return { total: members.length, members: members.map((m) => ({ name: displayName(m), role: roleLabel(m.role), instruments: m.instruments.map(instrumentMark), path: `/users/${m.id}` })) }
    },
  }),
  readTool({
    // 自己紹介は、要るときだけ AI の提供元へ送る。名前を調べる名簿には付けない
    name: 'get_my_profile',
    description: '頼んだ人自身のプロフィール（名前・自己紹介・楽器・お知らせメールの設定）を調べる。プロフィールを聞かれたときと、変える前だけ使う。',
    properties: {},
    status: 'プロフィールを確認中',
    read: async ({ actor }) => {
      const { name, bio, instruments, emailNotifications } = await getOwnProfile(actor)
      return { name, bio, instruments, email_notifications: emailNotifications, path: '/profile' }
    },
  }),
  readTool({
    name: 'find_youtube_video',
    description: '曲名から YouTube の動画を1つ探す。曲の候補やライブの課題曲に、動画の URL を付けるときに使う。1人1日50回まで。',
    properties: { query: { type: 'string', description: '曲名とアーティスト名' } },
    required: ['query'],
    status: 'YouTube で動画を検索中',
    read: async ({ actor, now }, input) => {
      const found = await searchSongVideos(actor, input.query, now)
      if ('searchPage' in found) return { found: false, note: 'いまは動画を探せない（探す設定が無いか、YouTube の不調）。ほかの曲でも探さず、動画なしで進める。動画は、あとから曲の投票の画面か、ライブの編集の画面で付けられる' }
      const [first] = found.videos
      return first ? { found: true, url: first.url } : { found: false }
    },
  }),
  {
    name: 'update_my_profile',
    description: '頼んだ人自身のプロフィール（名前・自己紹介・楽器・お知らせメールを受け取るか）を変える。変える項目だけを指定する。実行の前に、画面で利用者の確認が入る。',
    properties: {
      name: { type: 'string', description: '40文字まで' },
      bio: { type: 'string', description: '自己紹介の全体。1000文字まで。書き足すときは、get_my_profile で今の文を調べて、その文も含めて渡す' },
      instruments: {
        type: 'array',
        items: { type: 'string' },
        description: `残す楽器も含めてすべて並べる。次の名前で書く: ${INSTRUMENT_CHOICES.filter((choice) => choice !== OTHER_CHOICE).join('、')}。この中に無い楽器は、楽器の名前をそのまま書く（${OWN_INSTRUMENT_MAX}文字まで・${OWN_INSTRUMENTS_MAX}つまで）。何の楽器か分からないときだけ「${OTHER_CHOICE}」`,
      },
      email_notifications: { type: 'boolean', description: 'お知らせメールを受け取るか' },
    },
    status: 'プロフィールの変更を準備中',
    writes: true,
    prepare: async (ctx, input) => {
      const { actor } = ctx
      const current = await getOwnProfile(actor)
      const next = parseProfileInput({
        name: optionalText(input, 'name') ?? current.name ?? '',
        bio: optionalText(input, 'bio') ?? current.bio ?? '',
        instruments: textList(input, 'instruments') ?? current.instruments,
        emailNotifications: typeof input.email_notifications === 'boolean' ? input.email_notifications : current.emailNotifications,
      })
      const mail = (on: boolean) => (on ? '受け取る' : '受け取らない')
      const items = (instruments: string[]) => instruments.map((name) => ({ text: instrumentMark(name) }))
      const rows = [
        ...changedRows([
          { label: '名前', before: current.name ?? '', after: next.name },
          { label: '自己紹介', before: current.bio ?? '', after: next.bio ?? '' },
          { label: 'お知らせメール', before: mail(current.emailNotifications), after: mail(next.emailNotifications) },
        ]),
        ...listRow('楽器', items(current.instruments), items(next.instruments)),
      ]
      if (rows.length === 0) throw new ValidationError('変わるところがありません')
      return {
        confirm: { title: '自分のプロフィールを変更する', rows, warnings: [] },
        run: async () => {
          await saveOwnProfile(actor, next, ctx.now)
          // 同じ頼みの中で、このあと担当に入るときは、新しい名前で入る
          ctx.actor = { ...actor, name: next.name }
          return { result: { ok: true }, done: { label: 'プロフィールを変更しました', href: '/profile' } }
        },
      }
    },
  },
]
