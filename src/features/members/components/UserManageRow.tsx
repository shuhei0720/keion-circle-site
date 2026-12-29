'use client'

import Link from 'next/link'
import { EMPTY_FORM_STATE, type FormAction } from '@/lib/form-state'
import { ROLE_CHOICES, roleLabel } from '@/lib/roles'
import { formatInstant } from '@/lib/wallclock'
import { FormError } from '@/components/FormError'
import { SubmitButton } from '@/components/SubmitButton'
import { useFormAction } from '@/components/useFormAction'
import { displayName, type MemberAdminRow } from '../members.types'

type Props = {
  user: MemberAdminRow
  isSelf: boolean
  actions: { changeRole: FormAction; changeNotifications: FormAction; remove: FormAction }
}

/** メンバーの管理の1行（役割の変更・お知らせメールの切り替え・削除）。失敗の文は、押したボタンのそばに出す（別の操作の結果に見えないように） */
export function UserManageRow({ user, isSelf, actions }: Props) {
  const [role, roleForm] = useFormAction(actions.changeRole, EMPTY_FORM_STATE)
  const [mail, mailForm] = useFormAction(actions.changeNotifications, EMPTY_FORM_STATE)
  const [removal, removeForm] = useFormAction(actions.remove, EMPTY_FORM_STATE)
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
              confirm={{ text: `${name} さんを削除しますか？\n出欠と日程調整の回答・曲の投票の票・コメント・いいねも消えます。準備の担当は未定に戻ります。集金の表の名前と金額、活動報告の本文に書いた名前は残ります。元に戻せません。${keepNote}`, yes: '削除する' }}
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
