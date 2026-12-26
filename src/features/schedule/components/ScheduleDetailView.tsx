import Link from 'next/link'
import { siteBaseUrl } from '@/lib/notifications'
import { isAdminRole } from '@/lib/roles'
import type { Actor } from '@/lib/session'
import { formatWallClock, hasPassed, isPastDay } from '@/lib/wallclock'
import { ActionForm } from '@/components/ActionForm'
import { CommentForm } from '@/components/CommentForm'
import { CommentList } from '@/components/CommentList'
import { CopyButton } from '@/components/CopyButton'
import { RichText } from '@/components/RichText'
import { SubmitButton } from '@/components/SubmitButton'
import { displayName, type PersonRef } from '@/features/members/members.types'
import { addScheduleCommentAction, answerAttendanceAction, deleteScheduleAction, deleteScheduleCommentAction } from '../schedule.actions'
import { KIND_LABEL, STATUS_LABEL, STATUS_MARK, buildScheduleCopyText, googleCalendarUrl, instrumentLabel, schedulePath } from '../schedule.logic'
import { ATTENDANCE_STATUSES, type ScheduleDetail } from '../schedule.types'
import { AttendanceButtons } from './AttendanceButtons'

type Props = {
  schedule: ScheduleDetail
  viewer: Actor
  /** 出欠を答える対象のメンバー全員（未回答者を出すため） */
  members: PersonRef[]
}

function Names({ people }: { people: PersonRef[] }) {
  if (people.length === 0) return <span className="meta">なし</span>
  return (
    <>
      {people.map((person, index) => (
        <span key={person.id}>
          {index > 0 && '、'}
          <Link href={`/users/${person.id}`}>{displayName(person)}</Link>
        </span>
      ))}
    </>
  )
}

/** 予定の個別ページの中身（活動・イベント共通） */
export function ScheduleDetailView({ schedule, viewer, members }: Props) {
  const admin = isAdminRole(viewer.role)
  const path = schedulePath(schedule.kind, schedule.id)
  const detailUrl = `${siteBaseUrl()}${path}`
  const now = new Date()
  // 始まった予定は報告を書ける。出欠は、その日のうちは答えられる（遅れて参加する人や、当日の変更のため）
  const started = schedule.date !== null && hasPassed(schedule.date, now)
  const closed = schedule.date !== null && isPastDay(schedule.date, now)
  const answered = new Set(schedule.attendees.map((a) => a.user.id))
  const unanswered = members.filter((member) => !answered.has(member.id))

  return (
    <article className="entry">
      <p className="entry-date">
        <span className="tag">{KIND_LABEL[schedule.kind]}</span> {schedule.date ? formatWallClock(schedule.date, 'full') : '日時未定'}
      </p>
      <h1 className="entry-title">{schedule.title}</h1>

      <table className="grid-table" style={{ margin: '12px 0' }}>
        <tbody>
          <tr>
            <th scope="row" style={{ width: '5.5em' }}>
              日時
            </th>
            <td>
              {schedule.date ? formatWallClock(schedule.date, 'full') : '日時未定'}
              {schedule.date && !started && (
                <div className="meta">
                  カレンダーに追加:{' '}
                  <a className="nowrap" href={googleCalendarUrl({ title: schedule.title, date: schedule.date, location: schedule.location }, detailUrl)} target="_blank" rel="noopener noreferrer">
                    Google カレンダー
                  </a>
                  <span className="sep">|</span>
                  <a className="nowrap" href={`/api/schedule/ics?kind=${schedule.kind}&id=${schedule.id}`}>
                    iPhone など
                  </a>
                </div>
              )}
            </td>
          </tr>
          <tr>
            <th scope="row">場所</th>
            <td>
              {schedule.location ?? <span className="meta">未定</span>}
              {schedule.locationUrl && (
                <>
                  {' '}
                  （<a href={schedule.locationUrl} target="_blank" rel="noopener noreferrer">地図</a>）
                </>
              )}
            </td>
          </tr>
        </tbody>
      </table>

      {schedule.content && (
        <div className="entry-body">
          <RichText text={schedule.content} />
        </div>
      )}

      {schedule.songs.length > 0 && (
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
                {schedule.songs.map((song, index) => (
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
      )}

      <section>
        <h2 className="section-title">出欠</h2>
        {closed ? (
          <p className="meta">終了した予定です。</p>
        ) : (
          <div>
            自分の出欠:{' '}
            <AttendanceButtons action={answerAttendanceAction.bind(null, schedule.kind, schedule.id)} current={schedule.myStatus} label={schedule.title} />
            {schedule.myStatus === null && <span className="meta">　未回答</span>}
          </div>
        )}
        <table className="grid-table" style={{ marginTop: 10 }}>
          <tbody>
            {ATTENDANCE_STATUSES.map((status) => {
              const people = schedule.attendees.filter((a) => a.status === status).map((a) => a.user)
              return (
                <tr key={status}>
                  <th scope="row" className={`cell-${status}`} style={{ width: '7.5em', whiteSpace: 'nowrap' }}>
                    {STATUS_MARK[status]} {STATUS_LABEL[status]}（{people.length}）
                  </th>
                  <td>
                    <Names people={people} />
                  </td>
                </tr>
              )
            })}
            {!closed && (
              <tr>
                <th scope="row" style={{ whiteSpace: 'nowrap' }}>
                  未回答（{unanswered.length}）
                </th>
                <td>
                  <Names people={unanswered} />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      <div className="button-row" style={{ marginTop: 14 }}>
        <CopyButton text={buildScheduleCopyText(schedule, detailUrl)} className="btn">
          LINE 用の案内文をコピー
        </CopyButton>
        {schedule.reportPostId && (
          <Link className="btn" href={`/posts/${schedule.reportPostId}`}>
            活動報告を読む
          </Link>
        )}
        {admin && started && !schedule.reportPostId && (
          <Link className="btn btn-primary" href={schedule.draftPostId ? `/posts/${schedule.draftPostId}/edit` : `${path}/report`}>
            {schedule.draftPostId ? '下書きを編集' : '活動報告を書く'}
          </Link>
        )}
      </div>

      {admin && (
        <div className="entry-footer">
          登録: {displayName(schedule.createdBy)}
          <span className="sep">|</span>
          <Link href={`${path}/edit`}>編集</Link>
          <span className="sep">|</span>
          <ActionForm action={deleteScheduleAction.bind(null, schedule.kind, schedule.id)} style={{ display: 'inline' }}>
            <SubmitButton className="linklike danger" confirm={'この予定を削除しますか？\n出欠とコメントも消えます。'}>
              この予定を削除
            </SubmitButton>
          </ActionForm>
        </div>
      )}

      <section id="comments">
        <h2 className="section-title">コメント ({schedule.comments.length})</h2>
        <CommentList comments={schedule.comments} viewer={viewer} deleteAction={deleteScheduleCommentAction} />
        <CommentForm action={addScheduleCommentAction.bind(null, schedule.kind, schedule.id)} />
      </section>

      <p style={{ marginTop: 24 }}>
        <Link href="/schedule">« 予定の一覧へ</Link>
      </p>
    </article>
  )
}
