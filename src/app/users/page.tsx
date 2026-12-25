import type { Metadata } from 'next'
import Link from 'next/link'
import { isAdminRole, isSiteAdminRole, roleLabel } from '@/lib/roles'
import { requireUser } from '@/lib/session'
import { Avatar } from '@/components/Avatar'
import { listMemberProfiles } from '@/features/members/members.service'
import { displayName } from '@/features/members/members.types'

export const metadata: Metadata = { title: 'メンバー' }

export default async function MembersPage() {
  const user = await requireUser('/users')
  const members = await listMemberProfiles()
  return (
    <>
      <h1 className="page-title">メンバー（{members.length}名）</h1>
      {isSiteAdminRole(user.role) && (
        <p className="meta" style={{ textAlign: 'right' }}>
          <Link href="/users/manage">ユーザー管理（役割の変更・削除）»</Link>
        </p>
      )}
      <div className="table-scroll">
        <table className="grid-table" style={{ width: '100%' }}>
          <thead>
            <tr>
              <th scope="col" style={{ textAlign: 'left' }}>
                名前
              </th>
              <th scope="col" style={{ textAlign: 'left' }}>
                楽器
              </th>
            </tr>
          </thead>
          <tbody>
            {members.map((member) => (
              <tr key={member.id}>
                <th scope="row" style={{ textAlign: 'left', fontWeight: 'normal' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Avatar url={member.avatarUrl} name={member.name} size={32} />
                    <span>
                      <Link href={`/users/${member.id}`}>{displayName(member)}</Link>
                      {member.id === user.id && <span className="meta">（あなた）</span>}
                      {isAdminRole(member.role) && <span className="tag">{roleLabel(member.role)}</span>}
                    </span>
                  </span>
                </th>
                <td>{member.instruments.length > 0 ? member.instruments.join('、') : <span className="meta">未登録</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="meta">
        自分の名前・楽器・アイコンは <Link href="/profile">マイページ</Link> で変えられます。
      </p>
    </>
  )
}
