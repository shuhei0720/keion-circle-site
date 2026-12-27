'use client'

import { useCallback, useEffect, useId, useRef, useState, type ComponentProps, type KeyboardEvent } from 'react'
import { fetchSuggestions } from '../song-suggest.client'
import type { SongSuggestion } from '../song-suggest.logic'

/** 打つ手が止まってから、聞くまでの時間 */
const WAIT_MS = 400

type Props = Omit<ComponentProps<'input'>, 'ref' | 'type' | 'role' | 'autoComplete' | 'onBlur' | 'onKeyDown'> & {
  /** 候補を選んだとき。曲名の欄に入れるのも、呼ぶ側でする */
  onPick: (song: SongSuggestion) => void
}

/** 曲名の欄。打つと、曲の候補が下に出る（変換する前のひらがなでも出る） */
export function SongTitleInput({ onPick, onChange, ...props }: Props) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [songs, setSongs] = useState<SongSuggestion[]>([])
  const [active, setActive] = useState(-1)
  const asking = useRef<AbortController | null>(null)

  function show(found: SongSuggestion[]) {
    setSongs(found)
    setActive(-1)
  }

  const close = useCallback(() => {
    asking.current?.abort()
    show([])
  }, [])

  useEffect(() => {
    // 保存している間に次の曲を打ち始めたとき。欄が空に戻るので、候補も消す
    const { form } = input.current!
    form?.addEventListener('reset', close)
    return () => {
      form?.removeEventListener('reset', close)
      asking.current?.abort()
    }
  }, [close])

  async function ask(text: string) {
    asking.current?.abort()
    const { signal } = (asking.current = new AbortController())
    if (text.trim().length < 2) return show([])
    await new Promise((resolve) => setTimeout(resolve, WAIT_MS))
    if (signal.aborted) return
    const found = await fetchSuggestions(text, signal)
    // 待っている間に、続きを打ったか、ほかの欄へ移っていたら、出さない
    if (!signal.aborted) show(found)
  }

  function pick(song: SongSuggestion) {
    close()
    onPick(song)
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // 変換中の矢印と Enter は、変換のためのもの（Mac の Safari は、確定の Enter を keyCode 229 で知らせる）
    if (songs.length === 0 || event.nativeEvent.isComposing || event.keyCode === 229) return
    if (event.key === 'ArrowDown') setActive((active + 1) % songs.length)
    else if (event.key === 'ArrowUp') setActive(active <= 0 ? songs.length - 1 : active - 1)
    else if (event.key === 'Enter' && active >= 0) pick(songs[active])
    else if (event.key === 'Escape') close()
    else return
    event.preventDefault()
  }

  return (
    <div className="song-title">
      <input
        {...props}
        ref={input}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={songs.length > 0}
        aria-controls={id}
        aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined}
        autoComplete="off"
        onChange={(event) => {
          onChange?.(event)
          void ask(event.target.value)
        }}
        onBlur={close}
        onKeyDown={onKeyDown}
      />
      <ul id={id} role="listbox" aria-label="曲の候補" hidden={songs.length === 0}>
        {songs.map((song, index) => (
          <li
            key={index}
            id={`${id}-${index}`}
            role="option"
            aria-selected={index === active}
            // 入力欄から離れると閉じるので、押している間は離れないようにする
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              // スマホのキーボードを閉じて、入った内容が見えるようにする。変換中の文字は、ここで確定する。選んだ曲は、そのあとに入れる
              input.current?.blur()
              pick(song)
            }}
          >
            {song.title}
            <small>{song.artist}</small>
          </li>
        ))}
      </ul>
    </div>
  )
}
