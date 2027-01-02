// 予定の判定・集計・変換（純粋関数）。
import { daysUntil, formatPeriod, hasPassed, isPastDay, parseWallClock, wallClockToInstant } from '@/lib/wallclock'
import { ValidationError } from '@/lib/errors'
import { instrumentChoice, instrumentMark, instrumentOfMark, instrumentText } from '@/lib/instruments'
import { isTooLongUrl, oneLine } from '@/lib/text'
import { afterPartyLabel, parseAfterParty } from './after-party.logic'
import { parseEndsAt } from './end-time.logic'
import {
  ATTENDANCE_STATUSES,
  type AttendanceCounts,
  type AttendanceStatus,
  type ScheduleInput,
  type ScheduleKind,
  type ScheduleSummary,
  type Song,
  type SongPart,
} from './schedule.types'

/** 画面での呼び名。練習には、合宿とゲネプロも入る */
export const KIND_LABEL: Record<ScheduleKind, string> = { activity: '練習', event: 'ライブ' }
export const STATUS_LABEL: Record<AttendanceStatus, string> = { yes: '参加', maybe: '未定', no: '不参加' }
/** 出欠の答え。null は、まだ答えていない */
export const attendanceLabel = (status: AttendanceStatus | null): string => (status ? STATUS_LABEL[status] : '未回答')
export const STATUS_MARK: Record<AttendanceStatus, string> = { yes: '○', maybe: '△', no: '×' }

/** 近い予定に付ける目印。1週間より先と、過ぎた予定には付けない */
export function soonLabel(date: Date, now: Date): string | null {
  const days = daysUntil(date, now)
  if (days < 0 || days > 7) return null
  return days === 0 ? '今日' : days === 1 ? '明日' : `あと${days}日`
}

/** 課題曲のパートに使う楽器（保存する値と表示名） */
const INSTRUMENTS = {
  vocal: 'ボーカル',
  chorus: 'コーラス',
  lead_guitar: 'リードギター',
  backing_guitar: 'バッキングギター',
  electric_guitar: 'エレキギター',
  acoustic_guitar: 'アコースティックギター',
  bass: 'ベース',
  drums: 'ドラム',
  cajon: 'カホン',
  keyboard: 'キーボード',
  piano: 'ピアノ',
  violin: 'バイオリン',
  sax: 'サックス',
  other: 'その他',
}

/** 担当の選択肢（保存する値。欄に出す名前は partChoice） */
export const SONG_INSTRUMENTS = Object.keys(INSTRUMENTS)

/** 一覧に無い楽器。「その他」を選ぶと、楽器の名前を書ける（書いた名前を、そのまま保存する） */
export const OTHER_INSTRUMENT = 'other'

/** 以前のデータに残っている値。新しくは選べないが、付いているものはそのまま保つ */
export const OLD_GUITAR = 'guitar'

/** 「その他」に書く楽器の名前の長さ */
export const INSTRUMENT_NAME_MAX = 20
const NAME_TOO_LONG = `楽器の名前は${INSTRUMENT_NAME_MAX}文字以内で入力してください`

function isSongInstrument(value: unknown): value is string {
  return typeof value === 'string' && SONG_INSTRUMENTS.includes(value)
}

/** 担当の楽器の名前。画面には、これを印にして出す（PartLabel・InstrumentMark）。「その他」に書いた楽器は、値が名前 */
export function instrumentName(key: string): string {
  return key === OLD_GUITAR ? 'ギター' : isSongInstrument(key) ? INSTRUMENTS[key as keyof typeof INSTRUMENTS] : key
}

// 「ギター」と書いたときは、以前のデータの値にそろえる（同じ「🎸ギター」が、2つの値にならないように）
const KEY_OF_NAME = new Map([...Object.entries(INSTRUMENTS).map(([key, name]) => [name, key] as const), ['ギター', OLD_GUITAR] as const])

/**
 * 担当の楽器を、保存する値にする。一覧の楽器はキー、一覧に無い楽器は名前そのもの。
 * 一覧の楽器を、名前や印（「ベース」「🎸ベース」）で書いたときは、キーに直す。同じ楽器を2つの値で保存すると、同じ担当に2回入れてしまう
 */
export function songInstrument(raw: unknown): string {
  // 半角カナ・全角の英字で書いても、同じ楽器は同じ値にする
  const text = instrumentText(raw)
  if (text === null) throw new ValidationError(NAME_TOO_LONG)
  if (!text) throw new ValidationError('楽器を選んでください')
  if (isSongInstrument(text) || text === OLD_GUITAR) return text
  const name = instrumentOfMark(text)
  if (name.length > INSTRUMENT_NAME_MAX) throw new ValidationError(NAME_TOO_LONG)
  return KEY_OF_NAME.get(name) ?? name
}

/** フォームの「楽器」（選ぶ欄）と「楽器の名前」（書く欄）を、1つの値にする。名前を使うのは、「その他」のときだけ */
export const pickedInstrument = (picked: string, name: string): string => (picked === OTHER_INSTRUMENT && name.trim() ? name : picked)

/** 記録（log）に残す楽器。書いた名前は残さない */
export const loggedInstrument = (instrument: string): string => (isSongInstrument(instrument) || instrument === OLD_GUITAR ? instrument : 'custom')

/** 担当を選ぶ欄に出す、絵文字と名前 */
export const partChoice = (key: string): string => instrumentChoice(instrumentName(key))

/** 担当の楽器の印。画像を入れられない所（貼る文・下書き・AI）に使う */
export const partMark = (key: string): string => instrumentMark(instrumentName(key))

/** 担当1人分（「🎤 さくら」）。画面には PartLabel を使う。印と名前の間では改行されない */
export const partText = ({ instrument, player }: Song['parts'][number]): string => `${partMark(instrument)}\u00a0${player}`

export function isScheduleKind(value: unknown): value is ScheduleKind {
  return value === 'activity' || value === 'event'
}

export function isAttendanceStatus(value: unknown): value is AttendanceStatus {
  return (ATTENDANCE_STATUSES as readonly unknown[]).includes(value)
}

/** 保存されている値を出欠にする。知らない値は「参加」（列を足す前の行はすべて参加だった） */
export function toAttendanceStatus(value: string | null | undefined): AttendanceStatus {
  return isAttendanceStatus(value) ? value : 'yes'
}

/** 練習の一覧・ライブの一覧 */
export function scheduleListPath(kind: ScheduleKind): string {
  return kind === 'event' ? '/events' : '/activity-schedules'
}

export function schedulePath(kind: ScheduleKind, id: string): string {
  return `${scheduleListPath(kind)}/${id}`
}

export function countAttendance(rows: { status: string }[]): AttendanceCounts {
  const counts: AttendanceCounts = { yes: 0, maybe: 0, no: 0 }
  for (const row of rows) counts[toAttendanceStatus(row.status)] += 1
  return counts
}

/** これからの予定（近い順）と、終わった予定（新しい順）に分ける。日付の無い予定は「これから」の末尾 */
export function splitUpcomingPast<T extends { date: Date | null }>(items: T[], now: Date): { upcoming: T[]; past: T[] } {
  const upcoming: T[] = []
  const past: T[] = []
  for (const item of items) {
    if (item.date && isPastDay(item.date, now)) past.push(item)
    else upcoming.push(item)
  }
  const time = (item: T) => (item.date ? item.date.getTime() : Number.POSITIVE_INFINITY)
  upcoming.sort((a, b) => time(a) - time(b))
  past.sort((a, b) => time(b) - time(a))
  return { upcoming, past }
}

/** 出欠をまだ答えていないメンバー */
export function unansweredAttendance<T extends { id: string }>(members: T[], attendees: { user: { id: string } }[]): T[] {
  const answered = new Set(attendees.map((attendee) => attendee.user.id))
  return members.filter((member) => !answered.has(member.id))
}

/** 出欠を聞く予定か。始まった予定は聞かない（その日のうちは答えられる） */
export const asksAttendance = (item: Pick<ScheduleSummary, 'date'>, now: Date): boolean => item.date === null || !hasPassed(item.date, now)

/** 開催時刻を過ぎていて、まだ報告（下書きを含まない）が無い予定か */
export function isAwaitingReport(item: Pick<ScheduleSummary, 'date' | 'reportPostId'>, now: Date): boolean {
  return Boolean(item.date) && hasPassed(item.date!, now) && !item.reportPostId
}

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

/** 1曲の担当を読む。形の違うものは入れない */
export function parseParts(raw: unknown): SongPart[] {
  return (
    (Array.isArray(raw) ? raw : [])
      .filter((p): p is Record<string, unknown> => typeof p === 'object' && p !== null)
      // 一覧の楽器が名前（「ドラム」）で入っている担当は、キーにそろえる。そろえないと、同じ楽器の空きに入れず、「未定」が残る
      .map((p) => ({ instrument: KEY_OF_NAME.get(text(p.instrument)) ?? (text(p.instrument) || OTHER_INSTRUMENT), player: text(p.player), ...(p.slot === true && text(p.player) && { slot: true }) }))
  )
}

/** Event.songs（JSON 文字列）を読む。壊れていても画面を落とさない */
export function parseSongs(json: string | null | undefined): Song[] {
  if (!json) return []
  let raw: unknown
  try {
    raw = JSON.parse(json)
  } catch {
    return []
  }
  if (!Array.isArray(raw)) return []
  return raw
    .filter((s): s is Record<string, unknown> => typeof s === 'object' && s !== null)
    .map((s) => ({
      title: text(s.title),
      sheetUrl: text(s.sheetUrl),
      youtubeUrl: text(s.youtubeUrl),
      parts: parseParts(s.parts),
    }))
    .filter((s) => s.title || s.youtubeUrl || s.sheetUrl || s.parts.length > 0)
}

/** 課題曲のリンクの呼び名。オリジナル曲は、Google ドライブなどの音源を入れることがある */
export const songLinkLabel = (url: string): string => (/^https?:\/\/([\w-]+\.)?(youtube\.com|youtu\.be)\//i.test(url) ? 'YouTube' : '音源')

/** 場所の名前から Google マップの検索 URL を作る */
export function mapSearchUrl(location: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location)}`
}

type Place = { location: string | null; locationUrl: string | null }

/** 地図の URL が、場所の名前から自動で作ったものか（記号の書き方や前後の空白の違いは、同じとみなす） */
function hasAutomaticMap({ location, locationUrl }: Place): boolean {
  const name = location?.trim()
  return httpUrlOrNull(locationUrl ?? '') === (name ? httpUrlOrNull(mapSearchUrl(name)) : null)
}

/** 前の予定をもとに登録するときの、地図の URL。自動で作ったものは引き継がない（場所を変えて登録すると、前の場所を指したままになる） */
export function carriedMapUrl(base: Place): string {
  return hasAutomaticMap(base) ? '' : (base.locationUrl ?? '')
}

/** 場所の欄の値を確かめる */
export function parseLocation(value: unknown): string | null {
  const location = oneLine(value)
  if (location.length > 100) throw new ValidationError('場所は100文字以内で入力してください')
  return location || null
}

/**
 * 場所を書き換えたとき、地図の URL が前の場所のまま残らないようにする。
 * 前の URL が「場所の名前から自動で作ったもの」で、フォームでも触られていなければ、新しい場所で作り直す。
 * 自分で貼った URL（お店のページなど）は、そのまま残す。
 */
export function refreshMapUrl(next: Place, previous: Place): string | null {
  if (next.location === previous.location || next.locationUrl !== previous.locationUrl) return next.locationUrl
  if (!hasAutomaticMap(previous)) return next.locationUrl
  return next.location ? mapSearchUrl(next.location) : null
}

/** 地図の URL を確かめる。空なら、場所の名前から作る */
export function parseMapUrl(rawUrl: string, location: string | null): string | null {
  if (isTooLongUrl(rawUrl)) throw new ValidationError('地図の URL が長すぎます')
  const url = rawUrl ? httpUrlOrNull(rawUrl) : location ? mapSearchUrl(location) : null
  if (rawUrl && !url) throw new ValidationError('地図の URL は http:// か https:// で始まるものを入力してください')
  // 保存するのは、読み直したあとの形（日本語は1文字が9文字に伸びる）。伸びたあとの長さも見ないと、次に保存するときに断ることになる
  if (url && isTooLongUrl(url)) throw new ValidationError('地図の URL が長すぎます')
  return url
}

function httpUrlOrNull(value: string): string | null {
  if (!value || isTooLongUrl(value)) return null
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null
  } catch {
    return null
  }
}

// 内容の長さの上限。画面の欄は1万文字まで（改行は、送るときに2文字になる）。表示のたびに読むので、どこまでも長い文は受けない
const MAX_CONTENT = 20000

/** 作成・編集フォームの値を検証して、保存する形にする */
export function parseScheduleInput(raw: {
  kind: unknown
  title: unknown
  date: unknown
  /** 終わりの時刻（`17:00`）。無ければ空 */
  endTime?: unknown
  /** 懇親会のありなし（parseAfterParty が読む値） */
  afterParty?: unknown
  location: unknown
  locationUrl: unknown
  content: unknown
  songs?: unknown
}): ScheduleInput {
  if (!isScheduleKind(raw.kind)) throw new ValidationError('予定の種類が正しくありません')
  const title = oneLine(raw.title)
  if (!title) throw new ValidationError('タイトルを入力してください')
  if (title.length > 100) throw new ValidationError('タイトルは100文字以内で入力してください')
  const date = parseWallClock(text(raw.date))
  if (!date) throw new ValidationError('日時を入力してください')
  const endsAt = parseEndsAt(date, raw.endTime)
  const location = parseLocation(raw.location)
  const rawUrl = text(raw.locationUrl)
  const locationUrl = parseMapUrl(rawUrl, location)
  const read = raw.kind === 'event' ? parseSongs(typeof raw.songs === 'string' ? raw.songs : JSON.stringify(raw.songs ?? [])) : []
  const songs = read.map((song) => ({ ...song, parts: song.parts.map((part) => ({ ...part, instrument: songInstrument(part.instrument) })) }))
  for (const song of songs) {
    if (song.sheetUrl && !httpUrlOrNull(song.sheetUrl)) throw new ValidationError(`「${song.title || '課題曲'}」の楽譜の URL が正しくありません`)
    if (song.youtubeUrl && !httpUrlOrNull(song.youtubeUrl)) throw new ValidationError(`「${song.title || '課題曲'}」の YouTube の URL が正しくありません`)
  }
  const content = text(raw.content)
  if (content.length > MAX_CONTENT) throw new ValidationError('内容が長すぎます（2万文字まで）')
  return { kind: raw.kind, title, date, endsAt, afterParty: parseAfterParty(raw.afterParty), location, locationUrl, content: content || null, songs }
}

const compactUtc = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')

/** カレンダーに入れる、始まりと終わり。終わりの時刻が無い予定は、2時間とする */
function calendarSpan({ date, endsAt }: { date: Date; endsAt: Date | null }): { start: Date; end: Date } {
  const start = wallClockToInstant(date)
  return { start, end: endsAt ? wallClockToInstant(endsAt) : new Date(start.getTime() + 2 * 60 * 60 * 1000) }
}

/** Google カレンダーへ追加する URL */
export function googleCalendarUrl(item: { title: string; date: Date; endsAt: Date | null; location: string | null }, detailUrl: string): string {
  const { start, end } = calendarSpan(item)
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: item.title,
    dates: `${compactUtc(start)}/${compactUtc(end)}`,
    details: detailUrl,
  })
  if (item.location) params.set('location', item.location)
  return `https://calendar.google.com/calendar/render?${params.toString()}`
}

/**
 * iCalendar の値にする。改行は、CR だけ・CRLF も含めて「\\n」に直す
 * （CR を行の区切りと読むカレンダーアプリで、題名に混ぜた行が別の項目として読まれないようにする）。
 */
const icsEscape = (value: string) =>
  value
    .replace(/\\/g, '\\\\')
    .replace(/\r\n?|\n/g, '\\n')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/([,;])/g, '\\$1')

type CalendarItem = { id: string; title: string; date: Date; endsAt: Date | null; location: string | null }

/** 予定1件分の行 */
function eventLines(item: CalendarItem, detailUrl: string, stamp: Date): string[] {
  const { start, end } = calendarSpan(item)
  return [
    'BEGIN:VEVENT',
    `UID:${item.id}@bold-keion`,
    `DTSTAMP:${compactUtc(stamp)}`,
    `DTSTART:${compactUtc(start)}`,
    `DTEND:${compactUtc(end)}`,
    `SUMMARY:${icsEscape(item.title)}`,
    ...(item.location ? [`LOCATION:${icsEscape(item.location)}`] : []),
    `URL:${detailUrl}`,
    'END:VEVENT',
  ]
}

const calendarFile = (lines: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//BOLD Keion//Member Site//JA', ...lines, 'END:VCALENDAR', ''].join('\r\n')

/** 端末のカレンダーに取り込めるファイル（iCalendar）の中身 */
export function buildIcs(item: CalendarItem, detailUrl: string, now: Date): string {
  return calendarFile(eventLines(item, detailUrl, now))
}

/** カレンダーアプリが定期的に読みに来る、予定全部の中身。題名・日時・場所と予定のページの URL のほかは載せない（ログインなしで読めるため） */
export function buildCalendarFeed(items: (CalendarItem & { detailUrl: string; updatedAt: Date })[]): string {
  return calendarFile([
    'METHOD:PUBLISH',
    'NAME:BOLD 軽音',
    'X-WR-CALNAME:BOLD 軽音',
    'X-WR-TIMEZONE:Asia/Tokyo',
    // 1時間ごとに読みに来てもらう印。従うかどうかは、カレンダーアプリが決める
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
    ...items.flatMap((item) => eventLines(item, item.detailUrl, item.updatedAt)),
  ])
}

/** 部のチャットなどに貼る案内文 */
export function buildScheduleCopyText(
  item: { kind: ScheduleKind; title: string; date: Date | null; endsAt: Date | null; afterParty: boolean | null; location: string | null; locationUrl: string | null; content: string | null; songs: Song[] },
  detailUrl: string
): string {
  const lines: string[] = [`【${item.title}】`, '']
  if (item.date) lines.push(`■ 日時: ${formatPeriod(item.date, item.endsAt)}`)
  if (item.location) lines.push(`■ 場所: ${item.location}`)
  if (item.locationUrl) lines.push(`■ 地図: ${item.locationUrl}`)
  if (item.afterParty !== null) lines.push(`■ 懇親会: ${afterPartyLabel(item.afterParty)}`)
  if (item.content) lines.push('', '■ 内容', item.content)
  item.songs.forEach((song, index) => {
    lines.push('', `■ 課題曲${index + 1}: ${song.title || '（曲名なし）'}`)
    const parts = song.parts.filter((p) => p.player).map(partText)
    if (parts.length) lines.push(`  担当: ${parts.join(' / ')}`)
    if (song.sheetUrl) lines.push(`  楽譜: ${song.sheetUrl}`)
    if (song.youtubeUrl) lines.push(`  ${songLinkLabel(song.youtubeUrl)}: ${song.youtubeUrl}`)
  })
  lines.push('', '出欠はこちらから', detailUrl)
  return lines.join('\n')
}
