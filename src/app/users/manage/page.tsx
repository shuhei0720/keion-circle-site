import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { isSiteAdminRole } from '@/lib/roles'
import { requireUser } from '@/lib/session'
import { UserManageRow } from '@/features/members/components/UserManageRow'
import { changeNotificationsAction, changeRoleAction, removeUserAction } from '@/features/members/members.actions'
import { listUsersForAdmin } from '@/features/members/members.service'

export const metadata: Metadata = { title: 'メンバーの管理' }

export default async function UserManagePage() {
  const user = await requireUser('/users/manage')
  // サイト管理者以外には、ページがあること自体を見せない
  if (!isSiteAdminRole(user.role)) notFound()
  const users = await listUsersForAdmin(user)
  const unverified = users.filter((row) => !row.emailVerified).length
  return (
    <>
      <h1 className="page-title">メンバーの管理（{users.length}名）</h1>
      <p className="note-plain">
        役割: <strong>メンバー</strong>＝閲覧・出欠・日程調整 ／ <strong>管理者</strong>＝予定と活動報告の作成・編集 ／ <strong>サイト管理者</strong>＝この画面を使える
        {unverified > 0 && (
          <>
            <br />
            「メール未確認」の {unverified}名は、登録のメールのリンクを開いていないためログインできません。
          </>
        )}
      </p>
      <ul className="line-list">
        {users.map((row) => (
          <UserManageRow
            key={row.id}
            user={row}
            isSelf={row.id === user.id}
            actions={{
              changeRole: changeRoleAction.bind(null, row.id),
              changeNotifications: changeNotificationsAction.bind(null, row.id, !row.emailNotifications),
              remove: removeUserAction.bind(null, row.id),
            }}
          />
        ))}
      </ul>
      <p style={{ marginTop: 20 }}>
        <Link href="/users">« メンバーの一覧へ</Link>
      </p>
    </>
  )
}
