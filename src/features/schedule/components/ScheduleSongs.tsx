import { instrumentLabel } from '../schedule.logic'
import type { Song } from '../schedule.types'

/** 課題曲の表（曲名・担当・楽譜と動画） */
export function ScheduleSongs({ songs }: { songs: Song[] }) {
  if (songs.length === 0) return null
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
                          {instrumentLabel(p.instrument)}: {p.player}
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
                      <a href={song.youtubeUrl} target="_blank" rel="noopener noreferrer">YouTube</a>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
