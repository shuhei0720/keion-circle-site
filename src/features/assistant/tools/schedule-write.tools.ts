// 予定（活動・ライブ）を登録する・変える道具と、コメントを書く道具。どれも、実行の前に利用者の確認が入る。
import { ValidationError } from '@/lib/errors'
import { oneLine } from '@/lib/text'
import { isPastDay, toWallClockInput } from '@/lib/wallclock'
import { announcedChange } from '@/features/schedule/notices.logic'
import { KIND_LABEL, SONG_INSTRUMENTS, instrumentLabel, parseScheduleInput, schedulePath } from '@/features/schedule/schedule.logic'
import {
  addScheduleComment,
  createScheduleAsAdmin,
  getSchedule,
  notifyScheduleChanged,
  notifyScheduleCreated,
  updateScheduleAsAdmin,
} from '@/features/schedule/schedule.service'
import type { ScheduleDetail, ScheduleInput, Song } from '@/features/schedule/schedule.types'
import { dateLabel, requiredKind } from './schedule.tools'
import {
  DATETIME_SCHEMA,
  ID_SCHEMA,
  KIND_SCHEMA,
  MAIL_WARNING,
  WHOLE_TEXT_SCHEMA,
  assertDateTimes,
  changedRows,
  commentText,
  listRow,
  optionalText,
  requiredText,
  type AssistantTool,
  type ToolContext,
  type ToolInput,
} from './tool'

const PAST_WARNING = '過ぎた日付です'

function songText(song: Song): string {
  const parts = song.parts.filter((p) => p.player).map((p) => `${instrumentLabel(p.instrument)}: ${p.player}`)
  return [`${song.title}${parts.length ? `（${parts.join(' / ')}）` : ''}`, ...(song.sheetUrl ? [`楽譜 ${song.sheetUrl}`] : []), ...(song.youtubeUrl ? [`動画 ${song.youtubeUrl}`] : [])].join('\n')
}

const songItems = (songs: Song[]) => songs.map((song) => ({ key: song.title, text: songText(song) }))

const isObjectList = (value: unknown): value is ToolInput[] => Array.isArray(value) && value.every((item) => typeof item === 'object' && item !== null)

/**
 * AI の入力（snake_case）を、保存する側の形にする。
 * 変更のときは、省かれた項目（担当と URL）に、いまの同じ題名の曲のものを使う。並べ替えただけで担当が消えるのを防ぐ。
 * null は、省いたのではなく「空にする」
 */
function toSongs(value: unknown, current: Song[] = []): unknown {
  if (value === undefined) return []
  // 形の違うものを空として扱うと、全曲や全員の担当を外すことになる
  if (!isObjectList(value)) throw new ValidationError('songs は、{ title } の一覧で指定してください')
  const titled = value.map((song) => ({ ...song, title: oneLine(song.title) }))
  return titled.map(({ title, sheet_url: sheetUrl, youtube_url: youtubeUrl, parts }: ToolInput) => {
    if (parts !== undefined && parts !== null && !isObjectList(parts)) throw new ValidationError('parts は、{ instrument, player } の一覧で指定してください')
    const same = current.filter((song) => oneLine(song.title) === title)
    const twice = same.length > 1 || (same.length === 1 && titled.filter((song) => song.title === title).length > 1)
    if (twice && [sheetUrl, youtubeUrl, parts].includes(undefined)) {
      throw new ValidationError(`「${title}」が2つあり、どちらか分かりません。この題名の曲は、sheet_url・youtube_url・parts を省かずに書いてください（無いものは空にする）`)
    }
    const [before] = same
    return { title, sheetUrl: sheetUrl === undefined ? before?.sheetUrl : sheetUrl, youtubeUrl: youtubeUrl === undefined ? before?.youtubeUrl : youtubeUrl, parts: parts === undefined ? before?.parts : parts }
  })
}

const SONGS_SCHEMA = {
  type: 'array',
  description: 'ライブの課題曲。kind が event のときだけ使える。変更のときは、残す曲も含めてすべて並べる（並べなかった曲は外れる）。残す曲の sheet_url・youtube_url・parts は、省けば今のまま残る。題名を直す曲は、別の曲として扱うので、省かずに書く',
  items: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      sheet_url: { type: 'string' },
      youtube_url: { type: 'string', description: '新しく足す曲だけ、利用者が言っていなければ find_youtube_video で探して入れる。見つからなければ省く' },
      parts: {
        type: 'array',
        description: '担当。書くときは、残す人も含めてすべて並べる',
        items: {
          type: 'object',
          properties: {
            instrument: { type: 'string', enum: SONG_INSTRUMENTS, description: SONG_INSTRUMENTS.map((key) => `${key} = ${instrumentLabel(key)}`).join('、') },
            player: { type: 'string', description: '担当する人の名前' },
          },
        },
      },
    },
    required: ['title'],
  },
}

const pastWarning = (input: ScheduleInput, now: Date) => (isPastDay(input.date, now) ? [PAST_WARNING] : [])
/** 過ぎた予定を登録したときは、お知らせメールは届かない */
const createWarning = (input: ScheduleInput, now: Date) => (isPastDay(input.date, now) ? PAST_WARNING : MAIL_WARNING)

/**
 * 任意の項目のうち、AI が聞くことにしているもの（場所と課題曲）は、無いことも見せる。入れ忘れに気づけるようにする
 * @param mapUrl 地図の URL が指定されたかどうか（自動で付く地図のリンクは出さない）
 */
function inputRows(input: ScheduleInput, mapUrl: boolean) {
  return [
    { label: '種類', value: KIND_LABEL[input.kind] },
    { label: '題名', value: input.title },
    { label: '日時', value: dateLabel(input.date) },
    { label: '場所', value: input.location || '（なし）' },
    { label: '地図の URL', value: mapUrl ? (input.locationUrl ?? '') : '' },
    { label: '内容', value: input.content ?? '' },
    { label: '課題曲', value: input.songs.map(songText).join('\n') || (input.kind === 'event' ? '（なし）' : '') },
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
    songs: input.songs === undefined ? current.songs : toSongs(input.songs, current.songs),
  }
}

async function updatePlan(ctx: ToolContext, input: ToolInput) {
  const kind = requiredKind(input)
  const current = await getSchedule(ctx.actor, kind, requiredText(input, 'id'))
  if (input.date !== undefined) assertDateTimes([input.date])
  const raw = mergeSchedule(current, input)
  const next = parseScheduleInput(raw)
  const rows = [
    ...changedRows([
      { label: '題名', before: current.title, after: next.title },
      { label: '日時', before: dateLabel(current.date), after: dateLabel(next.date) },
      { label: '場所', before: current.location ?? '', after: next.location ?? '' },
      { label: '地図の URL', before: input.location_url === undefined ? '' : (current.locationUrl ?? ''), after: input.location_url === undefined ? '' : (next.locationUrl ?? '') },
      { label: '内容', before: current.content ?? '', after: next.content ?? '' },
    ]),
    ...listRow('課題曲', songItems(current.songs), songItems(next.songs), true),
  ]
  if (rows.length === 0) throw new ValidationError('変わるところがありません')
  return { current, raw, next, rows }
}

export const scheduleWriteTools: AssistantTool[] = [
  {
    name: 'create_schedule',
    description: '予定（活動・ライブ）を登録する。これからの予定なら、メンバー全員にお知らせメールが届く。実行の前に、画面で利用者の確認が入る。',
    properties: {
      kind: KIND_SCHEMA,
      title: { type: 'string', description: '100文字まで' },
      date: DATETIME_SCHEMA,
      location: { type: 'string', description: '場所の名前。地図のリンクは自動で付く' },
      location_url: { type: 'string', description: '地図やお店のページの URL を指定されたときだけ' },
      content: { type: 'string', description: '内容・持ち物など。終わりの時刻を言われたら、ここに「13:00〜16:00」の形で書く' },
      songs: SONGS_SCHEMA,
    },
    required: ['kind', 'title', 'date'],
    adminOnly: true,
    status: '予定の登録を準備中',
    writes: true,
    prepare: async ({ actor, now, defer }, input) => {
      assertDateTimes([input.date])
      const raw = { kind: input.kind, title: input.title, date: input.date, location: input.location, locationUrl: input.location_url, content: input.content, songs: toSongs(input.songs ?? undefined) }
      const parsed = parseScheduleInput(raw)
      return {
        confirm: { title: '予定を登録する', rows: inputRows(parsed, Boolean(input.location_url)), warnings: [createWarning(parsed, now)] },
        run: async () => {
          const created = await createScheduleAsAdmin(actor, raw)
          defer('schedule.notify', () => notifyScheduleCreated(actor.id, created.kind, created.id, created.input, now))
          const path = schedulePath(created.kind, created.id)
          return { result: { ok: true, kind: created.kind, id: created.id, path }, done: { label: `予定「${created.input.title}」を登録しました`, href: path } }
        },
      }
    },
  },
  {
    name: 'update_schedule',
    description: '予定の内容を変える。変える項目だけを指定する（指定しない項目はそのまま。空にするときは空文字）。これからの予定の日時か場所を変えると、メンバー全員にお知らせメールが届く。日時を変えても、集まっている出欠はそのまま残る（日程調整で決めた予定なら、決めた日の回答のまま）ので、変えたあとに利用者へ伝える。実行の前に、画面で利用者の確認が入る。',
    properties: { kind: KIND_SCHEMA, id: ID_SCHEMA, title: { type: 'string' }, date: DATETIME_SCHEMA, location: { type: 'string' }, location_url: { type: 'string' }, content: WHOLE_TEXT_SCHEMA, songs: SONGS_SCHEMA },
    required: ['kind', 'id'],
    adminOnly: true,
    status: '予定の変更を準備中',
    writes: true,
    prepare: async (ctx, input) => {
      const { current, raw, next, rows } = await updatePlan(ctx, input)
      return {
        confirm: { title: `予定「${current.title}」を変更する`, rows, warnings: [...pastWarning(next, ctx.now), ...(announcedChange(current, next, ctx.now) ? [MAIL_WARNING] : [])] },
        run: async () => {
          const { change } = await updateScheduleAsAdmin(ctx.actor, current.id, raw, current.version, ctx.now)
          if (change) ctx.defer('schedule.notify', () => notifyScheduleChanged(ctx.actor.id, current.kind, current.id, change, ctx.now))
          const path = schedulePath(current.kind, current.id)
          return { result: { ok: true, path }, done: { label: `予定「${next.title}」を変更しました`, href: path } }
        },
      }
    },
  },
  {
    name: 'comment_on_schedule',
    description: '予定に、頼んだ人の名前でコメントを書く。実行の前に、画面で利用者の確認が入る。',
    properties: { kind: KIND_SCHEMA, id: ID_SCHEMA, content: { type: 'string', description: '1000文字まで' } },
    required: ['kind', 'id', 'content'],
    status: 'コメントを準備中',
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
