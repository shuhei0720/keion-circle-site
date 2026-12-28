import type { AttendanceStatus } from '../schedule.types'

const SHAPE: Record<AttendanceStatus, React.ReactNode> = {
  yes: <circle cx="12" cy="12" r="8.5" />,
  maybe: <path d="M12 4 21 19.5H3Z" />,
  no: <path d="m6 6 12 12M18 6 6 18" />,
}

/** ○ △ × の印。文字で書くと、端末ごとに大きさと太さが違うので、図で描く。読み上げる言葉は、使う側で付ける */
export function StatusMark({ status }: { status: AttendanceStatus }) {
  return (
    <svg className={`status-mark ${status}`} viewBox="0 0 24 24" aria-hidden="true">
      {SHAPE[status]}
    </svg>
  )
}
