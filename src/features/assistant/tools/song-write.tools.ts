// 曲の投票を作る・変える・決める道具（管理者用）。どれも、実行の前に利用者の確認が入る。
import { NotFoundError, ValidationError } from '@/lib/errors'
import { dayKey, formatWallClock } from '@/lib/wallclock'
import { isPastDeadline } from '@/features/polls/polls.logic'
import { listActiveMembers } from '@/features/members/members.service'
import { listUpcomingEvents } from '@/features/schedule/event-songs.service'
import { partText, schedulePath } from '@/features/schedule/schedule.logic'
import { assertCandidateCount, formatLength, notVoted, parseSongPollInput, rankCandidates, songLabel, withoutKnownSongs } from '@/features/songs/songs.logic'
import {
  createSongPollAsAdmin,
  decideSongPoll,
  getCarryOver,
  getSongPoll,
  notifySongPollCreated,
  notifySongPollDecided,
  reopenSongPoll,
  updateSongPollAsAdmin,
} from '@/features/songs/songs.service'
import type { EventRef } from '@/features/songs/songs.types'
import { deadlineLabel } from './poll.tools'
import { CANDIDATES_SCHEMA, candidateRows, parseCandidates, songPollPath } from './song.tools'
import { ID_SCHEMA, MAIL_WARNING, WHOLE_TEXT_SCHEMA, changedRows, optionalText, requiredText, textList, type AssistantTool, type ToolContext, type ToolInput } from './tool'

const eventLabel = (event: EventRef | null) => (event ? `${event.date ? `${formatWallClock(event.date, 'shortDate')} ` : ''}${event.title}` : '')

/** 指定されたライブ。指定が無ければ current のまま */
async function eventOf(ctx: ToolContext, input: ToolInput, current: EventRef | null): Promise<EventRef | null> {
  const id = optionalText(input, 'event_id')
  if (id === undefined || id === current?.id) return current
  if (id === '') return null
  const event = (await listUpcomingEvents(ctx.now)).find((e) => e.id === id)
  if (!event) throw new NotFoundError('これからのライブに、その id はありません。list_schedules で、ライブ（event）の id を調べてください')
  return event
}

const EVENT_ID_SCHEMA = { type: 'string', description: '決まった曲を課題曲に入れるライブの id（list_schedules で調べた、これからの event）' }
const DEADLINE_SCHEMA = { type: 'string', description: '投票の締切の日。例: 2027-01-05' }

export const songWriteTools: AssistantTool[] = [
  {
    name: 'create_song_poll',
    description:
      'ライブで演奏する曲を決める「曲の投票」を作る。作るとメンバー全員にお知らせメールが届く。候補の曲を言われていれば、songs で一緒に入れる。動画の URL を利用者が言っていなければ、find_youtube_video で探して付ける（見つからなければ、無しで入れる）。作ったあとは add_song_candidates で出せる（メンバーも出せる）。実行の前に、画面で利用者の確認が入る。',
    properties: {
      title: { type: 'string', description: '100文字まで。例: 春のライブの曲。受付中のほかの投票と、同じ題名にしない' },
      event_id: EVENT_ID_SCHEMA,
      deadline: DEADLINE_SCHEMA,
      description: { type: 'string' },
      songs: { ...CANDIDATES_SCHEMA, description: '最初から候補に入れておく曲' },
      carry_over: { type: 'boolean', description: 'true なら、前回の投票で選ばれなかった曲を、候補に入れておく。省略すると入れない' },
    },
    required: ['title'],
    adminOnly: true,
    status: '曲の投票を準備中',
    writes: true,
    prepare: async (ctx, input) => {
      const event = await eventOf(ctx, input, null)
      const raw = { title: input.title, description: input.description, deadline: input.deadline, eventId: event?.id ?? '' }
      // 過ぎた締切は、確認の枠を出す前に断る
      const parsed = parseSongPollInput(raw, { now: ctx.now, current: null })
      const carried = input.carry_over === true ? await getCarryOver(ctx.actor) : null
      const asked = input.songs === undefined ? [] : parseCandidates(input.songs)
      const songs = withoutKnownSongs(asked, carried?.candidates ?? [])
      assertCandidateCount((carried?.candidates.length ?? 0) + songs.length)
      return {
        confirm: {
          title: '曲の投票を作る',
          rows: [
            { label: '題名', value: parsed.title },
            { label: 'ライブ', value: eventLabel(event) || '（あとで選ぶ）' },
            { label: '締切', value: deadlineLabel(parsed.deadline) || '（なし）' },
            ...(parsed.description ? [{ label: '説明', value: parsed.description }] : []),
            ...(carried ? [{ label: '引き継ぐ候補', value: `「${carried.title}」で選ばれなかった${carried.candidates.length}曲` }] : []),
            ...candidateRows(songs),
          ],
          warnings: [...(songs.length < asked.length ? [`同じ曲が重なっていた${asked.length - songs.length}曲は、とばします`] : []), MAIL_WARNING],
        },
        run: async () => {
          const id = await createSongPollAsAdmin(ctx.actor, raw, { carryOver: Boolean(carried), songs }, ctx.now)
          ctx.defer('song.notifyCreated', () => notifySongPollCreated(ctx.actor.id, id))
          return { result: { ok: true, id, path: songPollPath(id) }, done: { label: `曲の投票「${parsed.title}」を作りました`, href: songPollPath(id) } }
        },
      }
    },
  },
  {
    name: 'update_song_poll',
    description: '受付中の曲の投票の、題名・ライブ・締切・説明を変える。変える項目だけを指定する。実行の前に、画面で利用者の確認が入る。',
    properties: { id: ID_SCHEMA, title: { type: 'string' }, event_id: EVENT_ID_SCHEMA, deadline: { ...DEADLINE_SCHEMA, description: `${DEADLINE_SCHEMA.description}。省くと、いまの締切のまま。無くすときは空文字` }, description: WHOLE_TEXT_SCHEMA },
    required: ['id'],
    adminOnly: true,
    status: '曲の投票の変更を準備中',
    writes: true,
    prepare: async (ctx, input) => {
      const poll = await getSongPoll(ctx.actor, requiredText(input, 'id'))
      if (poll.status !== 'open') throw new ValidationError('この曲の投票は、もう終わっています')
      const event = await eventOf(ctx, input, poll.event)
      const raw = {
        title: optionalText(input, 'title') ?? poll.title,
        description: optionalText(input, 'description') ?? poll.description ?? '',
        deadline: optionalText(input, 'deadline') ?? (poll.deadline ? dayKey(poll.deadline) : ''),
        eventId: event?.id ?? '',
      }
      const next = parseSongPollInput(raw, { now: ctx.now, current: poll.deadline })
      const rows = changedRows([
        { label: '題名', before: poll.title, after: next.title },
        { label: 'ライブ', before: eventLabel(poll.event), after: eventLabel(event) },
        { label: '締切', before: deadlineLabel(poll.deadline), after: deadlineLabel(next.deadline) },
        { label: '説明', before: poll.description ?? '', after: next.description ?? '' },
      ])
      if (rows.length === 0) throw new ValidationError('変わるところがありません')
      return {
        confirm: { title: `曲の投票「${poll.title}」を変更する`, rows, warnings: isPastDeadline(next.deadline, ctx.now) ? ['締切が過ぎた日付です'] : [] },
        run: async () => {
          await updateSongPollAsAdmin(ctx.actor, poll.id, raw, poll.version, ctx.now)
          return { result: { ok: true, path: songPollPath(poll.id) }, done: { label: `曲の投票「${next.title}」を変更しました`, href: songPollPath(poll.id) } }
        },
      }
    },
  },
  {
    name: 'decide_songs',
    description:
      '演奏する曲を決めて、投票を締め切る。ライブを選んであれば、その課題曲に、動画と担当ごと入る。全員にお知らせメールが届く。candidate_ids は get_song_poll で調べる。何曲にするかも曲名も言われていなければ、決める前に何曲か聞く。点の入っていない曲は、曲名を言われたときだけ入れる。決めたあとに変えるときは、reopen_song_poll で受付を再開してから、もう一度決める。実行の前に、画面で利用者の確認が入る。',
    properties: { id: ID_SCHEMA, candidate_ids: { type: 'array', items: { type: 'string' }, description: '決める曲' }, event_id: { ...EVENT_ID_SCHEMA, description: `${EVENT_ID_SCHEMA.description}。省略すると、投票に選んであるライブのまま` } },
    required: ['id', 'candidate_ids'],
    adminOnly: true,
    status: '曲の決定を準備中',
    writes: true,
    prepare: async (ctx, input) => {
      const poll = await getSongPoll(ctx.actor, requiredText(input, 'id'))
      if (poll.status !== 'open') throw new ValidationError('この曲の投票は、もう終わっています')
      const ids = [...new Set(textList(input, 'candidate_ids') ?? [])]
      const chosen = rankCandidates(poll.candidates).filter(({ candidate }) => ids.includes(candidate.id))
      if (chosen.length === 0 || chosen.length !== ids.length) throw new ValidationError('決める曲が正しくありません。get_song_poll で候補の candidate_id を調べてください')
      const event = await eventOf(ctx, input, poll.event)
      const members = await listActiveMembers()
      const waiting = notVoted(members, poll.candidates).length
      return {
        confirm: {
          title: `「${poll.title}」の曲を決める`,
          rows: [
            { label: '曲', value: chosen.map(({ candidate, points }) => `${songLabel(candidate)}　${points}点${candidate.seconds ? `・${formatLength(candidate.seconds)}` : ''}`).join('\n') },
            // 締切の前でも決められるので、どれだけ集まっているかを見せる
            { label: '投票', value: `済み ${members.length - waiting}名、まだ ${waiting}名` },
            { label: '課題曲に入れるライブ', value: eventLabel(event) || '（入れない）' },
            // ライブに一緒に入るもの
            { label: '担当', value: event ? chosen.flatMap(({ candidate }) => candidate.parts.map((part) => `${candidate.title}: ${partText(part)}`)).join('\n') : '' },
          ].filter((row) => row.value),
          warnings: [MAIL_WARNING, '決めると投票の受付を終了します'],
        },
        run: async () => {
          await decideSongPoll(ctx.actor, poll.id, { candidateIds: chosen.map(({ candidate }) => candidate.id), eventId: event?.id ?? '' }, ctx.now)
          ctx.defer('song.notifyDecided', () => notifySongPollDecided(ctx.actor.id, poll.id))
          const path = event ? schedulePath('event', event.id) : songPollPath(poll.id)
          return { result: { ok: true, path }, done: { label: `「${poll.title}」の曲を${chosen.length}曲に決めました`, href: path } }
        },
      }
    },
  },
  {
    name: 'reopen_song_poll',
    description: '曲を決めた投票の受付を再開する。ライブに入れた課題曲は、そのまま残る（外すのは、ライブの編集画面から）。実行の前に、画面で利用者の確認が入る。',
    properties: { id: ID_SCHEMA },
    required: ['id'],
    adminOnly: true,
    status: '受付の再開を準備中',
    writes: true,
    prepare: async (ctx, input) => {
      const poll = await getSongPoll(ctx.actor, requiredText(input, 'id'))
      if (poll.status !== 'decided') throw new ValidationError('この曲の投票は、受付中です')
      return {
        confirm: { title: '曲の投票の受付を再開する', rows: [{ label: '題名', value: poll.title }], warnings: poll.event ? ['ライブに入れた課題曲は、そのまま残ります'] : [] },
        run: async () => {
          await reopenSongPoll(ctx.actor, poll.id)
          return { result: { ok: true, path: songPollPath(poll.id) }, done: { label: `曲の投票「${poll.title}」の受付を再開しました`, href: songPollPath(poll.id) } }
        },
      }
    },
  },
]
