import Link from 'next/link'
import { siteBaseUrl } from '@/lib/notifications'
import { isAdminRole } from '@/lib/roles'
import type { Actor } from '@/lib/session'
import { daysUntil, formatPeriod, hasPassed, isPastDay } from '@/lib/wallclock'
import { ActionForm } from '@/components/ActionForm'
import { CommentForm } from '@/components/CommentForm'
import { CommentList } from '@/components/CommentList'
import { CopyButton } from '@/components/CopyButton'
import { KeepInput } from '@/components/KeepInput'
import { RichText } from '@/components/RichText'
import { SubmitButton } from '@/components/SubmitButton'
import { displayName, type PersonRef } from '@/features/members/members.types'
import { addScheduleCommentAction, answerAttendanceAction, answerAttendanceForAction, deleteScheduleAction, deleteScheduleCommentAction } from '../schedule.actions'
import { afterPartyLabel } from '../after-party.logic'
import { ATTENDANCE_REMINDER, buildAttendanceReminderText } from '../notices.logic'
import { KIND_LABEL, STATUS_LABEL, STATUS_MARK, buildScheduleCopyText, googleCalendarUrl, scheduleListPath, schedulePath, unansweredAttendance } from '../schedule.logic'
import { ATTENDANCE_STATUSES, type AttendanceStatus, type ScheduleDetail } from '../schedule.types'
import type { ScheduleTask } from '../tasks.types'
import { AttendanceButtons } from './AttendanceButtons'
import { ProxyAttendanceForm } from './ProxyAttendanceForm'
import { ScheduleSongs } from './ScheduleSongs'
import { ScheduleTasks } from './ScheduleTasks'

type Props = {
  schedule: ScheduleDetail
  viewer: Actor
  /** 出欠を答える対象のメンバー全員（未回答者を出すため） */
  members: PersonRef[]
  tasks: ScheduleTask[]
  /** 日程調整に、サイトへ登録せずに答えていた人 */
  guests: { name: string; status: AttendanceStatus }[]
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

/** 予定の個別ページの中身（練習・ライブ共通） */
export function ScheduleDetailView({ schedule, viewer, members, tasks, guests }: Props) {
  const admin = isAdminRole(viewer.role)
  const path = schedulePath(schedule.kind, schedule.id)
  const detailUrl = `${siteBaseUrl()}${path}`
  const now = new Date()
  // 始まった予定は報告を書ける。出欠は、その日のうちは答えられる（遅れて参加する人や、当日の変更のため）
  const started = schedule.date !== null && hasPassed(schedule.date, now)
  const closed = schedule.date !== null && isPastDay(schedule.date, now)
  const answers = new Map(schedule.attendees.map((a) => [a.user.id, a.status]))
  const unanswered = unansweredAttendance(members, schedule.attendees)
  // 催促する相手。催促は、見ている人がほかの人へ送るものなので、本人は入れない
  const toRemind = unanswered.filter((member) => member.id !== viewer.id)
  // 代わりに出欠を入れる相手。未回答の人を先に並べる
  const others = [...unanswered, ...members.filter((member) => answers.has(member.id))]
    .filter((member) => member.id !== viewer.id)
    .map((user) => ({ user, status: answers.get(user.id) ?? null }))

  return (
    <article className="entry">
      {/* 管理者の「編集」は、出欠・準備・コメントを送った先でなく、いちばん上に置く。題名の横だと題名が折れるので、日時の行の右に置く */}
      <div className="title-row">
        <p className="entry-date">
          <span className="tag">{KIND_LABEL[schedule.kind]}</span> {schedule.date ? formatPeriod(schedule.date, schedule.endsAt) : '日時未定'}
        </p>
        {admin && <Link href={`${path}/edit`}>編集</Link>}
      </div>
      <h1 className="entry-title">{schedule.title}</h1>

      <table className="grid-table" style={{ margin: '12px 0' }}>
        <tbody>
          <tr>
            <th scope="row" style={{ width: '5.5em' }}>
              日時
            </th>
            <td>
              {schedule.date ? formatPeriod(schedule.date, schedule.endsAt) : '日時未定'}
              {schedule.date && !started && (
                <div className="meta">
                  カレンダーに追加:{' '}
                  <a className="nowrap" href={googleCalendarUrl({ title: schedule.title, date: schedule.date, endsAt: schedule.endsAt, location: schedule.location }, detailUrl)} target="_blank" rel="noopener noreferrer">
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
          {schedule.afterParty !== null && (
            <tr>
              <th scope="row">懇親会</th>
              <td>{afterPartyLabel(schedule.afterParty)}</td>
            </tr>
          )}
        </tbody>
      </table>

      {closed ? (
        <p className="meta">終了した予定です。</p>
      ) : (
        <div className="own-attendance">
          <strong>自分の出欠{schedule.myStatus === null && '（未回答）'}</strong>
          <AttendanceButtons action={answerAttendanceAction.bind(null, schedule.kind, schedule.id)} current={schedule.myStatus} label={schedule.title} />
        </div>
      )}
      {(schedule.reportPostId || (admin && started)) && (
        <div className="button-row">
          {schedule.reportPostId ? (
            <Link className="btn" href={`/posts/${schedule.reportPostId}`}>
              活動報告を読む
            </Link>
          ) : (
            <Link className="btn btn-primary" href={schedule.draftPostId ? `/posts/${schedule.draftPostId}/edit` : `${path}/report`}>
              {schedule.draftPostId ? '下書きを編集' : '活動報告を書く'}
            </Link>
          )}
        </div>
      )}

      {schedule.content && (
        <div className="entry-body">
          <RichText text={schedule.content} />
        </div>
      )}

      <ScheduleSongs songs={schedule.songs} joining={schedule.kind === 'event' && !closed ? { eventId: schedule.id, playerName: viewer.name?.trim() ?? '' } : null} />

      <section>
        <h2 className="section-title">メンバーの出欠</h2>
        <table className="grid-table">
          <tbody>
            {ATTENDANCE_STATUSES.map((status) => {
              const people = schedule.attendees.filter((a) => a.status === status).map((a) => a.user)
              const unregistered = guests.filter((guest) => guest.status === status).map((guest) => guest.name)
              return (
                <tr key={status}>
                  <th scope="row" className={`cell-${status}`} style={{ width: '7.5em', whiteSpace: 'nowrap' }}>
                    {STATUS_MARK[status]} {STATUS_LABEL[status]}（{people.length}）
                  </th>
                  <td>
                    {(people.length > 0 || unregistered.length === 0) && <Names people={people} />}
                    {unregistered.length > 0 && <div>登録していない人（{unregistered.length}）: {unregistered.join('、')}</div>}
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
        {!started && toRemind.length > 0 && (
          <div className="button-row">
            <CopyButton text={buildAttendanceReminderText(schedule, toRemind.map((member) => displayName(member)), detailUrl)} className="btn">
              催促の文面をコピー
            </CopyButton>
          </div>
        )}
        {unanswered.length > 0 && schedule.date && daysUntil(schedule.date, now) > ATTENDANCE_REMINDER.first && (
          <p className="meta">未回答の人には、{ATTENDANCE_REMINDER.first}日前の18時台にメールが届きます（お知らせメールを止めている人を除く）。</p>
        )}
        {admin && schedule.attendees.some((a) => a.status === 'yes') && (
          <p>
            <Link href={`/fees/new?from=${schedule.kind}:${schedule.id}`}>参加する人から集金する »</Link>
          </p>
        )}
        {admin && !closed && others.length > 0 && (
          <KeepInput name="proxy" userId={viewer.id} notice="unsent">
            <ProxyAttendanceForm action={answerAttendanceForAction.bind(null, schedule.kind, schedule.id)} members={others} />
          </KeepInput>
        )}
      </section>

      <ScheduleTasks target={{ kind: schedule.kind, id: schedule.id }} tasks={tasks} viewer={viewer} members={members} />

      <section id="comments">
        <h2 className="section-title">コメント ({schedule.comments.length})</h2>
        <CommentList comments={schedule.comments} viewer={viewer} deleteAction={deleteScheduleCommentAction} />
        <KeepInput name="comment" userId={viewer.id}>
          <CommentForm action={addScheduleCommentAction.bind(null, schedule.kind, schedule.id)} />
        </KeepInput>
      </section>

      {!closed && (
        <section>
          <h2 className="section-title">メンバーに知らせる</h2>
          <div className="button-row">
            <CopyButton text={buildScheduleCopyText(schedule, detailUrl)} className="btn">
              案内文をコピー
            </CopyButton>
          </div>
        </section>
      )}

      {admin && (
        <div className="entry-footer">
          登録: {displayName(schedule.createdBy)}
          <span className="sep">|</span>
          <Link href={`${schedulePath(schedule.kind, 'new')}?from=${schedule.id}`}>この予定をもとに登録</Link>
          <span className="sep">|</span>
          <ActionForm action={deleteScheduleAction.bind(null, schedule.kind, schedule.id)} style={{ display: 'inline' }}>
            <SubmitButton className="linklike danger" confirm={{ text: `この予定を削除しますか？\n出欠・準備・コメントも消えます。${closed ? '' : '\nメンバーに取り消しのメールが届きます。'}`, yes: '削除する' }}>
              この予定を削除
            </SubmitButton>
          </ActionForm>
        </div>
      )}

      <p style={{ marginTop: 24 }}>
        <Link href={scheduleListPath(schedule.kind)}>« {KIND_LABEL[schedule.kind]}の一覧へ</Link>
      </p>
    </article>
  )
}
