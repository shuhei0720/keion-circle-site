'use client'

import { useEffect, useRef, useState, type RefObject } from 'react'
import { motionAllowed } from '@/lib/view-transition'

/** この割合より多く見えたら動かす */
const VISIBLE = 0.6

/**
 * 音の無い短い動画の動かし方。画面に入っている間だけ動く（いくつも同時に動くと、読みにくい）。
 * screen は見えているかを見る枠、video は動画に付ける
 */
export function useClipPlayer() {
  const screen = useRef<HTMLButtonElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  // まだ動かしていない間は null
  const [time, setTime] = useState<number | null>(null)
  // 自分で止めた・動かしたあとは、画面に入り直してもそのとおりにする
  const chosen = useRef<'play' | 'stop' | null>(null)
  // 読み込めてから飛ぶ位置。読み込み中に何度選んでも、最後の1つだけを使う
  const waiting = useRef<number | null>(null)
  // 読めなかった・途中で切れた。動画の状態（error・networkState）から決めると、ブラウザごとに違って見落とす
  const failed = useRef(false)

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

  function playFrom(seconds: number) {
    chosen.current = 'play'
    seek(seconds)
    play(video.current!, failed)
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

  return {
    screen,
    video,
    playing,
    time,
    toggle,
    seek,
    playFrom,
    onPlay: () => setPlaying(true),
    onStopped,
    onFailed,
    onLoaded,
    onTime: () => setTime(waiting.current ?? video.current!.currentTime),
  }
}

export type ClipPlayer = ReturnType<typeof useClipPlayer>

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
