// ライブの課題曲に曲や担当を足すとき・編集画面の入力に、開いたあとの担当の出入りを重ねるとき・演奏した曲をまとめるときの決まり（純粋関数）。
import { OutdatedScreenError, ValidationError } from '@/lib/errors'
import { evenWidth, searchText, searchWords } from '@/lib/text'
import type { PersonRef } from '@/features/members/members.types'
import { instrumentName, parseParts, songInstrument } from './schedule.logic'
import type { AddedSong, EventWithSongs, OwnSongs, PlayedSong, Song, SongPart, SongRef } from './schedule.types'

const MAX_PARTS = 30

/** 担当を足すときに、はじめから選んでおく楽器。よくあるバンドの編成のうち、まだ無いもの */
export function nextInstrument(parts: { instrument: string }[]): string {
  return ['vocal', 'lead_guitar', 'backing_guitar', 'bass', 'drums', 'keyboard'].find((key) => !parts.some((part) => part.instrument === key)) ?? 'other'
}

/**
 * 担当の行を見分ける番号（入力欄の並びの key）を、行の数に合わせる。担当には ID が無いので、画面の側で持つ。
 * 増えた分は、うしろに、まだ無い番号を足す。減っていたら、前から残す。数が合っていれば、渡した配列をそのまま返す
 */
export function partRowKeys(keys: number[], count: number): number[] {
  if (keys.length === count) return keys
  if (keys.length > count) return keys.slice(0, count)
  const next = Math.max(-1, ...keys) + 1
  return [...keys, ...Array.from({ length: count - keys.length }, (_, i) => next + i)]
}

/** 担当を、ほかの曲や新しいライブへ写す。空きに入った印は写さない（写した先では、空きを作っていない） */
export const copiedParts = (parts: SongPart[]): SongPart[] => parts.map(({ instrument, player }) => ({ instrument, player }))

/** 空いている担当を、名前で埋める。空きだったことを残し、外れたときに戻せるようにする */
const fillVacant = (parts: SongPart[], index: number, { instrument, player }: SongPart): SongPart[] => parts.with(index, { instrument, player, slot: true })

/** 担当から1人を外す。空いている担当に入った人なら、空きに戻す */
const emptied = ({ instrument, slot }: SongPart): SongPart[] => (slot ? [{ instrument, player: '' }] : [])

/** 担当を足す。もう入っている担当は増やさず、名前の入っていない同じ楽器の担当があれば、そこに入れる */
function fillParts(current: SongPart[], added: SongPart[]): SongPart[] {
  let parts = [...current]
  for (const part of added) {
    if (parts.some((p) => p.instrument === part.instrument && p.player === part.player)) continue
    const vacant = parts.findIndex((p) => p.instrument === part.instrument && !p.player)
    if (vacant === -1) parts.push(...copiedParts([part]))
    else parts = fillVacant(parts, vacant, part)
  }
  return parts
}

/** もとの曲の空いている所だけを埋める。人が直した内容は、上書きしない */
function fillSong(song: Song, added: Song): Song {
  return { ...song, title: added.title, youtubeUrl: song.youtubeUrl || added.youtubeUrl, parts: fillParts(song.parts, added.parts) }
}

/**
 * いまの課題曲のうしろに足す。もうある曲は増やさず、無かった動画と担当だけを足す。
 * 同じ曲とみなすのは、題名が同じとき。アーティストの無い題名（bareTitle）だけの曲も、当てはまるのが1曲ずつで、動画が違わなければ同じ曲とみなす。
 * 別の曲とまとめると、曲が消えたり、担当が別の曲に付いたりするので、迷うときは別の曲として足す
 */
export function mergeSongs(songs: Song[], added: AddedSong[]): Song[] {
  const merged = [...songs]
  const only = (matches: (song: Song) => boolean) => {
    const index = songs.findIndex(matches)
    return index !== -1 && index === songs.findLastIndex(matches) ? index : -1
  }
  for (const { bareTitle, ...song } of added) {
    const bareIsClear = !added.some((other) => other.title !== song.title && (other.title === bareTitle || other.bareTitle === bareTitle))
    let index = songs.findIndex((other) => other.title === song.title)
    if (index === -1 && bareIsClear) index = only((other) => other.title === bareTitle && (!other.youtubeUrl || !song.youtubeUrl || other.youtubeUrl === song.youtubeUrl))
    if (index === -1) merged.push(song)
    else merged[index] = fillSong(merged[index], song)
  }
  return merged
}

/** 担当を変える曲を探す。課題曲には ID が無いので、順番と題名の両方が、画面を開いたときと同じものだけを使う */
function songAt(songs: Song[], ref: SongRef): Song {
  if (ref?.index === -1) throw new ValidationError('曲を選んでください')
  // 1曲も無いと、画面を新しくしたときに、欄が断った理由ごと消える
  if (songs.length === 0) throw new ValidationError('課題曲が消されています。ページを読み込み直してください')
  // 番号と題名は、利用者が書き換えて送れる。数字でないものを、配列の名前（length など）として読まない
  const song = Number.isInteger(ref?.index) ? songs[ref.index] : undefined
  if (!song || song.title !== ref.title) throw new OutdatedScreenError('課題曲が変わっています。曲を選び直してください')
  return song
}

/** 自分の担当を見分ける印。「入りました」の知らせを、外れたあとも出したままにしないために使う */
export const ownPartKey = ({ index, title }: SongRef, instrument: string) => `${index}:${instrument}:${title}`

/** 担当に入れる。名前の入っていない同じ楽器の担当があれば、そこに入れる */
export function joinPart(songs: Song[], ref: SongRef, instrument: string, player: string): Song[] {
  const { parts } = songAt(songs, ref)
  if (parts.some((part) => part.instrument === instrument && part.player === player)) throw new OutdatedScreenError('もう担当に入っています')
  const vacant = parts.findIndex((part) => part.instrument === instrument && !part.player)
  if (vacant === -1 && parts.length >= MAX_PARTS) throw new ValidationError(`担当は1曲に${MAX_PARTS}人までです`)
  const next = vacant === -1 ? [...parts, { instrument, player }] : fillVacant(parts, vacant, { instrument, player })
  return songs.map((song, index) => (index === ref.index ? { ...song, parts: next } : song))
}

/** 担当から外す。空いている担当に入った人なら、空きに戻す */
export function leavePart(songs: Song[], ref: SongRef, instrument: string, player: string): Song[] {
  const { parts } = songAt(songs, ref)
  const isOwn = (part: SongPart) => part.instrument === instrument && part.player === player
  if (!parts.some(isOwn)) throw new ValidationError('この担当は外れています')
  const next = parts.flatMap((part) => (isOwn(part) ? emptied(part) : [part]))
  return songs.map((song, index) => (index === ref.index ? { ...song, parts: next } : song))
}

/** 同じ曲かどうかを見比べる形。全角と半角、大文字と小文字、空白の違いを無視する（ひらがなとカタカナは、別の曲のことがあるので区別する） */
const plain = (text: string) => evenWidth(text).toLowerCase().replace(/\s+/g, '')

/**
 * 担当の名前を変える（メンバーが名前を変えたとき）。空白や全角・半角だけが違う担当も、その人のものとして変える。当てはまる担当が無ければ null。
 * 同じ曲の同じ楽器に、新しい名前が2つ並ばないようにする（もう入っていれば、前の名前のほうを外す）
 */
export function renamePlayer(songs: Song[], from: string, to: string): Song[] | null {
  const isOld = ({ player }: SongPart) => player !== to && plain(player) === plain(from)
  if (!songs.some(({ parts }) => parts.some(isOld))) return null
  return songs.map((song) => {
    const joined = new Set(song.parts.filter(({ player }) => player === to).map(({ instrument }) => instrument))
    const parts = song.parts.flatMap((part) => {
      if (!isOld(part)) return [part]
      if (joined.has(part.instrument)) return emptied(part)
      joined.add(part.instrument)
      return [{ ...part, player: to }]
    })
    return { ...song, parts }
  })
}

/**
 * 演奏した曲を、曲ごとにまとめる。新しく演奏した順に並べる。題名の無い曲はとばす。
 * @param events 新しい順のライブ
 */
export function groupPlayedSongs(events: EventWithSongs[]): PlayedSong[] {
  const songs = new Map<string, PlayedSong>()
  for (const { songs: played, ...event } of events) {
    for (const song of played) {
      if (!song.title) continue
      const parts = song.parts.filter((part) => part.player)
      const known = songs.get(plain(song.title))
      if (known) {
        known.youtubeUrl ||= song.youtubeUrl
        known.times.push({ event, parts })
      } else {
        songs.set(plain(song.title), { title: song.title, youtubeUrl: song.youtubeUrl, times: [{ event, parts }] })
      }
    }
  }
  return [...songs.values()]
}

/** 担当に選べる名前。担当は名前で見分けるので、名前が未設定の人は選べない。同じ名前は1つにする */
export const playerNames = (members: PersonRef[]): string[] => [...new Set(members.flatMap(({ name }) => (name?.trim() ? [name.trim()] : [])))]

/** 同じ曲名か。書き方の違い（全角と半角、大文字と小文字、空白）は無視する */
export const isSameSong = (a: string, b: string) => plain(a) === plain(b)

/** 編集画面を開いたときの、その曲の順番・課題曲の数・担当。そのあとにメンバーが入った・外れた担当を見分けるために使う */
export type OpenedSong = { index: number; total: number; parts: SongPart[] }

/** 編集画面の、課題曲の1行 */
export type SongRow = Song & {
  key: number
  /** 画面を開いたときの題名。足した行には無い */
  was?: string
  /** 足した行には無い */
  opened?: OpenedSong
  /** 題名を直しても、動画に付いた曲はそのままにする */
  keepsVideos?: boolean
}

const hasTexts = (value: unknown, names: string[]) => typeof value === 'object' && value !== null && names.every((name) => typeof (value as Record<string, unknown>)[name] === 'string')
const isParts = (value: unknown): value is SongPart[] => Array.isArray(value) && value.every((part) => hasTexts(part, ['instrument', 'player']))
/** 端末から読んだ担当から、知っている項目だけを取り出す */
const knownParts = (parts: SongPart[]): SongPart[] => parts.map(({ instrument, player, slot }) => ({ instrument, player, ...(slot === true && { slot }) }))

/** 行に付いた opened を読む。無いか、形が違えば null */
function readOpened(row: unknown): OpenedSong | null {
  const opened: unknown = typeof row === 'object' && row !== null ? (row as { opened?: unknown }).opened : null
  if (typeof opened !== 'object' || opened === null) return null
  const { index, total, parts } = opened as { index?: unknown; total?: unknown; parts?: unknown }
  const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value)
  return isCount(index) && isCount(total) && isParts(parts) ? { index, total, parts: knownParts(parts) } : null
}

/** 端末から読んだ、入力の途中の課題曲を確かめる。形が違えば null */
export function parseSongRows(raw: unknown): SongRow[] | null {
  if (!Array.isArray(raw) || !raw.every((row) => hasTexts(row, ['title', 'sheetUrl', 'youtubeUrl']) && isParts(row.parts))) return null
  return raw.map((row: SongRow, key) => {
    const { title, sheetUrl, youtubeUrl, parts, was, keepsVideos } = row
    const opened = readOpened(row)
    return {
      key,
      title,
      sheetUrl,
      youtubeUrl,
      parts: knownParts(parts),
      ...(typeof was === 'string' && { was }),
      ...(opened && { opened }),
      ...(keepsVideos === true && { keepsVideos }),
    }
  })
}

/** 担当を、保存するときと同じ形にする（半角カナや印で書いた楽器も、同じ値にそろう）。保存できない楽器の値（以前のデータ）は、そのまま比べる */
function savedParts(raw: unknown): SongPart[] {
  return parseParts(raw).map((part) => {
    try {
      return { ...part, instrument: songInstrument(part.instrument) }
    } catch {
      return part
    }
  })
}

/** only にあって other に無い、名前の入った担当。同じ担当が2つあるときは、数も見る */
function partsOnlyIn(only: SongPart[], other: SongPart[]): SongPart[] {
  const rest = [...other]
  return only.filter((part) => {
    if (!part.player) return false
    const found = rest.findIndex((p) => p.instrument === part.instrument && p.player === part.player)
    if (found !== -1) rest.splice(found, 1)
    return found === -1
  })
}

const isEmptyRow = (row: { title?: unknown; sheetUrl?: unknown; youtubeUrl?: unknown; parts?: unknown }) =>
  ![row.title, row.sheetUrl, row.youtubeUrl].some((value) => typeof value === 'string' && value.trim()) && parseParts(row.parts).length === 0

/**
 * 管理者が編集画面を開いている間に、メンバーが入った・外れた担当を、送られた課題曲に重ねる（管理者の保存で、消さない・戻さないため）。
 * 管理者が同じ担当を直していたら、管理者の入力を残す
 * @param raw 編集画面から届いた課題曲（JSON か配列）。開いたときからある行には、opened が付いている
 * @param current いま保存されている課題曲
 * @returns 重ねた課題曲。重ねられないときは null。opened の付いた行が無い（開いたときの担当が分からない）ときと、開いたときと課題曲の数が違うとき
 */
export function withMemberChanges(raw: unknown, current: Song[]): unknown[] | null {
  let rows = raw
  if (typeof raw === 'string') {
    try {
      rows = JSON.parse(raw)
    } catch {
      return null
    }
  }
  if (!Array.isArray(rows) || !rows.some(readOpened)) return null
  // 曲名も資料も無い曲は、担当がいなくなると、読むときに落ちる（parseSongs）。うしろの曲の順番がずれて、別の曲と取り違えるので、重ねない
  if (rows.some((row) => (readOpened(row)?.total ?? current.length) !== current.length)) return null
  return rows.map((row: { parts?: unknown }) => {
    const opened = readOpened(row)
    const now = opened ? current[opened.index] : undefined
    if (!opened || !now || !isParts(row.parts)) return row
    // 曲名も資料も担当も空にした行は、曲ごと消したもの。入った担当だけの曲を残さない
    if (isEmptyRow(row)) return row
    // 保存するときと同じ形にそろえてから比べる（「その他」に「ベース」と書いた担当を、ベースの担当と別のものにしない）
    const [parts, was, saved] = [savedParts(row.parts), savedParts(opened.parts), savedParts(now.parts)]
    // 担当に触っていなければ、いまの担当をそのまま使う。空きは名前が無いので、出入りを重ねるだけでは、数が合わないことがある
    if (JSON.stringify(parts) === JSON.stringify(was)) return { ...row, parts: saved }
    for (const left of partsOnlyIn(was, saved)) {
      const found = parts.findIndex((p) => p.instrument === left.instrument && p.player === left.player)
      if (found !== -1) parts.splice(found, 1, ...emptied(left))
    }
    return { ...row, parts: fillParts(parts, partsOnlyIn(saved, was)) }
  })
}

/**
 * 予定の版。編集画面を開いたあとに、ほかの人が更新したことに気づくために使う。
 * メンバーが担当に入る・外れるのは、更新時刻を変えないので、課題曲があるときは担当の印を足す（空白のあと）
 */
export function scheduleVersion(updatedAt: Date, songs: Song[]): string {
  if (songs.length === 0) return updatedAt.toISOString()
  const text = JSON.stringify(songs.map((song) => song.parts))
  let mark = 2166136261
  for (let i = 0; i < text.length; i += 1) mark = Math.imul(mark ^ text.charCodeAt(i), 16777619)
  return `${updatedAt.toISOString()} ${(mark >>> 0).toString(36)}`
}

/** was は、編集画面を開いたときの題名。足した行には無い */
type EditedSong = { title: string; was?: string }

/**
 * 課題曲の題名を直したときに、動画に付いた曲も一緒に直せるか。ほかの曲と混ざるときは直せない
 * @param videoTitles このライブの、動画に付いた曲名
 */
export function canRenameInVideos(song: EditedSong, songs: EditedSong[], videoTitles: string[]): boolean {
  const [was, title] = [song.was, song.title.trim()]
  if (!was || !title || title === was || !videoTitles.includes(was)) return false
  const others = songs.filter((other) => other !== song)
  return ![...videoTitles, ...others.map((other) => other.title.trim())].includes(title) && !others.some((other) => other.was === was || other.title.trim() === was)
}

/** 動画に付いた曲も直すと選んだ曲。raw は編集画面から届いた課題曲（JSON）で、選んだ行にだけ was が付く */
export function renamedSongs(raw: string): { from: string; to: string }[] {
  const rows: unknown = JSON.parse(raw)
  const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
  return (Array.isArray(rows) ? rows : []).map((row) => ({ from: text(row?.was), to: text(row?.title) })).filter(({ from, to }) => from && to && from !== to)
}

/**
 * その日の活動で演奏していた曲があるライブ。その日からあとでいちばん近いもの。無ければ、いちばん新しいもの
 * @param events 新しい順のライブ
 */
export function eventForDay(events: EventWithSongs[], dayStart: Date): EventWithSongs | null {
  const withSongs = events.filter(({ songs }) => songs.some((song) => song.title))
  return withSongs.findLast(({ date }) => date >= dayStart) ?? withSongs[0] ?? null
}

/** 名字だけの担当とみなす形。1文字の名字は、違う人に当たりやすいので入れない */
const SURNAME = /^\p{Script=Han}{2,}$/u

/**
 * 担当に書かれた名前が、その人のことかを調べる関数を作る。担当は、名字だけで書かれていることがある。
 * 同じ名前の人がいなければ、名字か名前が同じ人を探し、1人に決まるときだけ、その人とみなす
 * @param names いまのメンバー全員の名前。一部だけを渡すと、同じ名字の人がいることに気づけない
 */
export function playerMatcher(names: (string | null)[]): (player: string, name: string | null) => boolean {
  const people = new Map(names.map((name) => [plain(name ?? ''), evenWidth(name ?? '').toLowerCase().trim().split(/\s+/)]))
  people.delete('')
  const keyOf = (player: string): string | null => {
    const key = plain(player)
    if (people.has(key)) return key
    // 空白のある担当は、名字だけではない
    const surname = SURNAME.test(player.trim())
    const found = [...people].filter(([name, words]) => (words.length > 1 ? words.includes(key) : surname && name.startsWith(key)))
    return found.length === 1 ? found[0][0] : null
  }
  return (player, name) => plain(name ?? '') !== '' && keyOf(player) === plain(name ?? '')
}

/** その人が担当に入っている曲を、ライブごとにまとめる。1曲で2つ担当していれば、楽器を並べる */
export function ownSongs(events: EventWithSongs[], isOwn: (player: string) => boolean): OwnSongs[] {
  return events.flatMap(({ songs, ...event }) => {
    const own = songs.flatMap(({ title, parts }) => {
      // 名字とフルネームで2回入っていることがある
      const instruments = [...new Set(parts.filter((part) => isOwn(part.player)).map((part) => instrumentName(part.instrument)))]
      return title && instruments.length > 0 ? [{ title, instruments }] : []
    })
    return own.length > 0 ? [{ event, songs: own }] : []
  })
}

/** 曲名・担当した人・ライブの名前で絞り込む。空白で区切ると、すべてを含むものだけにする */
export function filterPlayedSongs(songs: PlayedSong[], query: string): PlayedSong[] {
  const words = searchWords(query)
  const textOf = (song: PlayedSong) => [song.title, ...song.times.flatMap(({ event, parts }) => [event.title, ...parts.map((part) => part.player)])].map((text) => searchText(text).replace(/\s+/g, ''))
  return songs.filter((song) => words.every((word) => textOf(song).some((text) => text.includes(word))))
}
