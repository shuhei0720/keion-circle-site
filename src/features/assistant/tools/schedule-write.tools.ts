// 予定（練習・ライブ）を登録する・変える道具と、コメントを書く道具。どれも、実行の前に利用者の確認が入る。
import { ValidationError } from '@/lib/errors'
import { log } from '@/lib/logging/logger'
import { oneLine } from '@/lib/text'
import { isPastDay, toTimeInput, toWallClockInput } from '@/lib/wallclock'
import { listVideoTitles, renameVideoSongs } from '@/features/posts/post-songs.service'
import { afterPartyLabel, afterPartyState } from '@/features/schedule/after-party.logic'
import { canRenameInVideos } from '@/features/schedule/event-songs.logic'
import { announcedChange } from '@/features/schedule/notices.logic'
import { KIND_LABEL, isSongInstrument, parseScheduleInput, partText, schedulePath } from '@/features/schedule/schedule.logic'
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
  AFTER_PARTY_SCHEMA,
  DATETIME_SCHEMA,
  ID_SCHEMA,
  INSTRUMENT_SCHEMA,
  KIND_SCHEMA,
  MAIL_WARNING,
  WHOLE_TEXT_SCHEMA,
  afterPartyInput,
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
  const parts = song.parts.filter((p) => p.player).map(partText)
  return [`${song.title}${parts.length ? `（${parts.join(' / ')}）` : ''}`, ...(song.sheetUrl ? [`楽譜 ${song.sheetUrl}`] : []), ...(song.youtubeUrl ? [`動画 ${song.youtubeUrl}`] : [])].join('\n')
}

/** @param renamed もとの題名 → 直した題名。直した曲を「外す」と「足す」に分けずに、「変える」と出すため */
const songItems = (songs: Song[], renamed = new Map<string, string>()) => songs.map((song) => ({ key: renamed.get(oneLine(song.title)) ?? song.title, text: songText(song) }))

const isObjectList = (value: unknown): value is ToolInput[] => Array.isArray(value) && value.every((item) => typeof item === 'object' && item !== null)

/** 曲ごとに、題名と、もとの題名（題名を直さない曲は同じ） */
function titledSongs(value: ToolInput[]) {
  return value.map((song) => {
    const title = oneLine(song.title)
    return { ...song, title, from: oneLine(song.renamed_from) || title }
  })
}

/** 決まった値のほかの楽器（画面に出す印など）を保存しない。以前の値は、「ギター」と、いまの課題曲に残っているものだけ使える */
function checkedParts(parts: ToolInput[], current: Song[]): ToolInput[] {
  const old = new Set(['guitar', ...current.flatMap((song) => song.parts.map((part) => oneLine(part.instrument)))])
  return parts.map((part) => {
    const instrument = oneLine(part.instrument)
    if (!isSongInstrument(instrument) && !old.has(instrument)) throw new ValidationError(`parts の instrument には、bass のような決まった値を書いてください（いまの値: 「${instrument}」）`)
    return { ...part, instrument }
  })
}

/**
 * AI の入力（snake_case）を、保存する側の形にする。
 * 変更のときは、省かれた項目（担当と URL）に、いまの同じ題名の曲のものを使う。並べ替えや題名の直しだけで担当が消えるのを防ぐ。
 * null は、省いたのではなく「空にする」
 */
function toSongs(value: unknown, current: Song[] = []): unknown {
  if (value === undefined) return []
  // 形の違うものを空として扱うと、全曲や全員の担当を外すことになる
  if (!isObjectList(value)) throw new ValidationError('songs は、{ title } の一覧で指定してください')
  const titled = titledSongs(value)
  return titled.map(({ title, from, sheet_url: sheetUrl, youtube_url: youtubeUrl, parts }: ToolInput) => {
    if (parts !== undefined && parts !== null && !isObjectList(parts)) throw new ValidationError('parts は、{ instrument, player } の一覧で指定してください')
    if (from && !title) throw new ValidationError(`「${from}」の新しい題名（title）を書いてください`)
    const same = current.filter((song) => oneLine(song.title) === from)
    if (from !== title && same.length === 0) throw new ValidationError(`「${from}」は課題曲にありません。renamed_from には、今の題名を書いてください`)
    const twice = same.length > 1 || (same.length === 1 && titled.filter((song) => song.from === from).length > 1)
    if (twice && [sheetUrl, youtubeUrl, parts].includes(undefined)) {
      throw new ValidationError(`「${from}」が2つあり、どちらか分かりません。この題名の曲は、sheet_url・youtube_url・parts を省かずに書いてください（無いものは空にする）`)
    }
    const [before] = same
    return { title, sheetUrl: sheetUrl === undefined ? before?.sheetUrl : sheetUrl, youtubeUrl: youtubeUrl === undefined ? before?.youtubeUrl : youtubeUrl, parts: parts === undefined ? before?.parts : parts && checkedParts(parts, current) }
  })
}

const SONGS_SCHEMA = {
  type: 'array',
  description: 'ライブの課題曲。kind が event のときだけ使える。変更のときは、残す曲も含めてすべて並べる（並べなかった曲は外れる）。残す曲の sheet_url・youtube_url・parts は、省けば今のまま残る。題名を直す曲は、renamed_from に今の題名を書く',
  items: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      renamed_from: { type: 'string', description: '題名を直す曲だけ、今の題名。曲を別の曲に替えるときは書かない' },
      sheet_url: { type: 'string' },
      youtube_url: { type: 'string', description: '新しく足す曲だけ、利用者が言っていなければ find_youtube_video で探して入れる。見つからなければ省く' },
      parts: {
        type: 'array',
        description: '担当。書くときは、残す人も含めてすべて並べる',
        items: {
          type: 'object',
          properties: {
            instrument: INSTRUMENT_SCHEMA,
            player: { type: 'string', description: '担当する人の名前' },
          },
        },
      },
    },
    required: ['title'],
  },
}

const END_TIME_SCHEMA = { type: 'string', description: '終わりの時刻。言われたときだけ書く。例: 21:00。始まりより早い時刻は、次の日になる（次の日に終わるときは、長さは12時間まで。2日以上にまたがる予定は、終わりを書かずに content に書く）' }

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
    { label: '日時', value: dateLabel(input) },
    { label: '場所', value: input.location || '（なし）' },
    { label: '地図の URL', value: mapUrl ? (input.locationUrl ?? '') : '' },
    { label: '懇親会', value: afterPartyLabel(input.afterParty) },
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
    endTime: optionalText(input, 'end_time') ?? toTimeInput(current.endsAt),
    location: location ?? current.location ?? '',
    locationUrl: locationUrl ?? current.locationUrl ?? '',
    afterParty: afterPartyInput(input) ?? current.afterParty,
    content: optionalText(input, 'content') ?? current.content ?? '',
    songs: input.songs === undefined ? current.songs : toSongs(input.songs, current.songs),
  }
}

/** 題名を直す曲のうち、報告の動画に付いた曲も一緒に直せるもの（renames）と、ほかの曲と混ざるので直せないもの（stuck） */
async function videoRenames(eventId: string, songs: unknown): Promise<{ renames: { from: string; to: string }[]; stuck: string[] }> {
  if (!isObjectList(songs) || !songs.some((song) => song.renamed_from)) return { renames: [], stuck: [] }
  const edited = titledSongs(songs).map(({ title, from }) => ({ title, was: from }))
  const videoTitles = await listVideoTitles(eventId)
  const attached = edited.filter(({ title, was }) => title !== was && videoTitles.includes(was))
  const able = attached.filter((song) => canRenameInVideos(song, edited, videoTitles))
  return { renames: able.map(({ was, title }) => ({ from: was, to: title })), stuck: [...new Set(attached.filter((song) => !able.includes(song)).map(({ was }) => was))] }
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
      { label: '日時', before: dateLabel(current), after: dateLabel(next) },
      { label: '場所', before: current.location ?? '', after: next.location ?? '' },
      { label: '地図の URL', before: input.location_url === undefined ? '' : (current.locationUrl ?? ''), after: input.location_url === undefined ? '' : (next.locationUrl ?? '') },
      { label: '懇親会', before: afterPartyState(current.afterParty), after: afterPartyState(next.afterParty) },
      { label: '内容', before: current.content ?? '', after: next.content ?? '' },
    ]),
    ...listRow('課題曲', songItems(current.songs, new Map(isObjectList(input.songs) ? titledSongs(input.songs).map(({ from, title }) => [from, title]) : [])), songItems(next.songs), true),
  ]
  if (rows.length === 0) throw new ValidationError('変わるところがありません')
  const { renames, stuck } = await videoRenames(current.id, input.songs)
  if (renames.length > 0) rows.push({ label: '動画に付いた曲名', value: renames.map(({ from, to }) => `${from} → ${to}`).join('\n') })
  const warnings = stuck.map((title) => `動画に付いた「${title}」の曲名は直りません。報告の「動画の曲を直す」で、外して付け直してください`)
  return { current, raw, next, rows, renames, warnings }
}

export const scheduleWriteTools: AssistantTool[] = [
  {
    name: 'create_schedule',
    description: '予定（練習・ライブ）を登録する。これからの予定なら、メンバー全員にお知らせメールが届く。実行の前に、画面で利用者の確認が入る。',
    properties: {
      kind: KIND_SCHEMA,
      title: { type: 'string', description: '100文字まで' },
      date: DATETIME_SCHEMA,
      end_time: END_TIME_SCHEMA,
      location: { type: 'string', description: '場所の名前。地図のリンクは自動で付く' },
      location_url: { type: 'string', description: '地図やお店のページの URL を指定されたときだけ' },
      after_party: AFTER_PARTY_SCHEMA,
      content: { type: 'string', description: '内容・持ち物など' },
      songs: SONGS_SCHEMA,
    },
    required: ['kind', 'title', 'date'],
    adminOnly: true,
    status: '予定の登録を準備中',
    writes: true,
    prepare: async ({ actor, now, defer }, input) => {
      assertDateTimes([input.date])
      const raw = { kind: input.kind, title: input.title, date: input.date, endTime: input.end_time, location: input.location, locationUrl: input.location_url, afterParty: afterPartyInput(input), content: input.content, songs: toSongs(input.songs ?? undefined) }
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
    properties: { kind: KIND_SCHEMA, id: ID_SCHEMA, title: { type: 'string' }, date: DATETIME_SCHEMA, end_time: { ...END_TIME_SCHEMA, description: `${END_TIME_SCHEMA.description}。省くと、いまの終わりの時刻のまま。無くすときは空文字` }, location: { type: 'string' }, location_url: { type: 'string' }, after_party: AFTER_PARTY_SCHEMA, content: WHOLE_TEXT_SCHEMA, songs: SONGS_SCHEMA },
    required: ['kind', 'id'],
    adminOnly: true,
    status: '予定の変更を準備中',
    writes: true,
    prepare: async (ctx, input) => {
      const { current, raw, next, rows, renames, warnings } = await updatePlan(ctx, input)
      return {
        confirm: { title: `予定「${current.title}」を変更する`, rows, warnings: [...warnings, ...pastWarning(next, ctx.now), ...(announcedChange(current, next, ctx.now) ? [MAIL_WARNING] : [])] },
        run: async () => {
          const { change } = await updateScheduleAsAdmin(ctx.actor, current.id, raw, current.version, ctx.now)
          if (change) ctx.defer('schedule.notify', () => notifyScheduleChanged(ctx.actor.id, current.kind, current.id, change, ctx.now))
          // 予定はもう保存してある。ここで止めると、AI には全部が失敗したように見え、やり直しても「変わるところがない」になる
          const renamed = await renameVideoSongs(ctx.actor, current.id, renames).then(
            () => true,
            (err) => {
              log.error('assistant.songs.rename', err, { scheduleId: current.id })
              return false
            }
          )
          const path = schedulePath(current.kind, current.id)
          return { result: { ok: true, path, ...(renamed ? {} : { note: '動画に付いた曲名は直せなかった。報告の「動画の曲を直す」で、外して付け直すように伝える' }) }, done: { label: `予定「${next.title}」を変更しました${renamed ? '' : '（動画に付いた曲名は直せませんでした）'}`, href: path } }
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
