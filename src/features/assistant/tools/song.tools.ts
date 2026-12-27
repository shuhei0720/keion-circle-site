// 曲の投票を調べる・候補を出す・投票する・担当に入る道具。
import { ValidationError } from '@/lib/errors'
import { listActiveMembers } from '@/features/members/members.service'
import { displayName } from '@/features/members/members.types'
import { SONG_INSTRUMENTS, instrumentLabel, isSongInstrument, schedulePath } from '@/features/schedule/schedule.logic'
import { SONG_POLL_STATUS_LABEL, VOTE_MARK, VOTE_RULE, assertCandidateCount, formatLength, isSameSong, isVoteValue, mergeVotes, notVoted, parseCandidateInput, rankCandidates, songLabel, withoutKnownSongs } from '@/features/songs/songs.logic'
import { addCandidates, addSongPart, getSongPoll, listSongPolls, voteSongs } from '@/features/songs/songs.service'
import type { CandidateInput, SongPollDetail, SongPollSummary } from '@/features/songs/songs.types'
import { deadlineLabel } from './poll.tools'
import { ID_SCHEMA, KEEPS_PARTS, readTool, requiredText, type AssistantTool, type ToolContext, type ToolInput } from './tool'

export const songPollPath = (id: string) => `/songs/${id}`

export function describeSongPoll(poll: SongPollSummary) {
  return {
    id: poll.id,
    path: songPollPath(poll.id),
    title: poll.title,
    status: SONG_POLL_STATUS_LABEL[poll.status],
    deadline: deadlineLabel(poll.deadline) || null,
    candidates: poll.candidateCount,
    voted: poll.voterCount,
    voted_by_me: poll.votedByViewer,
    chosen: poll.chosenTitles,
    event: poll.event && { title: poll.event.title, path: schedulePath('event', poll.event.id) },
  }
}

/** 候補の曲の一覧の形 */
export const CANDIDATES_SCHEMA = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      artist: { type: 'string', description: '分かるときだけ' },
      video_url: { type: 'string' },
      lyrics_url: { type: 'string', description: '利用者が言ったときだけ' },
      length: { type: 'string', description: '曲の長さ。例: 4:30。分かるときだけ' },
      note: { type: 'string', description: 'ひとこと（200文字まで）。利用者が書いてほしいと言ったときだけ' },
    },
    required: ['title'],
  },
}

/** 道具に渡された候補の曲を読む */
export function parseCandidates(songs: unknown): CandidateInput[] {
  if (!Array.isArray(songs) || songs.length === 0) throw new ValidationError('songs は、曲の一覧で指定してください')
  assertCandidateCount(songs.length)
  return (songs as ToolInput[]).map((song) =>
    parseCandidateInput({ title: song?.title, artist: song?.artist, youtubeUrl: song?.video_url, lyricsUrl: song?.lyrics_url, length: song?.length, note: song?.note })
  )
}

/** 確認の枠に出す、候補の曲 */
export const candidateRows = (songs: CandidateInput[]) =>
  songs.map((song, i) => ({ label: `${i + 1}曲目`, value: [songLabel(song), song.youtubeUrl, song.lyricsUrl, song.seconds && formatLength(song.seconds), song.note].filter(Boolean).join('\n') }))

async function openSongPoll({ actor }: ToolContext, input: ToolInput): Promise<SongPollDetail> {
  const poll = await getSongPoll(actor, requiredText(input, 'id'))
  if (poll.status !== 'open') throw new ValidationError('この曲の投票は、もう終わっています')
  return poll
}

function candidateOf(poll: SongPollDetail, id: unknown) {
  const candidate = poll.candidates.find((c) => c.id === id)
  if (!candidate) throw new ValidationError('候補の指定が正しくありません。get_song_poll で候補の candidate_id を調べてください')
  return candidate
}

const CANDIDATE_ID_SCHEMA = { type: 'string', description: 'get_song_poll で調べた candidate_id' }

export const songTools: AssistantTool[] = [
  readTool({
    name: 'list_song_polls',
    description: '曲の投票（イベントで演奏する曲の候補を出し合い、◎○△ で投票して決めるもの）の一覧を調べる。',
    properties: { only_open: { type: 'boolean', description: 'true なら、受付中のものだけ' } },
    status: '曲の投票を確認中',
    read: async ({ actor }, input) => {
      const polls = (await listSongPolls(actor)).filter((poll) => input.only_open !== true || poll.status === 'open')
      return { total: polls.length, song_polls: polls.slice(0, 30).map(describeSongPoll) }
    },
  }),
  readTool({
    name: 'get_song_poll',
    description: '曲の投票1件の詳しい内容を調べる。候補の曲（点の多い順）、点と順位、だれが入れたか、担当、まだ投票していない人が分かる。',
    properties: { id: ID_SCHEMA },
    required: ['id'],
    status: '曲の候補を確認中',
    read: async ({ actor }, input) => {
      const poll = await getSongPoll(actor, requiredText(input, 'id'))
      return {
        id: poll.id,
        path: songPollPath(poll.id),
        title: poll.title,
        status: SONG_POLL_STATUS_LABEL[poll.status],
        description: poll.description,
        deadline: deadlineLabel(poll.deadline) || null,
        event: poll.event && { title: poll.event.title, path: schedulePath('event', poll.event.id) },
        vote_rule: `1人の持ち票は ${VOTE_RULE}`,
        candidates: rankCandidates(poll.candidates).map(({ candidate, points, rank }) => {
          const mine = candidate.votes.find((vote) => vote.user.id === actor.id)
          return {
            candidate_id: candidate.id,
            title: candidate.title,
            artist: candidate.artist,
            points,
            rank,
            chosen: candidate.chosen,
            my_vote: mine ? mine.value : null,
            votes: candidate.votes.map((vote) => `${VOTE_MARK[vote.value]} ${displayName(vote.user)}`),
            parts: candidate.parts.map((part) => `${instrumentLabel(part.instrument)}: ${part.player}`),
            length: candidate.seconds && formatLength(candidate.seconds),
            video: candidate.youtubeUrl,
            lyrics: candidate.lyricsUrl,
            note: candidate.note,
            added_by: displayName(candidate.createdBy),
          }
        }),
        not_voted: notVoted(await listActiveMembers(), poll.candidates).map(displayName),
      }
    },
  }),
  {
    name: 'add_song_candidates',
    description:
      '曲の投票に、候補の曲を出す。何曲かまとめて出せる。もう出ている曲はとばす。動画の URL を利用者が言っていなければ、find_youtube_video で探してから出す（見つからなければ、無しで出せる）。実行の前に、画面で利用者の確認が入る。',
    properties: {
      id: ID_SCHEMA,
      songs: CANDIDATES_SCHEMA,
    },
    required: ['id', 'songs'],
    status: '曲の候補を準備中',
    writes: true,
    prepare: async (ctx, input) => {
      const poll = await openSongPoll(ctx, input)
      const songs = parseCandidates(input.songs)
      const fresh = withoutKnownSongs(songs, poll.candidates)
      if (fresh.length === 0) throw new ValidationError('どの曲も、もう候補に出ています')
      return {
        confirm: {
          title: `「${poll.title}」に候補を出す`,
          rows: candidateRows(fresh),
          warnings: fresh.length < songs.length ? [`もう出ている${songs.length - fresh.length}曲は、とばします`] : [],
        },
        run: async () => {
          const { added, created } = await addCandidates(ctx.actor, poll.id, fresh)
          // 続けて投票を頼まれたときに、もう一度調べなくて済むようにする
          const listed = [...poll.candidates.filter((candidate) => songs.some((song) => isSameSong(candidate, song))), ...created].map((candidate) => ({ candidate_id: candidate.id, song: songLabel(candidate) }))
          return { result: { ok: true, added, candidates: listed, already_there: songs.map(songLabel).filter((label) => !fresh.map(songLabel).includes(label)), path: songPollPath(poll.id) }, done: { label: `「${poll.title}」に候補を${added}曲出しました`, href: songPollPath(poll.id) } }
        },
      }
    },
  },
  {
    name: 'vote_songs',
    description: `曲の投票に、頼んだ人自身の票を入れる。1人の持ち票は ${VOTE_RULE}。best = ◎、good = ○、fair = △、none = 入れない（取り消す）。指定しなかった候補の票は、前のまま残る。持ち票は、使い切らなくてよい。`,
    properties: {
      id: ID_SCHEMA,
      votes: {
        type: 'array',
        items: { type: 'object', properties: { candidate_id: CANDIDATE_ID_SCHEMA, value: { type: 'string', enum: ['best', 'good', 'fair', 'none'] } }, required: ['candidate_id', 'value'] },
      },
    },
    required: ['id', 'votes'],
    status: '曲に投票中',
    writes: true,
    prepare: async (ctx, input) => {
      const poll = await openSongPoll(ctx, input)
      if (!Array.isArray(input.votes)) throw new ValidationError('votes は、候補ごとの票の一覧で指定してください')
      const votes = Object.fromEntries((input.votes as ToolInput[]).map((vote) => [candidateOf(poll, vote?.candidate_id).id, vote.value]))
      const mine = Object.fromEntries(poll.candidates.flatMap((c) => c.votes.filter((vote) => vote.user.id === ctx.actor.id).map((vote) => [c.id, vote.value])))
      const next = mergeVotes(mine, votes, poll.candidates.map((candidate) => candidate.id))
      const summary = poll.candidates.flatMap((candidate) => (isVoteValue(next[candidate.id]) ? [`${VOTE_MARK[next[candidate.id]]} ${candidate.title}`] : [])).join('、') || '票なし'
      return {
        also: `「${poll.title}」に投票する（${summary}）`,
        run: async () => {
          await voteSongs(ctx.actor, poll.id, votes)
          return { result: { ok: true, my_votes: summary }, done: { label: `「${poll.title}」に投票しました（${summary}）`, href: songPollPath(poll.id) } }
        },
      }
    },
  },
  {
    name: 'join_song_part',
    description: `曲の投票の候補の1曲に、頼んだ人自身を担当として入れる。ほかの人の担当は、画面から入れてもらう。${KEEPS_PARTS}`,
    properties: { id: ID_SCHEMA, candidate_id: CANDIDATE_ID_SCHEMA, instrument: { type: 'string', enum: SONG_INSTRUMENTS, description: SONG_INSTRUMENTS.map((key) => `${key} = ${instrumentLabel(key)}`).join('、') } },
    required: ['id', 'candidate_id', 'instrument'],
    status: '担当に入れています',
    writes: true,
    prepare: async (ctx, input) => {
      const poll = await openSongPoll(ctx, input)
      const candidate = candidateOf(poll, input.candidate_id)
      const { instrument } = input
      if (!isSongInstrument(instrument)) throw new ValidationError('楽器の指定が正しくありません')
      const what = `「${candidate.title}」の${instrumentLabel(instrument)}`
      return {
        also: `${what}の担当に入る`,
        run: async () => {
          const player = displayName(ctx.actor)
          await addSongPart(ctx.actor, poll.id, candidate.id, { instrument, player })
          return { result: { ok: true, my_parts: [...candidate.parts.filter((part) => part.player === player).map((part) => part.instrument), instrument].map(instrumentLabel) }, done: { label: `${what}の担当に入りました`, href: songPollPath(poll.id) } }
        },
      }
    },
  },
]
