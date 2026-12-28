import { ActionForm } from '@/components/ActionForm'
import { SubmitButton } from '@/components/SubmitButton'
import { ownPartKey } from '../event-songs.logic'
import { joinEventSongAction, leaveEventSongAction } from '../schedule.actions'
import { instrumentName, songLinkLabel } from '../schedule.logic'
import type { Song } from '../schedule.types'
import { JoinSongForm } from './JoinSongForm'
import { PartLabel } from './PartLabel'

type Props = {
  songs: Song[]
  /** 担当に入れるとき（終わっていないライブ）だけ渡す。playerName は、見ている人の名前（未設定なら空文字） */
  joining: { eventId: string; playerName: string } | null
}

/** 課題曲の表（曲名・担当・楽譜と動画） */
export function ScheduleSongs({ songs, joining }: Props) {
  if (songs.length === 0) return null
  const isOwn = (player: string) => Boolean(joining?.playerName) && player === joining?.playerName
  return (
    <section>
      <h2 className="section-title">課題曲</h2>
      <div className="table-scroll">
        <table className="grid-table">
          <thead>
            <tr>
              <th scope="col">曲名</th>
              <th scope="col">担当</th>
              <th scope="col">資料</th>
            </tr>
          </thead>
          <tbody>
            {songs.map((song, index) => (
              <tr key={index}>
                <td>{song.title || <span className="meta">（曲名なし）</span>}</td>
                <td>
                  {song.parts.filter((p) => p.player).length === 0 ? (
                    <span className="meta">未定</span>
                  ) : (
                    song.parts
                      .filter((p) => p.player)
                      .map((p, i) => (
                        <div key={i}>
                          <PartLabel {...p} />
                          {joining && isOwn(p.player) && (
                            <ActionForm action={leaveEventSongAction.bind(null, joining.eventId, { index, title: song.title }, p.instrument)} style={{ display: 'inline' }}>
                              {' '}
                              <SubmitButton className="linklike" ariaLabel={`${song.title} の${instrumentName(p.instrument)}から外れる`}>
                                外れる
                              </SubmitButton>
                            </ActionForm>
                          )}
                        </div>
                      ))
                  )}
                </td>
                <td>
                  {song.sheetUrl && (
                    <div>
                      <a href={song.sheetUrl} target="_blank" rel="noopener noreferrer">楽譜</a>
                    </div>
                  )}
                  {song.youtubeUrl && (
                    <div>
                      <a href={song.youtubeUrl} target="_blank" rel="noopener noreferrer">{songLinkLabel(song.youtubeUrl)}</a>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {joining && (
        <JoinSongForm
          action={joinEventSongAction.bind(null, joining.eventId)}
          titles={songs.map((song) => song.title)}
          usual={songs.flatMap(({ parts }) => parts).findLast((p) => isOwn(p.player))?.instrument ?? ''}
          own={songs.flatMap(({ title, parts }, index) => parts.filter((p) => isOwn(p.player)).map((p) => ownPartKey({ index, title }, p.instrument)))}
        />
      )}
    </section>
  )
}
