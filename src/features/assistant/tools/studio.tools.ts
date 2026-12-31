// スタジオの空きを調べる道具。予約はしない。
import { ValidationError } from '@/lib/errors'
import { formatPeriod, isPastDay } from '@/lib/wallclock'
import { parsePeriods } from '@/features/polls/polls.logic'
import { listOpenings } from '@/features/studios/openings.service'
import { availabilityOf, bookingUrl, canTell, nearestStation, searchStudios, wantedTime } from '@/features/studios/studios.logic'
import { listUsualStudios } from '@/features/studios/studios.service'
import { startsOf } from './poll-write.tools'
import { assertDateTimes, optionalText, readTool, requiredText, type AssistantTool } from './tool'

/** 1回に空きを読む店の数。1店ごとに、予約サイトを読みに行く */
const MAX_STUDIOS = 6

export const studioTools: AssistantTool[] = [
  readTool({
    name: 'find_studio_openings',
    description: `スタジオの空き・電話番号・予約ページを、予約サイトから調べる。予約はできない。status は「空き」（始まりから終わりまで同じ部屋を使える）、「30分ずらせば空き」、「3時間なら空き」（その長さで借りるなら使える）、「15:00まで」（途中まで）、「×」、「受付前か満室」。times は、前の近い空き・選んだ時間・あとの近い空きを、同じ長さで並べたもの（「前の時間×」は、同じ長さで借りられる時間が無い。前やあとが無いのは、分からない）。notes は、借りられない理由と、その間にある短い空き。openings_unknown の店は、空きを読めなかった（電話か予約ページで確かめてもらう）。1回に読むのは${MAX_STUDIOS}店まで（駅名で探したときは、駅に近い店から）。当てはまる店がそれより多いときは、読まなかった店の名前が not_shown に入る。その店の空きは、query に店の名前を書いて呼び直すと読める。`,
    properties: {
      period: { type: 'string', description: '使う日時（日本時間）。「始まり/終わりの時刻」で書く。例: 2027-02-07T13:00/17:00。終わりが決まっていなければ、始まりだけを書く（2時間として調べる）' },
      query: { type: 'string', description: '駅名か店の名前（例: 梅田、ベースオントップ なんば）。省略すると、いつも使う店' },
    },
    required: ['period'],
    status: 'スタジオの空きを確認中',
    read: async ({ actor, now }, input) => {
      const value = requiredText(input, 'period')
      assertDateTimes(startsOf([value]))
      const [{ startsAt, endsAt }] = parsePeriods([value])
      if (isPastDay(startsAt, now)) throw new ValidationError('過ぎた日の空きは調べられません')
      const query = optionalText(input, 'query')?.trim() ?? ''
      const shops = query ? searchStudios(query) : await listUsualStudios()
      const wanted = wantedTime(startsAt, endsAt)
      const studios = await Promise.all(
        shops.slice(0, MAX_STUDIOS).map(async (studio) => {
          const openings = canTell(studio, wanted) ? await listOpenings(actor, studio.id, wanted.day, now) : null
          const found = openings && availabilityOf(studio, openings, wanted)
          const near = nearestStation(studio, query)
          return {
            name: studio.name,
            ...(found ? { status: found.status.label } : { openings_unknown: true }),
            ...(found?.times.length ? { times: found.times.map(({ label, open }) => `${label}${open ? '○' : '×'}`).join(' ') } : {}),
            ...(found?.notes.length ? { notes: found.notes.join(' ') } : {}),
            near: near && `${near.station}駅${near.minutes === null ? '' : `から徒歩${near.minutes}分`}`,
            tel: studio.tel,
            booking_page: bookingUrl(studio, wanted.day),
          }
        }),
      )
      // 読まなかった店を、名前だけ返す。total だけでは、残りの店を調べ直せない
      const notShown = shops.slice(MAX_STUDIOS).map(({ name }) => name)
      return { period: formatPeriod(startsAt, endsAt), total: shops.length, studios, ...(notShown.length > 0 ? { not_shown: notShown } : {}) }
    },
  }),
]
