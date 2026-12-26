'use client'

import Link from 'next/link'
import { EMPTY_FORM_STATE } from '@/lib/form-state'
import { ROLE_CHOICES, roleLabel } from '@/lib/roles'
import { formatInstant } from '@/lib/wallclock'
import { FormError } from '@/components/FormError'
import { SubmitButton } from '@/components/SubmitButton'
import { useFormAction } from '@/components/useFormAction'
import { changeNotificationsAction, changeRoleAction, removeUserAction } from '../members.actions'
import { displayName, type MemberAdminRow } from '../members.types'

/** メンバーの管理の1行（役割の変更・お知らせメールの切り替え・削除）。失敗の文は、押したボタンのそばに出す（別の操作の結果に見えないように） */
export function UserManageRow({ user, isSelf }: { user: MemberAdminRow; isSelf: boolean }) {
  const [role, roleForm] = useFormAction(changeRoleAction.bind(null, user.id), EMPTY_FORM_STATE)
  const [mail, mailForm] = useFormAction(changeNotificationsAction.bind(null, user.id, !user.emailNotifications), EMPTY_FORM_STATE)
  const [removal, removeForm] = useFormAction(removeUserAction.bind(null, user.id), EMPTY_FORM_STATE)
  const name = displayName(user)
  const keepNote = user.postCount > 0 ? `\n\n活動報告 ${user.postCount}件は消えません。投稿者は自分に変わります。` : ''
  return (
    <li>
      <div>
        <strong>
          <Link href={`/users/${user.id}`}>{name}</Link>
        </strong>
        {isSelf && <span className="meta">（自分）</span>}
        {!user.emailVerified && <span className="tag" style={{ marginLeft: 8 }}>メール未確認</span>}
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
          <form {...roleForm} style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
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
            <FormError message={role.error} />
          </form>
        )}
        <form {...mailForm} style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
          <span>お知らせメール: {user.emailNotifications ? 'オン' : 'オフ'}</span>
          <SubmitButton className="btn btn-small" pendingLabel="…">
            {user.emailNotifications ? 'オフにする' : 'オンにする'}
          </SubmitButton>
          <FormError message={mail.error} />
        </form>
        {!isSelf && (
          <form {...removeForm}>
            <SubmitButton
              className="linklike danger"
              pendingLabel="削除中…"
              confirm={`${name} さんを削除しますか？\n出欠の回答・コメント・いいねも消えます。元に戻せません。${keepNote}`}
            >
              このユーザーを削除
            </SubmitButton>
            <FormError message={removal.error} />
          </form>
        )}
      </div>
    </li>
  )
}
