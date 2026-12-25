'use client'

import Link from 'next/link'
import { useActionState } from 'react'
import { EMPTY_FORM_STATE } from '@/lib/form-state'
import { ROLE_CHOICES, roleLabel } from '@/lib/roles'
import { formatInstant } from '@/lib/wallclock'
import { SubmitButton } from '@/components/SubmitButton'
import { changeNotificationsAction, changeRoleAction, removeUserAction } from '../members.actions'
import { displayName, type MemberAdminRow } from '../members.types'

/** ユーザー管理の1行（役割の変更・お知らせメールの切り替え・削除） */
export function UserManageRow({ user, isSelf }: { user: MemberAdminRow; isSelf: boolean }) {
  const [role, roleAction] = useActionState(changeRoleAction.bind(null, user.id), EMPTY_FORM_STATE)
  const [mail, mailAction] = useActionState(changeNotificationsAction.bind(null, user.id, !user.emailNotifications), EMPTY_FORM_STATE)
  const [removal, removeAction] = useActionState(removeUserAction.bind(null, user.id), EMPTY_FORM_STATE)
  const name = displayName(user)
  const error = role.error ?? mail.error ?? removal.error
  const keepNote = user.postCount > 0 ? `\n\nこの人が書いた活動報告 ${user.postCount}件は消さずに、あなたの投稿として残します。` : ''
  return (
    <li style={{ padding: '10px 0' }}>
      <div>
        <strong>
          <Link href={`/users/${user.id}`}>{name}</Link>
        </strong>
        {isSelf && <span className="meta">（あなた）</span>}
        {!user.emailVerified && <span className="tag" style={{ marginLeft: 8 }}>［メール未確認］</span>}
      </div>
      <div className="meta" style={{ wordBreak: 'break-all' }}>
        {user.email ?? 'メールアドレスなし'}
        <span className="sep">|</span>
        登録 {formatInstant(user.createdAt, 'date')}
        {user.emailVerified && !user.hasPassword && (
          <>
            <span className="sep">|</span>Google でログイン
          </>
        )}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 18px', alignItems: 'center', marginTop: 6 }}>
        {isSelf ? (
          <span>役割: {roleLabel(user.role)}</span>
        ) : (
          <form action={roleAction} style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
            <label htmlFor={`role-${user.id}`}>役割:</label>
            <select id={`role-${user.id}`} name="role" defaultValue={user.role} key={user.role} style={{ width: 'auto' }}>
              {ROLE_CHOICES.map((choice) => (
                <option key={choice} value={choice}>
                  {roleLabel(choice)}
                </option>
              ))}
            </select>
            <SubmitButton className="btn btn-small" pendingLabel="変更中…">
              変更
            </SubmitButton>
          </form>
        )}
        <form action={mailAction} style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
          <span>お知らせメール: {user.emailNotifications ? '送る' : '送らない'}</span>
          <SubmitButton className="btn btn-small" pendingLabel="…">
            {user.emailNotifications ? '止める' : '送るようにする'}
          </SubmitButton>
        </form>
        {!isSelf && (
          <form action={removeAction}>
            <SubmitButton
              className="linklike danger"
              pendingLabel="削除中…"
              confirm={`${name} さんを削除します。出欠の回答・コメント・いいねも消えます。元に戻せません。${keepNote}\n\n削除してよろしいですか？`}
            >
              このユーザーを削除
            </SubmitButton>
          </form>
        )}
      </div>
      {error && (
        <p className="note-error" role="alert">
          {error}
        </p>
      )}
    </li>
  )
}
