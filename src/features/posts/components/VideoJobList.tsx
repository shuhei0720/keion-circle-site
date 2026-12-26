import Link from 'next/link'
import type { ReactNode } from 'react'
import { VideoProgress } from '@/features/media/components/VideoProgress'
import type { VideoJob, VideoJobs, VideoTarget } from './useVideoJobs'

type Props<T extends VideoTarget> = {
  jobs: VideoJobs<T>
  /** ボタンの言葉（「軽くする」「移す」） */
  verb: string
  busyText: string
  /** 日付のうしろに添える説明 */
  note?: (job: VideoJob<T>) => string | null
  doneText: (job: VideoJob<T>) => ReactNode
  /** ボタンと一覧の間に出すもの */
  children?: ReactNode
}

/** 保存済みの動画を順番に処理するときの、始める・中止するボタンと一覧 */
export function VideoJobList<T extends VideoTarget>({ jobs, verb, busyText, note, doneText, children }: Props<T>) {
  const { items, rest, busy, start, stop } = jobs
  return (
    <>
      <p style={{ marginBottom: 8 }}>
        {busy ? (
          <button type="button" className="btn" onClick={stop}>
            中止
          </button>
        ) : (
          rest.length > 0 && (
            <button type="button" className="btn btn-primary" onClick={() => void start(rest)}>
              {`${rest.length === items.length ? 'すべて' : '残りを'}${verb}（${rest.length}本）`}
            </button>
          )
        )}
      </p>
      {busy && (
        <p className="note" role="status">
          {busyText}
          <strong>終わるまでこの画面を閉じないでください。</strong>
          <br />
          途中で中止しても、終わった分は残ります。
        </p>
      )}
      {children}
      {items.length > 0 && (
        <ul className="line-list" style={{ marginTop: 12 }}>
          {items.map((item) => {
            const label = `${item.postTitle} 動画 ${item.number}`
            const noteText = note?.(item)
            return (
              <li key={item.url}>
                {/* 処理中に押しても止まらないように、別のタブで開く */}
                <Link href={`/posts/${item.postId}`} target={busy ? '_blank' : undefined}>
                  {item.postTitle}
                </Link>{' '}
                の動画 {item.number}
                {(item.state === 'idle' || item.state === 'failed') && !busy && (
                  <>
                    <span className="sep">|</span>
                    <button type="button" className="linklike" onClick={() => void start([item])} aria-label={`${label} を${verb}`}>
                      {verb}
                    </button>
                  </>
                )}
                <div className="meta">
                  {item.dateText}
                  {noteText && ` ・ ${noteText}`}
                  {item.state === 'waiting' && ' ・ 順番待ち'}
                </div>
                {item.state === 'working' && <VideoProgress name={label} progress={item.progress} />}
                {item.state === 'done' && <p role="status">{doneText(item)}</p>}
                {item.state === 'failed' && (
                  <div className="note-error" role="alert">
                    {item.error}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
