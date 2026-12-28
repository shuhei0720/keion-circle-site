'use client'

import { useRef } from 'react'
import { formatDuration } from '@/features/media/media.logic'
import { motionAllowed } from '@/lib/view-transition'
import { stepAt, type Clip } from '../guide.logic'
import { ClipScreen } from './ClipScreen'
import { useClipPlayer } from './useClipPlayer'

type Props = {
  /** 動画の名前（public/guide-clips の中） */
  name: string
  title: string
  steps: string[]
  clip: Clip
  /** 手順の上に出す見出し */
  children: React.ReactNode
}

/**
 * 手順と、その操作の動画。いま動画でやっている手順に色を付ける。手順の横の時刻を押すと、その場面から動く。
 * 動画は、画面に入っている間だけ動く（いくつも同時に動くと、読みにくい）。押すと止まり、もう一度押すと動く
 */
export function GuideClip({ name, title, steps, clip, children }: Props) {
  const whole = useRef<HTMLDivElement>(null)
  const player = useClipPlayer()
  const time = player.time ?? 0
  const now = stepAt(clip, time)

  function playFrom(seconds: number) {
    player.playFrom(seconds)
    // スマホでは手順の下に動画があるので、下のバーと手順の文まで見える所に動かす
    whole.current!.scrollIntoView({ block: 'nearest', behavior: motionAllowed() ? 'smooth' : 'instant' })
  }

  return (
    <>
      <div>
        {children}
        <ol className="guide-steps">
          {steps.map((text, index) => {
            const start = clip.steps.find(({ step }) => step === index + 1)
            return (
              <li key={text} aria-current={player.time !== null && now === index + 1 ? 'step' : undefined}>
                {text}
                {start && (
                  <button type="button" className="guide-time" onClick={() => playFrom(start.at)} aria-label={`「${title}」の手順${index + 1}を動画で見る（${formatDuration(start.at)}）`}>
                    ▶ {formatDuration(start.at)}
                  </button>
                )}
              </li>
            )
          })}
        </ol>
      </div>
      <div ref={whole} className="guide-clip">
        <ClipScreen player={player} name={name} title={title} clip={clip} />
        <div className="guide-bar">
          <input type="range" min={0} max={clip.seconds} step={0.5} value={time} onChange={(event) => player.seek(Number(event.target.value))} aria-label={`「${title}」の動画の位置`} aria-valuetext={`${formatDuration(time)} 手順${now}`} />
          <span>
            {formatDuration(time)} / {formatDuration(clip.seconds)}
          </span>
        </div>
        {/* スマホでは手順が画面の外にあるので、いまの手順を動画の下にも出す。どの手順でも高さが変わらないように、重ねておいて1つだけ見せる */}
        <div className="guide-now" aria-hidden="true">
          {clip.steps.map(({ step }) => (
            <p key={step} className={now === step ? 'on' : undefined}>
              {step}. {steps[step - 1]}
            </p>
          ))}
        </div>
      </div>
    </>
  )
}
