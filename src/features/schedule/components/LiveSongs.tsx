import type { Song } from '../schedule.types'
import { PartLabel } from './PartLabel'

type Props = {
  songs: Song[]
  /** 終わったライブか。担当のいないパートは、これから決まるときだけ「未定」と出す */
  played: boolean
}

/** ライブの一覧に出す、演奏する曲と担当。担当に入るのは、ライブの個別ページ */
export function LiveSongs({ songs, played }: Props) {
  if (songs.length === 0) return null
  return (
    <div className="live-songs">
      <p className="live-songs-title">
        {played ? '演奏した曲' : '演奏する曲'}（{songs.length}曲）
      </p>
      <ol>
        {songs.map(({ title, parts }, index) => {
          const shown = parts.filter(({ player }) => !played || player)
          return (
            <li key={index}>
              <strong>{title || '（曲名なし）'}</strong>
              <div className="meta facts">
                {shown.length === 0 && !played && <span>担当: 未定</span>}
                {shown.map(({ instrument, player }, i) => (
                  <span key={i}>
                    <PartLabel instrument={instrument} player={player || '未定'} />
                  </span>
                ))}
              </div>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
