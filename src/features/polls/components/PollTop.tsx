import Link from 'next/link'
import { formatPeriod } from '@/lib/wallclock'
import { StatusMark } from '@/features/schedule/components/StatusMark'
import { STATUS_LABEL } from '@/features/schedule/schedule.logic'
import { allAnswers, tallyPoll, topOptions } from '../polls.logic'
import type { AnswerValue, PollDetail } from '../polls.types'
import type { BoardPerson } from './PollBoard'

type Props = {
  poll: PollDetail
  people: BoardPerson[]
  now: Date
  /** 日程を決める画面。決められない人には null */
  decidePath: string | null
}

/** ○ の多い日を、来られない人の名前と一緒に、表の上に出す */
export function PollTop({ poll, people, now, decidePath }: Props) {
  // 1人だけの答えや、候補が1つのときは、並べても何も分からない
  if (poll.status !== 'open' || poll.options.length < 2 || people.length < 2) return null
  const top = topOptions(tallyPoll(poll.options, allAnswers(poll)), now)
  if (top.length === 0) return null
  // あとから足した候補には、答えていない人がいる
  const namesOf = (optionId: string, value: AnswerValue | undefined) => people.filter((person) => person.answers[optionId] === value).map((person) => person.name)
  return (
    <section aria-labelledby="poll-top">
      <h2 id="poll-top" className="section-title">集まれる人が多い日</h2>
      <ol className="poll-top">
        {top.map(({ option, counts }) => {
          const others = [
            { label: '来られない人', names: namesOf(option.id, 'no') },
            { label: '未定の人', names: namesOf(option.id, 'maybe') },
            { label: '未回答の人', names: namesOf(option.id, undefined) },
          ].filter(({ names }) => names.length > 0)
          return (
            <li key={option.id}>
              <strong>{formatPeriod(option.startsAt, option.endsAt, 'slash')}</strong>
              <span className="poll-top-count">
                <StatusMark status="yes" />
                <span className="sr-only">{STATUS_LABEL.yes}</span> {counts.yes}人
              </span>
              {decidePath && <Link href={`${decidePath}?option=${option.id}`}>この日に決める »</Link>}
              <span className="poll-top-names">
                {others.map(({ label, names }) => (
                  <span key={label}>
                    {label}: {names.join('、')}
                  </span>
                ))}
                {others.length === 0 && `来られない人: なし（答えた${people.length}人のうち）`}
              </span>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
