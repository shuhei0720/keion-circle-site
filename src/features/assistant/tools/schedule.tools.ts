// 予定（練習・ライブ）を調べる・出欠を答える道具。
import { ValidationError } from '@/lib/errors'
import { isAdminRole } from '@/lib/roles'
import { addDays, formatPeriod, formatWallClock, instantToWallClock, isPastDay, parseWallClock, startOfDay } from '@/lib/wallclock'
import { listActiveMembers } from '@/features/members/members.service'
import { displayName } from '@/features/members/members.types'
import { guestsStillUnregistered } from '@/features/polls/guests.logic'
import { listScheduleGuests } from '@/features/polls/guests.service'
import { afterPartyState } from '@/features/schedule/after-party.logic'
import { STATUS_LABEL, attendanceLabel, isAttendanceStatus, isScheduleKind, schedulePath, splitUpcomingPast, unansweredAttendance } from '@/features/schedule/schedule.logic'
import { answerAttendance, answerAttendanceFor, getSchedule, listSchedules } from '@/features/schedule/schedule.service'
import { listScheduleTasks } from '@/features/schedule/tasks.service'
import { ATTENDANCE_STATUSES, type ScheduleKind, type ScheduleSummary, type Song } from '@/features/schedule/schedule.types'
import { findMembersByName } from './member-names'
import { describePart, reportState, todayProgress } from './schedule-result.logic'
import { ID_SCHEMA, KIND_SCHEMA, optionalText, readTool, requiredText, type AssistantTool, type ToolInput } from './tool'

const LIST_LIMIT = 30

export function requiredKind(input: ToolInput): ScheduleKind {
  if (!isScheduleKind(input.kind)) throw new ValidationError('kind は activity か event で指定してください')
  return input.kind
}

export const dateLabel = ({ date, endsAt = null }: { date: Date | null; endsAt?: Date | null }) => (date ? formatPeriod(date, endsAt) : '未定')

/** @param isAdmin 頼んだ人が管理者か。活動報告の下書きは、管理者にだけ知らせる */
export function describeSchedule(item: ScheduleSummary, now: Date, isAdmin: boolean) {
  const progress = todayProgress(item, now)
  return {
    kind: item.kind,
    id: item.id,
    path: schedulePath(item.kind, item.id),
    title: item.title,
    date: dateLabel(item),
    ...(progress ? { progress } : {}),
    location: item.location,
    my_attendance: item.myStatus ? STATUS_LABEL[item.myStatus] : '未回答',
    attendance: { 参加: item.counts.yes, 未定: item.counts.maybe, 不参加: item.counts.no },
    ...reportState(item, now, isAdmin),
  }
}

const describeSongs = (songs: Song[]) =>
  songs.map((song) => ({
    title: song.title,
    sheet_url: song.sheetUrl,
    youtube_url: song.youtubeUrl,
    parts: song.parts.map(describePart),
  }))

export const scheduleTools: AssistantTool[] = [
  readTool({
    name: 'list_schedules',
    description:
      '予定（練習・ライブ）の一覧を調べる。期間を指定しなければ、これからの予定を近い順に返す。過去の予定は period に past を指定すると新しい順に返る。from か to を指定して period を省略すると、終わった予定も、日付の順に入る。きょうの予定は、始まったあとも、その日のうちは upcoming に入り、past に入るのは次の日から。きょう、もう始まった予定には progress が付く（始まった予定は、その日のうちから活動報告を書ける）。きのう始まって、まだ終わっていない予定（日をまたぐ予定）は、past に入り、progress が「日をまたいで、開催中」になる。past を調べたときは、きょう、もう始まった予定を started_today に別に返す。report は、公開した活動報告の path。「下書きがある」のときは、report_draft がその下書き（管理者にだけ返る）。',
    properties: {
      period: { type: 'string', enum: ['upcoming', 'past'], description: '省略すると upcoming（from か to を指定したときは両方）' },
      from: { type: 'string', description: 'この日以降（例: 2027-01-01）' },
      to: { type: 'string', description: 'この日まで（その日を含む）' },
    },
    status: '予定を確認中',
    read: async ({ actor, now }, input) => {
      const from = parseWallClock(optionalText(input, 'from'))
      const to = parseWallClock(optionalText(input, 'to'))
      if ((input.from && !from) || (input.to && !to)) throw new ValidationError('from と to は、実在する日付を 2027-01-01 の形で指定してください')
      const items = await listSchedules(actor, { ...(from ? { from: startOfDay(from) } : {}), ...(to ? { before: addDays(startOfDay(to), 1) } : {}) })
      const { upcoming, past } = splitUpcomingPast(items, now)
      const chosen = input.period === 'past' ? past : input.period === 'upcoming' || (!from && !to) ? upcoming : [...past].reverse().concat(upcoming)
      const describe = (item: ScheduleSummary) => describeSchedule(item, now, isAdminRole(actor.role))
      // past だけを見て「いちばん新しい終わった予定」を決めると、きょう始まった予定をとばしてしまう
      const startedToday = input.period === 'past' ? upcoming.filter((item) => todayProgress(item, now) !== null) : []
      return { today: formatWallClock(instantToWallClock(now), 'date'), total: chosen.length, schedules: chosen.slice(0, LIST_LIMIT).map(describe), ...(startedToday.length > 0 ? { started_today: startedToday.map(describe) } : {}) }
    },
  }),
  readTool({
    name: 'get_schedule',
    description:
      '予定1件の詳しい内容（説明・課題曲・だれが参加するか・まだ答えていない人・準備と担当・コメント）を調べる。課題曲の担当（parts）は、instrument が楽器の名前、mark が返事に書く印。印は、担当に入る道具の楽器の一覧と同じ。一覧に無い楽器の印は「🎵タンバリン」のように 🎵 と名前で、「🎸ギター」は、ギターの種類を分けていなかった以前の担当。',
    properties: { kind: KIND_SCHEMA, id: ID_SCHEMA },
    required: ['kind', 'id'],
    status: '予定の内容を確認中',
    read: async ({ actor, now }, input) => {
      const item = await getSchedule(actor, requiredKind(input), requiredText(input, 'id'))
      const [tasks, members, guests] = await Promise.all([listScheduleTasks(actor, item), listActiveMembers(), listScheduleGuests(item)])
      return {
        ...describeSchedule(item, now, isAdminRole(actor.role)),
        location_url: item.locationUrl,
        after_party: afterPartyState(item.afterParty),
        content: item.content,
        songs: describeSongs(item.songs),
        attendees: item.attendees.map((a) => ({ name: displayName(a.user), status: STATUS_LABEL[a.status] })),
        // 日程調整に、サイトへ登録せずに答えていた人。出欠はサイトで変えられないので、答えたときのまま
        without_login: guestsStillUnregistered(guests, members, item.attendees).map((guest) => ({ name: guest.name, status: STATUS_LABEL[guest.status] })),
        // 終わった予定では出さない。いまの名簿と比べるので、あとから入った人まで未回答になる
        not_answered: item.date && isPastDay(item.date, now) ? null : unansweredAttendance(members, item.attendees).map(displayName),
        tasks: tasks.map((task) => ({ title: task.title, assignee: task.assignee ? displayName(task.assignee) : '未定', done: Boolean(task.doneAt) })),
        comments: item.comments.slice(-20).map((c) => ({ name: displayName(c.user), content: c.content })),
      }
    },
  }),
  {
    name: 'answer_attendance',
    description: '頼んだ人自身の出欠を答える。何度でも変えられる。ほかの人の出欠には使わない。',
    properties: { kind: KIND_SCHEMA, id: ID_SCHEMA, status: { type: 'string', enum: ['yes', 'maybe', 'no', 'clear'], description: 'yes = 参加、maybe = 未定、no = 不参加、clear = 未回答に戻す' } },
    required: ['kind', 'id', 'status'],
    status: '出欠を登録中',
    writes: true,
    prepare: async ({ actor, now }, input) => {
      const kind = requiredKind(input)
      const schedule = await getSchedule(actor, kind, requiredText(input, 'id'))
      const { status } = input
      const target = `「${schedule.title}」（${dateLabel(schedule)}）の出欠を`
      return {
        also: `${target}${isAttendanceStatus(status) ? `「${STATUS_LABEL[status]}」にする` : '未回答に戻す'}`,
        run: async () => {
          await answerAttendance(actor, kind, schedule.id, status, now)
          const answer = isAttendanceStatus(status) ? `「${STATUS_LABEL[status]}」にしました` : '未回答に戻しました'
          return { result: { ok: true }, done: { label: `${target}${answer}`, href: schedulePath(kind, schedule.id) } }
        },
      }
    },
  },
  {
    name: 'set_member_attendance',
    description: '管理者が、ほかのメンバーの出欠を代わりに入れる（部のチャットなどで返事を聞いたとき）。1回に1人。未回答に戻すことはできない。実行の前に、画面で利用者の確認が入る。',
    properties: { kind: KIND_SCHEMA, id: ID_SCHEMA, member: { type: 'string', description: 'メンバーの名前' }, status: { type: 'string', enum: [...ATTENDANCE_STATUSES], description: 'yes = 参加、maybe = 未定、no = 不参加' } },
    required: ['kind', 'id', 'member', 'status'],
    adminOnly: true,
    status: '出欠の変更を準備中',
    writes: true,
    prepare: async ({ actor, now }, input) => {
      const kind = requiredKind(input)
      const { status } = input
      if (!isAttendanceStatus(status)) throw new ValidationError('status は yes・maybe・no で指定してください。未回答に戻すのは、予定の画面から行います')
      const schedule = await getSchedule(actor, kind, requiredText(input, 'id'))
      if (schedule.date && isPastDay(schedule.date, now)) throw new ValidationError('終わった予定の出欠は変更できません')
      const [member] = await findMembersByName([requiredText(input, 'member')])
      const current = schedule.attendees.find((a) => a.user.id === member.id)?.status ?? null
      const name = displayName(member)
      if (current === status) throw new ValidationError(`${name} さんの出欠は、もう「${attendanceLabel(status)}」になっています`)
      return {
        confirm: {
          title: 'ほかの人の出欠を入れる',
          rows: [
            { label: '予定', value: `${schedule.title}\n${dateLabel(schedule)}` },
            { label: 'メンバー', value: name },
            { label: '出欠', value: `${attendanceLabel(current)} → ${attendanceLabel(status)}` },
          ],
          warnings: [],
        },
        run: async () => {
          await answerAttendanceFor(actor, { kind, id: schedule.id, userId: member.id, status }, now)
          return { result: { ok: true }, done: { label: `「${schedule.title}」の ${name} さんの出欠を「${attendanceLabel(status)}」にしました`, href: schedulePath(kind, schedule.id) } }
        },
      }
    },
  },
]
