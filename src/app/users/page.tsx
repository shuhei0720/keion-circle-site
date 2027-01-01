import type { Metadata } from 'next'
import Link from 'next/link'
import { isAdminRole, isSiteAdminRole, roleLabel } from '@/lib/roles'
import { requireUser } from '@/lib/session'
import { siteBaseUrl } from '@/lib/notifications'
import { Avatar } from '@/components/Avatar'
import { CopyButton } from '@/components/CopyButton'
import { QrCode } from '@/components/QrCode'
import { InstrumentMarks } from '@/features/members/components/InstrumentMarks'
import { inviteText, signUpUrl } from '@/features/members/members.logic'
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
        <p className="meta" style={{ textAlign: 'right', marginBottom: 8 }}>
          <Link href="/users/manage">メンバーの管理（役割の変更・削除）»</Link>
        </p>
      )}
      <div className="table-scroll">
        <table className="grid-table" style={{ width: '100%' }}>
          <thead>
            <tr>
              <th scope="col">名前</th>
              <th scope="col">楽器</th>
            </tr>
          </thead>
          <tbody>
            {members.map((member) => (
              <tr key={member.id}>
                <th scope="row" style={{ fontWeight: 'normal', whiteSpace: 'normal', width: '58%' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Avatar url={member.avatarUrl} name={member.name} size={32} />
                    <span>
                      {/* 名前は、入る幅なら途中で折らない（入らないときは、役割の札が次の行へ回る） */}
                      <Link href={`/users/${member.id}`} style={{ display: 'inline-block' }}>
                        {displayName(member)}
                      </Link>
                      {member.id === user.id && <span className="meta nowrap">（自分）</span>}
                      {isAdminRole(member.role) && <span className="meta nowrap"> ［{roleLabel(member.role)}］</span>}
                    </span>
                  </span>
                </th>
                <td>
                  <InstrumentMarks names={member.instruments} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="meta" style={{ marginTop: 8 }}>
        自分の名前・楽器・アイコンの変更は <Link href="/profile">マイページ</Link>
      </p>

      <h2 className="section-title">新しいメンバーを招待する</h2>
      <div className="invite">
        <QrCode text={signUpUrl(siteBaseUrl())} label="登録の画面の QR コード" />
        <p>スマホのカメラで読むと、登録の画面が開きます。</p>
      </div>
      <div className="button-row">
        <CopyButton text={inviteText(siteBaseUrl())} className="btn">
          招待の文面をコピー
        </CopyButton>
      </div>
    </>
  )
}
