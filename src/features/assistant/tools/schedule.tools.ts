// 予定（活動・イベント）と出欠の道具。
import { ValidationError } from '@/lib/errors'
import { formatWallClock, instantToWallClock, isPastDay, parseWallClock, startOfDay, toWallClockInput, addDays } from '@/lib/wallclock'
import { displayName } from '@/features/members/members.types'
import {
  KIND_LABEL,
  STATUS_LABEL,
  instrumentLabel,
  isAttendanceStatus,
  isAwaitingReport,
  isScheduleKind,
  parseScheduleInput,
  schedulePath,
  splitUpcomingPast,
} from '@/features/schedule/schedule.logic'
import {
  addScheduleComment,
  answerAttendance,
  createScheduleAsAdmin,
  deleteScheduleAsAdmin,
  getSchedule,
  listSchedules,
  notifyScheduleCreated,
  updateScheduleAsAdmin,
} from '@/features/schedule/schedule.service'
import type { ScheduleDetail, ScheduleInput, ScheduleKind, ScheduleSummary, Song } from '@/features/schedule/schedule.types'
import {
  DATETIME_SCHEMA,
  ID_SCHEMA,
  KIND_SCHEMA,
  MAIL_WARNING,
  UNDO_WARNING,
  assertDateTimes, changedRows, commentText,
  optionalText,
  readTool,
  requiredText,
  type AssistantTool,
  type ToolContext,
  type ToolInput,
} from './tool'

const PAST_WARNING = '過ぎた日付です'
const LIST_LIMIT = 30

export function requiredKind(input: ToolInput): ScheduleKind {
  if (!isScheduleKind(input.kind)) throw new ValidationError('kind は activity か event で指定してください')
  return input.kind
}

const dateLabel = (date: Date | null) => (date ? formatWallClock(date, 'full') : '未定')

export function describeSchedule(item: ScheduleSummary, now: Date) {
  return {
    kind: item.kind,
    id: item.id,
    path: schedulePath(item.kind, item.id),
    title: item.title,
    date: dateLabel(item.date),
    location: item.location,
    my_attendance: item.myStatus ? STATUS_LABEL[item.myStatus] : '未回答',
    attendance: { 参加: item.counts.yes, 未定: item.counts.maybe, 不参加: item.counts.no },
    report: item.reportPostId ? `/posts/${item.reportPostId}` : isAwaitingReport(item, now) ? 'まだ書かれていない' : null,
  }
}

const describeSongs = (songs: Song[]) =>
  songs.map((song) => ({
    title: song.title,
    sheet_url: song.sheetUrl,
    youtube_url: song.youtubeUrl,
    parts: song.parts.map((part) => ({ instrument: part.instrument, player: part.player })),
  }))

const songsText = (songs: Song[]) =>
  songs
    .map((song) => {
      const parts = song.parts.filter((p) => p.player).map((p) => `${instrumentLabel(p.instrument)}: ${p.player}`)
      return [`${song.title}${parts.length ? `（${parts.join(' / ')}）` : ''}`, ...(song.sheetUrl ? [`楽譜 ${song.sheetUrl}`] : []), ...(song.youtubeUrl ? [`動画 ${song.youtubeUrl}`] : [])].join('\n')
    })
    .join('\n')

/** AI の入力（snake_case）を、保存する側の形にする */
function toSongs(value: unknown): unknown {
  if (!Array.isArray(value)) return []
  return value.map((song) => (typeof song === 'object' && song !== null ? { ...song, sheetUrl: (song as ToolInput).sheet_url, youtubeUrl: (song as ToolInput).youtube_url } : song))
}

const SONGS_SCHEMA = {
  type: 'array',
  description: 'イベントの課題曲。kind が event のときだけ使える。変更のときは、残す曲も含めてすべて並べる',
  items: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      sheet_url: { type: 'string' },
      youtube_url: { type: 'string' },
      parts: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            instrument: { type: 'string', enum: ['vocal', 'electric_guitar', 'acoustic_guitar', 'bass', 'drums', 'keyboard', 'other'] },
            player: { type: 'string', description: '担当する人の名前' },
          },
        },
      },
    },
    required: ['title'],
  },
}

const pastWarning = (input: ScheduleInput, now: Date) => (isPastDay(input.date, now) ? [PAST_WARNING] : [])

/** @param mapUrl 地図の URL が指定されたかどうか（自動で付く地図のリンクは出さない） */
function inputRows(input: ScheduleInput, mapUrl: boolean) {
  return [
    { label: '種類', value: KIND_LABEL[input.kind] },
    { label: '題名', value: input.title },
    { label: '日時', value: dateLabel(input.date) },
    { label: '場所', value: input.location ?? '' },
    { label: '地図の URL', value: mapUrl ? (input.locationUrl ?? '') : '' },
    { label: '内容', value: input.content ?? '' },
    { label: '課題曲', value: songsText(input.songs) },
  ].filter((row) => row.value)
}

/** 変えない項目は、いまの値をそのまま使う */
function mergeSchedule(current: ScheduleDetail, input: ToolInput) {
  const location = optionalText(input, 'location')
  const locationUrl = optionalText(input, 'location_url')
  return {
    kind: current.kind,
    title: optionalText(input, 'title') ?? current.title,
    date: optionalText(input, 'date') ?? (current.date ? toWallClockInput(current.date) : ''),
    location: location ?? current.location ?? '',
    locationUrl: locationUrl ?? current.locationUrl ?? '',
    content: optionalText(input, 'content') ?? current.content ?? '',
    songs: input.songs === undefined ? current.songs : toSongs(input.songs),
  }
}

async function updatePlan(ctx: ToolContext, input: ToolInput) {
  const kind = requiredKind(input)
  const current = await getSchedule(ctx.actor, kind, requiredText(input, 'id'))
  if (input.date !== undefined) assertDateTimes([input.date])
  const raw = mergeSchedule(current, input)
  const next = parseScheduleInput(raw)
  const rows = changedRows([
    { label: '題名', before: current.title, after: next.title },
    { label: '日時', before: dateLabel(current.date), after: dateLabel(next.date) },
    { label: '場所', before: current.location ?? '', after: next.location ?? '' },
    { label: '地図の URL', before: input.location_url === undefined ? '' : (current.locationUrl ?? ''), after: input.location_url === undefined ? '' : (next.locationUrl ?? '') },
    { label: '内容', before: current.content ?? '', after: next.content ?? '' },
    { label: '課題曲', before: songsText(current.songs), after: songsText(next.songs) },
  ])
  if (rows.length === 0) throw new ValidationError('変わるところがありません')
  return { current, raw, next, rows }
}

export const scheduleTools: AssistantTool[] = [
  readTool({
    name: 'list_schedules',
    description: '予定（活動・イベント）の一覧を調べる。期間を指定しなければ、これからの予定を近い順に返す。過去の予定は period に past を指定すると新しい順に返る。',
    properties: {
      period: { type: 'string', enum: ['upcoming', 'past'], description: '省略すると upcoming' },
      from: { type: 'string', description: 'この日以降（例: 2027-01-01）' },
      to: { type: 'string', description: 'この日まで（その日を含む）' },
    },
    status: '予定を調べています',
    read: async ({ actor, now }, input) => {
      const from = parseWallClock(optionalText(input, 'from'))
      const to = parseWallClock(optionalText(input, 'to'))
      if ((input.from && !from) || (input.to && !to)) throw new ValidationError('from と to は、実在する日付を 2027-01-01 の形で指定してください')
      const items = await listSchedules(actor, { ...(from ? { from: startOfDay(from) } : {}), ...(to ? { before: addDays(startOfDay(to), 1) } : {}) })
      const { upcoming, past } = splitUpcomingPast(items, now)
      const chosen = input.period === 'past' ? past : input.period === 'upcoming' || (!from && !to) ? upcoming : [...past].reverse().concat(upcoming)
      return { today: formatWallClock(instantToWallClock(now), 'date'), total: chosen.length, schedules: chosen.slice(0, LIST_LIMIT).map((item) => describeSchedule(item, now)) }
    },
  }),
  readTool({
    name: 'get_schedule',
    description: '予定1件の詳しい内容（説明・課題曲・だれが参加するか・コメント）を調べる。',
    properties: { kind: KIND_SCHEMA, id: ID_SCHEMA },
    required: ['kind', 'id'],
    status: '予定の内容を調べています',
    read: async ({ actor, now }, input) => {
      const item = await getSchedule(actor, requiredKind(input), requiredText(input, 'id'))
      return {
        ...describeSchedule(item, now),
        location_url: item.locationUrl,
        content: item.content,
        songs: describeSongs(item.songs),
        attendees: item.attendees.map((a) => ({ name: displayName(a.user), status: STATUS_LABEL[a.status] })),
        comments: item.comments.slice(-20).map((c) => ({ name: displayName(c.user), content: c.content })),
      }
    },
  }),
  {
    name: 'answer_attendance',
    description: '頼んだ人自身の出欠を答える。何度でも変えられる。ほかの人の出欠は変えられない。',
    properties: { kind: KIND_SCHEMA, id: ID_SCHEMA, status: { type: 'string', enum: ['yes', 'maybe', 'no', 'clear'], description: 'yes = 参加、maybe = 未定、no = 不参加、clear = 未回答に戻す' } },
    required: ['kind', 'id', 'status'],
    status: '出欠を登録しています',
    writes: true,
    prepare: async ({ actor, now }, input) => {
      const kind = requiredKind(input)
      const schedule = await getSchedule(actor, kind, requiredText(input, 'id'))
      const { status } = input
      const target = `「${schedule.title}」（${dateLabel(schedule.date)}）の出欠を`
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
    name: 'create_schedule',
    description: '予定（活動・イベント）を登録する。登録するとメンバー全員にお知らせメールが届く。実行の前に、画面で利用者の確認が入る。',
    properties: {
      kind: KIND_SCHEMA,
      title: { type: 'string', description: '100文字まで' },
      date: DATETIME_SCHEMA,
      location: { type: 'string', description: '場所の名前。地図のリンクは自動で付く' },
      location_url: { type: 'string', description: '地図やお店のページの URL を指定されたときだけ' },
      content: { type: 'string', description: '内容・持ち物など' },
      songs: SONGS_SCHEMA,
    },
    required: ['kind', 'title', 'date'],
    adminOnly: true,
    status: '予定の登録を準備しています',
    writes: true,
    prepare: async ({ actor, now, defer }, input) => {
      assertDateTimes([input.date])
      const raw = { kind: input.kind, title: input.title, date: input.date, location: input.location, locationUrl: input.location_url, content: input.content, songs: toSongs(input.songs) }
      const parsed = parseScheduleInput(raw)
      return {
        confirm: { title: '予定を登録する', rows: inputRows(parsed, Boolean(input.location_url)), warnings: [...pastWarning(parsed, now), MAIL_WARNING] },
        run: async () => {
          const created = await createScheduleAsAdmin(actor, raw)
          defer('schedule.notify', () => notifyScheduleCreated(actor.id, created.kind, created.id, created.input))
          const path = schedulePath(created.kind, created.id)
          return { result: { ok: true, kind: created.kind, id: created.id, path }, done: { label: `予定「${created.input.title}」を登録しました`, href: path } }
        },
      }
    },
  },
  {
    name: 'update_schedule',
    description: '予定の内容を変える。変える項目だけを指定する（指定しない項目はそのまま。空にするときは空文字）。お知らせメールは飛ばない。実行の前に、画面で利用者の確認が入る。',
    properties: { kind: KIND_SCHEMA, id: ID_SCHEMA, title: { type: 'string' }, date: DATETIME_SCHEMA, location: { type: 'string' }, location_url: { type: 'string' }, content: { type: 'string' }, songs: SONGS_SCHEMA },
    required: ['kind', 'id'],
    adminOnly: true,
    status: '予定の変更を準備しています',
    writes: true,
    prepare: async (ctx, input) => {
      const { current, raw, next, rows } = await updatePlan(ctx, input)
      return {
        confirm: { title: `予定「${current.title}」を変更する`, rows, warnings: pastWarning(next, ctx.now) },
        run: async () => {
          await updateScheduleAsAdmin(ctx.actor, current.id, raw)
          const path = schedulePath(current.kind, current.id)
          return { result: { ok: true, path }, done: { label: `予定「${next.title}」を変更しました`, href: path } }
        },
      }
    },
  },
  {
    name: 'delete_schedule',
    description: '予定を削除する（出欠とコメントも消える）。実行の前に、画面で利用者の確認が入る。',
    properties: { kind: KIND_SCHEMA, id: ID_SCHEMA },
    required: ['kind', 'id'],
    adminOnly: true,
    status: '予定の削除を準備しています',
    writes: true,
    prepare: async ({ actor }, input) => {
      const kind = requiredKind(input)
      const schedule = await getSchedule(actor, kind, requiredText(input, 'id'))
      return {
        confirm: {
          title: '予定を削除する',
          rows: [
            { label: '題名', value: schedule.title },
            { label: '日時', value: dateLabel(schedule.date) },
            { label: '出欠', value: `${schedule.attendees.length}名が回答` },
          ],
          warnings: ['出欠とコメントも消えます', UNDO_WARNING],
        },
        run: async () => {
          await deleteScheduleAsAdmin(actor, kind, schedule.id)
          return { result: { ok: true }, done: { label: `予定「${schedule.title}」を削除しました`, href: null } }
        },
      }
    },
  },
  {
    name: 'comment_on_schedule',
    description: '予定に、頼んだ人の名前でコメントを書く。実行の前に、画面で利用者の確認が入る。',
    properties: { kind: KIND_SCHEMA, id: ID_SCHEMA, content: { type: 'string', description: '1000文字まで' } },
    required: ['kind', 'id', 'content'],
    status: 'コメントを準備しています',
    writes: true,
    prepare: async ({ actor }, input) => {
      const kind = requiredKind(input)
      const schedule = await getSchedule(actor, kind, requiredText(input, 'id'))
      const content = commentText(input)
      return {
        confirm: { title: `予定「${schedule.title}」にコメントを書く`, rows: [{ label: 'コメント', value: content }], warnings: [] },
        run: async () => {
          await addScheduleComment(actor, kind, schedule.id, content)
          return { result: { ok: true }, done: { label: `予定「${schedule.title}」にコメントを書きました`, href: schedulePath(kind, schedule.id) } }
        },
      }
    },
  },
]
