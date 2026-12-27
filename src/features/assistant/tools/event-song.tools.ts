// 演奏した曲を調べる・イベントの課題曲の担当に入る道具。
import { ValidationError } from '@/lib/errors'
import { filterPlayedSongs } from '@/features/schedule/event-songs.logic'
import { joinEventSong, listPlayedSongs } from '@/features/schedule/event-songs.service'
import { displayName } from '@/features/members/members.types'
import { SONG_INSTRUMENTS, instrumentLabel, isSongInstrument, schedulePath } from '@/features/schedule/schedule.logic'
import { getSchedule } from '@/features/schedule/schedule.service'
import { dateLabel } from './schedule.tools'
import { ID_SCHEMA, KEEPS_PARTS, optionalText, readTool, requiredText, type AssistantTool } from './tool'

export const eventSongTools: AssistantTool[] = [
  readTool({
    name: 'list_played_songs',
    description: 'これまでに終わったイベントで演奏した曲を、新しい順に調べる。いつ・どのイベントで・だれがどの楽器で演奏したかが分かる。',
    properties: { query: { type: 'string', description: '曲名・メンバーの名前・イベントの名前で絞り込む言葉。省略すると全部' } },
    status: '演奏した曲を確認中',
    read: async ({ now }, input) => {
      const songs = filterPlayedSongs(await listPlayedSongs(now), optionalText(input, 'query') ?? '')
      return {
        total: songs.length,
        songs: songs.slice(0, 50).map((song) => ({
          title: song.title,
          played: song.times.map(({ event, parts }) => ({ date: dateLabel(event.date), event: event.title, path: schedulePath('event', event.id), parts: parts.map((part) => `${instrumentLabel(part.instrument)}: ${part.player}`) })),
        })),
      }
    },
  }),
  {
    name: 'join_event_song',
    description: `これからのイベントの課題曲に、頼んだ人自身を担当として入れる。ほかの人の担当は、管理者がイベントの編集画面で直す。${KEEPS_PARTS}`,
    properties: {
      id: { ...ID_SCHEMA, description: 'イベントの ID' },
      title: { type: 'string', description: '課題曲の題名。get_schedule の songs のとおりに書く' },
      instrument: { type: 'string', enum: SONG_INSTRUMENTS, description: SONG_INSTRUMENTS.map((key) => `${key} = ${instrumentLabel(key)}`).join('、') },
    },
    required: ['id', 'title', 'instrument'],
    status: '担当に入れています',
    writes: true,
    prepare: async (ctx, input) => {
      const event = await getSchedule(ctx.actor, 'event', requiredText(input, 'id'))
      const title = requiredText(input, 'title')
      const index = event.songs.findIndex((song) => song.title === title)
      if (index === -1) throw new ValidationError('その題名の課題曲はありません。get_schedule で songs を調べてください')
      if (event.songs.findLastIndex((song) => song.title === title) !== index) throw new ValidationError('同じ題名の課題曲が2つあり、どちらか分かりません。イベントのページで選んでもらってください')
      const { instrument } = input
      if (!isSongInstrument(instrument)) throw new ValidationError('楽器の指定が正しくありません')
      const what = `「${title}」（${event.title}）の${instrumentLabel(instrument)}`
      return {
        also: `${what}の担当に入る`,
        run: async () => {
          await joinEventSong(ctx.actor, event.id, { index, title }, instrument, ctx.now)
          const before = event.songs[index].parts.filter((part) => part.player === displayName(ctx.actor)).map((part) => part.instrument)
          return { result: { ok: true, my_parts: [...before, instrument].map(instrumentLabel) }, done: { label: `${what}の担当に入りました`, href: schedulePath('event', event.id) } }
        },
      }
    },
  },
]
