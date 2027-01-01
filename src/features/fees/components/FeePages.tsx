// 集金の表のページ（個別・作成・編集）。
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { cache } from 'react'
import { NotFoundError } from '@/lib/errors'
import { siteBaseUrl } from '@/lib/notifications'
import { isAdminRole } from '@/lib/roles'
import { requireUser, type Actor } from '@/lib/session'
import { cutText } from '@/lib/text'
import { dayKey, formatInstant, formatWallClock } from '@/lib/wallclock'
import { ActionForm } from '@/components/ActionForm'
import { RichText } from '@/components/RichText'
import { CopyButton } from '@/components/CopyButton'
import { KeepInput } from '@/components/KeepInput'
import { SubmitButton } from '@/components/SubmitButton'
import { listActiveMembers } from '@/features/members/members.service'
import { displayName, type PersonRef } from '@/features/members/members.types'
import { isScheduleKind } from '@/features/schedule/schedule.logic'
import { ScheduleChoices } from '@/features/schedule/components/ScheduleChoices'
import { listAttendedSchedules } from '@/features/schedule/schedule-choices.service'
import { getSchedule } from '@/features/schedule/schedule.service'
import { deleteFeeSheetAction, settleFeeEntryAction } from '../fees.actions'
import { DIRECTION_LABEL, SETTLED_LABEL, UNSETTLED_LABEL, buildFeeReminderText, canSettle, commonAmount, feeTotals, formatYen, guestLine, settlerName } from '../fees.logic'
import { getFeeSheet, listLastGuests } from '../fees.service'
import type { FeeEntry, FeeSheetDetail } from '../fees.types'
import { FeeSheetForm, type FeeFormMember } from './FeeSheetForm'

/** 題名と本文で2回読まないように、1回の表示の間は覚えておく */
const feeSheetOrNotFound = cache(async (user: Actor, id: string): Promise<FeeSheetDetail> => {
  try {
    return await getFeeSheet(user, id)
  } catch (err) {
    if (err instanceof NotFoundError) notFound()
    throw err
  }
})

export async function feeSheetTitle(id: string): Promise<string> {
  return (await feeSheetOrNotFound(await requireUser(`/fees/${id}`), id)).title
}

function EntryRow({ sheet, entry, viewer }: { sheet: FeeSheetDetail; entry: FeeEntry; viewer: { id: string; isAdmin: boolean } }) {
  const allowed = canSettle(viewer, sheet.direction, entry, !entry.settledAt)
  return (
    <tr className={entry.settledAt ? 'cell-yes' : undefined}>
      <th scope="row">{entry.name}</th>
      <td className="fee-number">{formatYen(entry.amount)}</td>
      <td>
        {entry.settledAt ? (
          <>
            {SETTLED_LABEL[sheet.direction]}
            <span className="meta">
              　<span className="no-break">{formatInstant(entry.settledAt, 'slashDate')}</span> <span style={{ display: 'inline-block' }}>{settlerName(entry)}</span>
            </span>
          </>
        ) : (
          UNSETTLED_LABEL[sheet.direction]
        )}
        {allowed && (
          <ActionForm action={settleFeeEntryAction.bind(null, sheet.id, entry.id, entry.amount, !entry.settledAt)} style={{ display: 'inline' }}>
            {' '}
            {entry.settledAt ? (
              <SubmitButton className="linklike" ariaLabel={`${entry.name} の${SETTLED_LABEL[sheet.direction]}を取り消す`} confirm={{ text: `${entry.name} さんを「${UNSETTLED_LABEL[sheet.direction]}」に戻しますか？`, yes: '戻す' }}>
                取り消す
              </SubmitButton>
            ) : (
              <SubmitButton className="btn btn-small" ariaLabel={`${entry.name} の${formatYen(entry.amount)}を受け取った`}>
                受け取った
              </SubmitButton>
            )}
          </ActionForm>
        )}
      </td>
    </tr>
  )
}

/** 個別ページ */
export async function FeeSheetDetailPage({ id }: { id: string }) {
  const user = await requireUser(`/fees/${id}`)
  const sheet = await feeSheetOrNotFound(user, id)
  const viewer = { id: user.id, isAdmin: isAdminRole(user.role) }
  const totals = feeTotals(sheet.entries)
  const collect = sheet.direction === 'collect'
  return (
    <article className="entry">
      <p className="entry-date">
        <span className="tag">{DIRECTION_LABEL[sheet.direction]}</span>
        <span className="sep">|</span>
        {displayName(sheet.createdBy)} が {formatInstant(sheet.createdAt, 'shortDate')} に作成
      </p>
      <h1 className="entry-title">{sheet.title}</h1>
      <div className="entry-body">
        <RichText text={sheet.note} />
        {sheet.deadline && (
          <p className="meta facts">
            <span>期限: {formatWallClock(sheet.deadline, 'shortDate')}</span>
          </p>
        )}
      </div>

      <section>
        <h2 className="section-title">{collect ? '払う人' : '受け取る人'}</h2>
        <div className="table-scroll">
          <table className="grid-table fee-table">
            <thead>
              <tr>
                <th scope="col">名前</th>
                <th scope="col">金額</th>
                <th scope="col">状態</th>
              </tr>
            </thead>
            <tbody>
              {sheet.entries.map((entry) => (
                <EntryRow key={entry.id} sheet={sheet} entry={entry} viewer={viewer} />
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">合計</th>
                <td className="fee-number">{formatYen(totals.total)}</td>
                <td>
                  {totals.restCount === 0 ? (
                    '全員済み'
                  ) : (
                    <>
                      <span className="nowrap">済み {formatYen(totals.settled)}</span> <span className="nowrap">残り {totals.restCount}名・{formatYen(totals.rest)}</span>
                    </>
                  )}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="meta">{collect ? '「受け取った」は、お金を受け取った管理者が押します。' : '「受け取った」は、受け取った本人か管理者が押します。'}</p>
        {viewer.isAdmin && sheet.entries.some((entry) => !entry.settledAt && entry.userId !== viewer.id) && (
          <div className="button-row">
            <CopyButton text={buildFeeReminderText(sheet, `${siteBaseUrl()}/fees/${sheet.id}`, viewer.id)} className="btn">
              文面をコピー
            </CopyButton>
          </div>
        )}
      </section>

      {viewer.isAdmin && (
        <div className="entry-footer">
          <Link href={`/fees/${sheet.id}/edit`}>編集</Link>
          <span className="sep">|</span>
          <ActionForm action={deleteFeeSheetAction.bind(null, sheet.id)} style={{ display: 'inline' }}>
            <SubmitButton className="linklike danger" confirm={{ text: 'この集金の表を削除しますか？\nだれが済んだかの記録も消えます。', yes: '削除する' }}>
              この表を削除
            </SubmitButton>
          </ActionForm>
        </div>
      )}
      <p>
        <Link href="/fees">« 集金の一覧へ</Link>
      </p>
    </article>
  )
}

/** 予定から作るときの、題名と参加した人。`from` は `event:<ID>` の形 */
async function fromSchedule(user: Actor, from: unknown): Promise<{ title: string; userIds: Set<string> }> {
  const [kind, id] = typeof from === 'string' ? from.split(':') : []
  if (!isScheduleKind(kind) || !id) return { title: '', userIds: new Set() }
  const schedule = await getSchedule(user, kind, id).catch((err) => {
    if (err instanceof NotFoundError) return null
    throw err
  })
  if (!schedule) return { title: '', userIds: new Set() }
  const day = schedule.date ? `${formatWallClock(schedule.date, 'shortDate')} ` : ''
  return { title: cutText(`${day}${schedule.title}`, 100), userIds: new Set(schedule.attendees.flatMap(({ user, status }) => (status === 'yes' ? [user.id] : []))) }
}

const formMember = (member: PersonRef, over: Partial<FeeFormMember> = {}): FeeFormMember => ({ id: member.id, name: displayName(member), chosen: false, amount: '', ...over })

export async function FeeSheetNewPage({ from }: { from: unknown }) {
  const user = await requireUser('/fees/new')
  if (!isAdminRole(user.role)) redirect('/fees')
  const [members, schedule, choices, lastGuests] = await Promise.all([listActiveMembers(), fromSchedule(user, from), listAttendedSchedules(user, new Date()), listLastGuests(user)])
  return (
    <>
      <h1 className="page-title">集金の表を作る</h1>
      <ScheduleChoices label="予定から作る" items={choices} hrefOf={(item) => `/fees/new?from=${item.kind}:${item.id}`} />
      <KeepInput name="fee" userId={user.id} notice="new">
        <FeeSheetForm
          chosenFrom={String(from)}
          lastGuests={lastGuests}
          defaults={{ editing: null, title: schedule.title, direction: 'collect', note: '', deadline: '', amount: '', guests: '' }}
          members={members.map((member) => formMember(member, { chosen: schedule.userIds.has(member.id) }))}
          cancelHref="/fees"
        />
      </KeepInput>
    </>
  )
}

export async function FeeSheetEditPage({ id }: { id: string }) {
  const user = await requireUser(`/fees/${id}/edit`)
  const sheet = await feeSheetOrNotFound(user, id)
  if (!isAdminRole(user.role)) redirect(`/fees/${id}`)
  const common = commonAmount(sheet.entries)
  const ownAmount = (entry: FeeEntry) => (entry.amount === common ? '' : String(entry.amount))
  const [settled, waiting] = [sheet.entries.filter((entry) => entry.settledAt), sheet.entries.filter((entry) => !entry.settledAt)]
  const settledIds = new Set(settled.map((entry) => entry.userId))
  const members = (await listActiveMembers())
    .filter((member) => !settledIds.has(member.id))
    .map((member) => {
      const entry = waiting.find(({ userId }) => userId === member.id)
      return formMember(member, entry && { chosen: true, amount: ownAmount(entry) })
    })
  return (
    <>
      <h1 className="page-title">集金の表の編集</h1>
      <KeepInput name="fee" userId={user.id} notice="edit">
        <FeeSheetForm
          defaults={{
            editing: { id: sheet.id, version: sheet.version },
            title: sheet.title,
            direction: sheet.direction,
            note: sheet.note ?? '',
            deadline: sheet.deadline ? dayKey(sheet.deadline) : '',
            amount: common === null ? '' : String(common),
            guests: waiting.flatMap((entry) => (entry.userId ? [] : [guestLine(entry, ownAmount(entry) === '')])).join('\n'),
          }}
          members={members}
          settled={settled.map(({ id: entryId, name, amount }) => ({ id: entryId, label: `${name} ${formatYen(amount)}` }))}
          cancelHref={`/fees/${sheet.id}`}
        />
      </KeepInput>
    </>
  )
}
