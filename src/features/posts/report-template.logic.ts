// 活動報告の本文のひな形（純粋関数）。予定から書く画面・新しく書く画面・「AIに頼む」で、同じ形にする。
import { cutText, evenWidth } from '@/lib/text'
import { formatPeriod, formatWallClock } from '@/lib/wallclock'
import { displayName, tightName } from '@/features/members/members.types'
import { partText } from '@/features/schedule/schedule.logic'
import type { ScheduleDetail, ScheduleKind } from '@/features/schedule/schedule.types'

type ReportSong = { title: string; parts?: ScheduleDetail['songs'][number]['parts'] }

/** ひな形に入れる内容。無いものは、見出しだけになる */
export type ReportParts = {
  /** もとの予定の種類。予定が無ければ null */
  kind: ScheduleKind | null
  date: string
  place: string
  people: string[]
  /** 担当は、分かっているときだけ */
  songs: ReportSong[]
  story: string
  next: string
}

export const EMPTY_REPORT: ReportParts = { kind: null, date: '', place: '', people: [], songs: [], story: '', next: '' }

const DATE = '📅 日時'
const PLACE = '📍 場所'
const PEOPLE = '👥 参加メンバー'
const STORY = '📝 当日の様子'
const NEXT = '💭 次回に向けて'
const SONGS = '🎵 曲'
const SONGS_OF: Record<ScheduleKind, string> = { activity: '🎵 練習した曲', event: '🎵 演奏した曲' }
const SONG_HEADINGS = new Set([SONGS, ...Object.values(SONGS_OF)])
const HEADINGS = new Set([DATE, PLACE, PEOPLE, STORY, NEXT, ...SONG_HEADINGS])
/** 日時と場所は、見出しと中身を1行に書く。空白の並びは読み切ってから先へ進む（`(?!\\s)`。無いと、空白が何万個も続く行で、長さの2乗の時間がかかる） */
const INLINE = new RegExp(`^(${DATE}|${PLACE})\\s*[:：]\\s*(?!\\s)(.*)$`, 'u')
/** 人と人の間。名前の中の空きと見分けがつくように、全角で空ける */
const GAP = '\u3000'
/** スマホ（幅 360px）の本文の欄で、1行に入る文字の幅。全角1文字が1 */
const LINE_WIDTH = 18
const INDENT = '  '

const charWidth = (char: string) => (/\uFE0F/.test(char) ? 0 : /\p{Extended_Pictographic}/u.test(char) ? 1.25 : /[ \u00a0]/.test(char) ? 0.3 : char < '\u0080' ? 0.55 : 1)
const textWidth = (text: string) => [...text].reduce((sum, char) => sum + charWidth(char), 0)

/** スマホの本文の欄で、何行になるか */
export const screenLines = (content: string): number => content.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(textWidth(line) / LINE_WIDTH)), 0)

/** 人を横に並べる。名前の途中で折り返さないように、入りきらない人から次の行にする */
function nameLines(names: string[]): string[] {
  const lines: string[] = []
  for (const name of names) {
    const joined = lines.length > 0 ? `${lines[lines.length - 1]}${GAP}${name}` : ''
    if (joined && textWidth(joined) <= LINE_WIDTH) lines[lines.length - 1] = joined
    else lines.push(`${INDENT}${name}`)
  }
  return lines
}

/** ひな形の見出しの行を、見出しと、同じ行に書いた中身に分ける。見出しでなければ null */
function readHeading(text: string): { heading: string; value: string } | null {
  if (HEADINGS.has(text)) return { heading: text, value: '' }
  const inline = INLINE.exec(text)
  return inline && { heading: inline[1], value: inline[2] }
}

/** 曲の行。担当は、曲名の下に並べる */
const songLines = (songs: ReportSong[]): string[] =>
  songs.flatMap(({ title, parts = [] }, index) => {
    const players = parts.filter(({ player }) => player).map(({ instrument, player }) => partText({ instrument, player: tightName(player) }))
    return [`${index + 1}. ${title}`, ...nameLines(players)]
  })

export function reportTemplate({ kind, date, place, people, songs, story, next }: ReportParts): string {
  const section = (heading: string, lines: string[]) => [heading, ...(lines.length > 0 ? lines : [''])]
  // 縦に長くならないように、空いた行は「当日の様子」と「次回に向けて」の上だけにする
  return [
    ...[`${DATE}: ${date}`, `${PLACE}: ${place}`],
    ...section(PEOPLE, nameLines(people.map(tightName))),
    ...section(kind ? SONGS_OF[kind] : SONGS, songLines(songs)),
    ...['', STORY, story],
    ...['', NEXT, next],
  ].join('\n')
}

/**
 * 開催した予定から、活動報告の下書きを組み立てる。予定の内容（集合時間や持ち物など、開催前の案内）は入れない。
 * 練習で合わせた曲は、予定からは分からないので空にする
 */
export function buildReportDraft(schedule: ScheduleDetail): { title: string; parts: ReportParts; participantIds: string[] } {
  const { kind, title, date } = schedule
  const going = schedule.attendees.filter((a) => a.status === 'yes')
  // 予定の題名に、その月（「12月練習」「12/23 練習」）や「活動報告」が入っていれば、重ねて書かない
  const day = date ? formatWallClock(date, 'shortDate').replace(/\(.\)$/, '') : ''
  const dated = [...evenWidth(title).matchAll(/(\d+)\s*[月/]/g)].some(([, month]) => day.startsWith(`${Number(month)}月`))
  return {
    title: cutText(`${day && !dated ? `${day} ` : ''}${title}${title.includes('活動報告') ? '' : ' 活動報告'}`, 100),
    parts: { kind, date: date ? formatPeriod(date, schedule.endsAt) : '', place: schedule.location ?? '', people: going.map((a) => displayName(a.user)), songs: schedule.songs.filter((song) => song.title), story: '', next: '' },
    participantIds: going.map((a) => a.user.id),
  }
}

/** 書いた人が自分で付けた見出し（「🍻 打ち上げ」）の書き出し */
const MARKED = /^[\p{Extended_Pictographic}♪■●◆▼【]/u

/**
 * ひな形の見出しで、中身が無いか
 * @param next 下にある、空でない行。無ければ null
 * @param after そのまた下の、空でない行。無ければ null
 * @param gap すぐ下に空いた行があるか
 */
function isEmptyHeading(text: string, next: string | null, after: string | null, gap: boolean): boolean {
  const own = readHeading(text)
  if (!own || own.value) return false
  /** 自由に書く見出しの下には、小見出しや、次の予定の「📅 日時: …」が来ることがある（中身の無い日時・場所は、先に消えている） */
  const isFree = text === STORY || text === NEXT
  if (next === null) return true
  const below = readHeading(next)
  if (below) return !(isFree && (below.heading === DATE || below.heading === PLACE))
  // 空いた行をはさんで、中身のある別の見出しが来ている。記号で始まる行が続くのは曲や人の並びなので、残す
  return !isFree && gap && MARKED.test(next) && after !== null && !readHeading(after) && !MARKED.test(after)
}

/** 何も書かれていない見出しを消す。ひな形の見出しだけが対象で、書いた人が自分で付けた見出しは残す */
export function dropEmptyHeadings(content: string): string {
  const kept: string[] = []
  /** 残した行のうち、空でない行。下から順に入る */
  const filled: string[] = []
  let dropped = false
  /** 見出しを消したあと、まだ中身のある行が来ていない */
  let near = false
  for (const line of content.split('\n').reverse()) {
    const text = line.trim()
    // 前の報告では、見出しのすぐ上に区切り線がある。見出しを消したら、一緒に消す
    dropped = (dropped && /^━{3,}$/.test(text)) || isEmptyHeading(text, filled.at(-1) ?? null, filled.at(-2) ?? null, !kept.at(-1)?.trim())
    if (dropped) {
      // 見出しのすぐ下の、書かなかった行も一緒に消す
      if (HEADINGS.has(text) && kept.at(-1)?.trim() === '') kept.pop()
      near = true
      continue
    }
    if (text) {
      // 消した見出しの上と下の、空いた行が続かないようにする
      while (near && kept.at(-1)?.trim() === '' && kept.at(-2)?.trim() === '') kept.pop()
      near = false
      filled.push(text)
    }
    kept.push(line)
  }
  return kept.reverse().join('\n').trim()
}

/** 見出しごとに分ける。確かめるときに、短い表で見せるため。見出しの無い文は「本文」にする。names は、名前の途中で折り返さない行 */
export function reportRows(content: string): { label: string; value: string; names?: true }[] {
  const rows: { heading: string; lines: string[] }[] = [{ heading: '', lines: [] }]
  for (const line of content.split('\n')) {
    const own = readHeading(line.trim())
    if (own) rows.push({ heading: own.heading, lines: [own.value] })
    else rows[rows.length - 1].lines.push(line)
  }
  const filled = rows.flatMap(({ heading, lines }) => {
    const value = heading === PEOPLE ? splitNames(lines).join('、') : lines.join('\n').trim()
    const names = heading === PEOPLE || SONG_HEADINGS.has(heading)
    return value ? [{ label: heading.replace(/^\S+ /, '') || '本文', value, ...(names && { names }) }] : []
  })
  return filled.length > 0 ? filled : [{ label: '本文', value: '（なし）' }]
}

const splitNames = (lines: string[]): string[] =>
  lines
    .join(GAP)
    .split(GAP)
    .map((name) => name.trim())
    .filter(Boolean)

/** 名前を1つだけ抜く。無ければ false（同じ名前の人がいることがある） */
function takeName(names: string[], name: string): boolean {
  const at = names.findIndex((own) => tightName(own) === name)
  if (at >= 0) names.splice(at, 1)
  return at >= 0
}

/** 手で書いた名前の中に、この人の名前が別の書き方で入っているか（「けんた・さくら」「けんたさん」「けんた(Gt)」）。「けんたの友だち」は別の人 */
const mentions = (written: string, name: string): boolean =>
  [written, tightName(written)].some((text) => {
    const at = text.indexOf(name)
    return at >= 0 && /(^|[・,/／＆\s])$/.test(text.slice(0, at)) && /^([・,/／＆\s(（]|さん|くん|ちゃん|君|先輩|$)/.test(text.slice(at + name.length))
  })

/** 前の人への補足（「（途中から）」）。「（見学）西村」は、別の人 */
const NOTE = /^[(（][^()（）]*[)）]$/

/** 手で「佐藤　健」のように全角で空けて書いた名前は、2つに分かれて読まれる。知っている人の名前になるなら、1つに戻す */
function joinSplitNames(names: string[], known: Set<string>): string[] {
  const joined: string[] = []
  for (const name of names) {
    const last = joined[joined.length - 1]
    const whole = tightName(`${last} ${name}`)
    if (last !== undefined && known.has(whole)) joined[joined.length - 1] = whole
    else joined.push(name)
  }
  return joined
}

/** 本文の「参加メンバー」の、名前の行の場所。ひな形と違う書き方（読点や「 / 」で区切る・字下げの無い行が続く）なら null */
function findNames(lines: string[]): { at: number; count: number; names: string[] } | null {
  const at = lines.findIndex((line) => line.trim() === PEOPLE) + 1
  if (at === 0) return null
  const below = lines.slice(at)
  const end = below.findIndex((line) => !line.trim() || readHeading(line.trim()))
  const own = end < 0 ? below : below.slice(0, end)
  if (own.length > 0) return own.slice(1).every((line) => line.startsWith(INDENT)) && !own.some((line) => /[、，]| \/ /.test(line)) ? { at, count: own.length, names: splitNames(own) } : null
  // 名前がまだ無い。空いた行の下に、見出しではない文が来ていれば、そこに書いてあるとみる
  const next = below.find((line) => line.trim())?.trim()
  return next && !readHeading(next) ? null : { at, count: below[0]?.trim() === '' ? 1 : 0, names: [] }
}

/** 本文の「参加メンバー」に、選んだ人が全員書いてあるか。書いてあれば、ページの下に同じ名前をもう一度並べない */
export function listsAllPeople(content: string, people: string[]): boolean {
  const found = findNames(content.split('\n'))
  if (!found || people.length === 0) return false
  const names = people.map(tightName)
  const written = [...joinSplitNames(found.names, new Set(names))]
  return names.every((name) => takeName(written, name))
}

/**
 * 参加メンバーを選び直したとき、本文の「参加メンバー」の名前も合わせる。手で足した人（サイトに登録していない人など）は残す。
 * 書き方を変えてある（選んでいた人がそろっていない・選んだ人が別の書き方で入っている・外す人に補足が付いている・読点で区切ってある）ときは、null を返す（本文に触らない）
 */
export function replacePeople(content: string, before: string[], after: string[]): string | null {
  const lines = content.split('\n')
  const found = findNames(lines)
  if (!found) return null
  const old = before.map(tightName)
  const names = joinSplitNames(found.names, new Set([...before, ...after].map(tightName)))
  /** 手で足した名前 */
  const own = [...names]
  if (!old.every((name) => takeName(own, name))) return null
  const added = after.map(tightName)
  const removed = old.filter((name) => !takeName(added, name))
  // 「佐藤　健さん」のように、2つに分かれた名前にまたがるものも見る。次が本人の名前そのものなら、書いてあるとおりに読める
  const isWritten = (name: string) =>
    own.some((written, i) => {
      const next = own[i + 1] ?? ''
      return tightName(written) !== name && (mentions(written, name) || (tightName(next) !== name && mentions(`${written} ${next}`, name)))
    })
  if (added.some(isWritten)) return null
  if (added.length === 0 && removed.length === 0) return content
  // 外す人に補足が付いている。名前だけ消すと、前の人の補足に読める
  if (names.some((name, i) => removed.includes(tightName(name)) && NOTE.test(names[i + 1] ?? ''))) return null
  // 手で足した人（見学の人など）より前、選んであった人のすぐ後ろに入れる。その人の「（途中から）」は飛び越す。場所が分かるように、外す人は後で消す
  const last = names.findLastIndex((name) => old.includes(tightName(name)))
  const place = names.findIndex((name, i) => i > last && !NOTE.test(name))
  names.splice(last < 0 || place < 0 ? names.length : place, 0, ...added.filter((name) => !takeName(own, name)))
  for (const name of removed) takeName(names, name)
  lines.splice(found.at, found.count, ...(names.length > 0 ? nameLines(names) : ['']))
  return lines.join('\n')
}

/** 比べる単位に分ける。「参加メンバー」のすぐ下の名前は1人ずつ（見出しは入れない。消えたことは名前で分かる）、ほかは1行ずつ。空いた行と区切り線は入れない */
function pieces(content: string): string[] {
  const lines = content.split('\n').map((line) => line.trim())
  const at = lines.indexOf(PEOPLE) + 1
  const found = at === 0 ? 0 : lines.findIndex((line, i) => i >= at && (!line || readHeading(line)))
  const end = found < 0 ? lines.length : found
  const names = lines.slice(at, end).flatMap((line) => line.split(/[\u3000、，]| \/ /).map((name) => name.trim()))
  return [...lines.slice(0, Math.max(at - 1, 0)), ...names, ...lines.slice(end)].filter((line) => line && !/^━+$/.test(line))
}

/**
 * 下書きにあって、公開する本文には無い行（参加メンバーは、名前）。公開のときに落ちる空の見出しと、区切り線は数えない。
 * 空白の入れ方・行の頭の番号（「1. 」）だけが違う行と、並べ直しただけの名前は、残っているとみる。同じ文が2回あれば、2回とも残っているかを見る
 */
export function lostLines(draft: string, published: string): string[] {
  const squeeze = (text: string) => text.replace(/^\d+\.\s+/, '').replace(/\s+/g, '')
  /** 公開する本文に、その行があと何回あるか */
  const left = new Map<string, number>()
  for (const piece of pieces(published).map(squeeze)) left.set(piece, (left.get(piece) ?? 0) + 1)
  return pieces(dropEmptyHeadings(draft)).filter((piece) => {
    const count = left.get(squeeze(piece)) ?? 0
    left.set(squeeze(piece), count - 1)
    return count <= 0
  })
}
