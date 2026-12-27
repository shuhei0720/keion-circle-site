'use client'

import { useEffect, useRef, useState, type RefObject } from 'react'
import { formatDuration } from '@/features/media/media.logic'
import { motionAllowed } from '@/lib/view-transition'
import { clipUrl, stepAt, type Clip } from '../guide.logic'

/** この割合より多く見えたら動かす */
const VISIBLE = 0.6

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
  const screen = useRef<HTMLButtonElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  // まだ動かしていない間は null。いまの手順の色を付けない
  const [played, setTime] = useState<number | null>(null)
  const time = played ?? 0
  // 自分で止めた・動かしたあとは、画面に入り直してもそのとおりにする
  const chosen = useRef<'play' | 'stop' | null>(null)
  // 読み込めてから飛ぶ位置。読み込み中に何度選んでも、最後の1つだけを使う
  const waiting = useRef<number | null>(null)
  // 読めなかった・途中で切れた。動画の状態（error・networkState）から決めると、ブラウザごとに違って見落とす
  const failed = useRef(false)
  const now = stepAt(clip, time)

  useEffect(() => {
    const [box, player] = [screen.current, video.current]
    if (!box || !player) return
    let before = 0
    const observer = new IntersectionObserver(
      (entries) => {
        const wanted = chosen.current ? chosen.current === 'play' : motionAllowed()
        const ratio = entries[entries.length - 1].intersectionRatio
        if (ratio >= VISIBLE && wanted) play(player, failed)
        // 端だけが見えている所で押した動画も、画面から出たら止める
        else if (!entries[entries.length - 1].isIntersecting || ratio < before) player.pause()
        before = ratio
      },
      { threshold: [0, VISIBLE] }
    )
    observer.observe(box)
    return () => observer.disconnect()
  }, [])

  function toggle() {
    const player = video.current!
    chosen.current = player.paused ? 'play' : 'stop'
    if (player.paused) play(player, failed)
    else player.pause()
  }

  function seek(seconds: number) {
    setTime(seconds)
    const player = video.current!
    // 途中まで読めて切れた動画は、長さが分かっていても、もう動かない
    const loaded = player.readyState >= HTMLMediaElement.HAVE_METADATA && !failed.current
    // 読み込み中に load() を呼ぶと、はじめからやり直しになり、動いていた動画も止まる。
    // networkState では見分けない。WebKit は、返事を待っている間を「読み込み中」にしないことも、
    // まだ何も頼んでいない動画を「読み込み中」にすることもある
    const asked = !player.paused || waiting.current !== null
    waiting.current = loaded ? null : seconds
    if (loaded) player.currentTime = seconds
    else if (!asked || failed.current) load(player, failed)
  }

  function onLoaded() {
    if (waiting.current !== null) video.current!.currentTime = waiting.current
    waiting.current = null
  }

  /**
   * 止まったとき。最後まで動いて止まったのなら、はじめから動かす（止めたままバーを右の端へ動かしたときは、ここに来ない）。
   * loop は使わない。Linux の WebKit で、選んだ場面からはじめに戻ってしまった
   */
  function onStopped() {
    const player = video.current!
    if (player.ended) player.play().catch(() => setPlaying(false))
    else setPlaying(false)
  }

  /** 「再生」の印に戻す。次に動かすときは、読み込みからやり直す */
  function onFailed() {
    failed.current = true
    video.current!.pause()
  }

  function playFrom(seconds: number) {
    chosen.current = 'play'
    seek(seconds)
    play(video.current!, failed)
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
              <li key={text} aria-current={played !== null && now === index + 1 ? 'step' : undefined}>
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
        <button ref={screen} type="button" className="guide-screen" onClick={toggle} aria-label={`「${title}」の動画を${playing ? '止める' : '再生する'}`}>
          <video
            ref={video}
            poster={clipUrl(name, clip, 'webp')}
            width={375}
            height={620}
            preload="none"
            muted
            playsInline
            onPlay={() => setPlaying(true)}
            onPause={onStopped}
            // React では、下の source のエラーもここに届く。1つ目の形式が使えないだけのときは、2つ目で動く
            onError={(event) => event.target === event.currentTarget && onFailed()}
            onLoadedMetadata={onLoaded}
            onTimeUpdate={(event) => setTime(waiting.current ?? event.currentTarget.currentTime)}
          >
            {/* H.264 を持たないブラウザは、2つ目を使う */}
            <source src={clipUrl(name, clip, 'mp4')} type='video/mp4; codecs="avc1.640032"' />
            <source src={clipUrl(name, clip, 'webm')} type='video/webm; codecs="vp9"' onError={onFailed} />
          </video>
          {!playing && <span className="play-mark">▶ 再生</span>}
        </button>
        <div className="guide-bar">
          <input type="range" min={0} max={clip.seconds} step={0.5} value={time} onChange={(event) => seek(Number(event.target.value))} aria-label={`「${title}」の動画の位置`} aria-valuetext={`${formatDuration(time)} 手順${now}`} />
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

function load(player: HTMLVideoElement, failed: RefObject<boolean>): void {
  failed.current = false
  player.preload = 'auto'
  player.load()
}

/** 省電力の設定などで、押すまで動かせないことがある。そのときは「再生」の印のままにする */
function play(player: HTMLVideoElement, failed: RefObject<boolean>): void {
  if (failed.current) load(player, failed)
  player.play().catch(() => undefined)
}
