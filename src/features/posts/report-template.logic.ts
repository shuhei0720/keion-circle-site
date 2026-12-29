// 活動報告の本文のひな形（純粋関数）。予定から書く画面・新しく書く画面・「AIに頼む」で、同じ形にする。
import { cutText } from '@/lib/text'
import { formatWallClock } from '@/lib/wallclock'
import { displayName } from '@/features/members/members.types'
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
}

export const EMPTY_REPORT: ReportParts = { kind: null, date: '', place: '', people: [], songs: [], story: '' }

/** 本文の区切り線。幅の狭いスマホ（360px）の入力欄でも、1行に収まる長さ */
const RULE = '━'.repeat(16)
/** 前からの報告の線は、長さが違う */
const isRule = (text: string) => /^━{3,}$/.test(text)
const DATE = '📅 日時'
const PLACE = '📍 場所'
const PEOPLE = '👥 参加メンバー'
const STORY = '📝 当日の様子'
const SONGS = '🎵 曲'
const SONGS_OF: Record<ScheduleKind, string> = { activity: '🎵 練習した曲', event: '🎵 演奏した曲' }
const HEADINGS = new Set([DATE, PLACE, PEOPLE, STORY, SONGS, ...Object.values(SONGS_OF)])
const BETWEEN_PEOPLE = ' / '

/** 曲の行。担当は、曲名の下に並べる */
const songLines = (songs: ReportSong[]): string[] =>
  songs.flatMap(({ title, parts = [] }, index) => {
    const players = parts.filter(({ player }) => player).map(partText)
    return [`${index + 1}. ${title}`, ...(players.length > 0 ? [`   ${players.join(' / ')}`] : [])]
  })

export function reportTemplate({ kind, date, place, people, songs, story }: ReportParts): string {
  const section = (heading: string, lines: string[]) => [heading, ...(lines.length > 0 ? lines.map((line) => `  ${line}`) : ['']), '']
  return [
    ...section(DATE, date ? [date] : []),
    ...section(PLACE, place ? [place] : []),
    ...section(PEOPLE, people.length > 0 ? [people.join(BETWEEN_PEOPLE)] : []),
    ...section(kind ? SONGS_OF[kind] : SONGS, songLines(songs)),
    ...[RULE, STORY, '', story],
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
  const dated = [...title.normalize('NFKC').matchAll(/(\d+)\s*[月/]/g)].some(([, month]) => day.startsWith(`${Number(month)}月`))
  return {
    title: cutText(`${day && !dated ? `${day} ` : ''}${title}${title.includes('活動報告') ? '' : ' 活動報告'}`, 100),
    parts: { kind, date: date ? formatWallClock(date, 'full') : '', place: schedule.location ?? '', people: going.map((a) => displayName(a.user)), songs: schedule.songs.filter((song) => song.title), story: '' },
    participantIds: going.map((a) => a.user.id),
  }
}

/** 書いた人が自分で付けた見出し（「🍻 打ち上げ」）の書き出し */
const MARKED = /^[\p{Extended_Pictographic}♪■●◆▼【]/u
const isTemplateLine = (text: string) => isRule(text) || HEADINGS.has(text)

/**
 * ひな形の見出しか区切り線で、中身が無いか
 * @param next 下にある、空でない行。無ければ null
 * @param after そのまた下の、空でない行。無ければ null
 * @param gap すぐ下に空いた行があるか
 */
function isEmptyHeading(text: string, next: string | null, after: string | null, gap: boolean): boolean {
  if (!isTemplateLine(text)) return false
  if (next === null) return true
  if (isRule(text)) return isRule(next)
  if (HEADINGS.has(next)) return true
  // すぐ下の線は、見出しの飾りとみる
  if (isRule(next)) return text !== STORY || gap
  // 空いた行をはさんで、中身のある別の見出しが来ている。「当日の様子」の下は小見出しかもしれず、記号で始まる行が続くのは曲や人の並びなので、残す
  return text !== STORY && gap && MARKED.test(next) && after !== null && !isTemplateLine(after) && !MARKED.test(after)
}

/** 何も書かれていない見出しを消す。ひな形の見出しと区切り線だけが対象で、書いた人が自分で付けた見出しは残す */
export function dropEmptyHeadings(content: string): string {
  const kept: string[] = []
  /** 残した行のうち、空でない行。下から順に入る */
  const filled: string[] = []
  for (const line of content.split('\n').reverse()) {
    const text = line.trim()
    if (isEmptyHeading(text, filled.at(-1) ?? null, filled.at(-2) ?? null, !kept.at(-1)?.trim())) {
      // 下の空いた行も一緒に消す
      while (kept.length > 0 && !kept[kept.length - 1].trim()) kept.pop()
      continue
    }
    kept.push(line)
    if (text) filled.push(text)
  }
  return kept.reverse().join('\n').trim()
}

/** 見出しごとに分ける。確かめるときに、短い表で見せるため。見出しの無い文は「本文」にする */
export function reportRows(content: string): { label: string; value: string }[] {
  const rows: { label: string; lines: string[] }[] = [{ label: '本文', lines: [] }]
  for (const line of content.replace(new RegExp(`^━{3,}\n(?=${STORY}$)`, 'm'), '').split('\n')) {
    if (HEADINGS.has(line.trim())) rows.push({ label: line.trim().replace(/^\S+ /, ''), lines: [] })
    else rows[rows.length - 1].lines.push(line.replace(/^ {2}/, ''))
  }
  const filled = rows.map(({ label, lines }) => ({ label, value: lines.join('\n').trim() })).filter(({ value }) => value)
  return filled.length > 0 ? filled : [{ label: '本文', value: '（なし）' }]
}

/** 名前を1つだけ抜く。無ければ false（同じ名前の人がいることがある） */
function takeName(names: string[], name: string): boolean {
  const at = names.indexOf(name)
  if (at >= 0) names.splice(at, 1)
  return at >= 0
}

/** 手で書いた名前の中に、この人の名前が別の書き方で入っているか（「けんた・さくら」「けんたさん」「けんた(Gt)」）。「けんたの友だち」は別の人 */
function mentions(written: string, name: string): boolean {
  const at = written.indexOf(name)
  return at >= 0 && /(^|[・,/／＆\s])$/.test(written.slice(0, at)) && /^([・,/／＆\s(（]|さん|くん|ちゃん|君|先輩|$)/.test(written.slice(at + name.length))
}

/**
 * 参加メンバーを選び直したとき、本文の「参加メンバー」の名前も合わせる。手で足した人（サイトに登録していない人など）は残す。
 * 書き方を変えてある（選んでいた人がそろっていない・選んだ人が別の書き方で入っている・読点で区切ってある・何行もある）ときは、null を返す（本文に触らない）
 */
export function replacePeople(content: string, before: string[], after: string[]): string | null {
  const lines = content.split('\n')
  const at = lines.findIndex((line) => line.trim() === PEOPLE) + 1
  const line = lines[at]?.trim() ?? ''
  const below = lines[at + 1]?.trim() ?? ''
  if (at === 0 || /[、，]/.test(line) || isTemplateLine(line) || (below && !isTemplateLine(below))) return null
  const names = line ? line.split(BETWEEN_PEOPLE).map((name) => name.trim()) : []
  /** 手で足した名前 */
  const own = [...names]
  if (!before.every((name) => takeName(own, name))) return null
  const added = [...after]
  const removed = before.filter((name) => !takeName(added, name))
  if (added.some((name) => own.some((written) => written !== name && mentions(written, name)))) return null
  if (added.length === 0 && removed.length === 0) return content
  for (const name of removed) takeName(names, name)
  names.push(...added.filter((name) => !takeName(own, name)))
  lines[at] = names.length > 0 ? `  ${names.join(BETWEEN_PEOPLE)}` : ''
  return lines.join('\n')
}
