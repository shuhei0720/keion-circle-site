import { ForbiddenError, NotFoundError, ValidationError } from '@/lib/errors'
import { imagePublicBase } from '@/lib/storage-urls'
import { createPostAsAdmin, getPost } from '@/features/posts/posts.service'
import { answerAttendance, createScheduleAsAdmin, getSchedule } from '@/features/schedule/schedule.service'
import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import {
  changeNotifications,
  changeRole,
  getMemberProfile,
  getOwnProfile,
  listActiveMembers,
  listNotificationRecipients,
  listUsersForAdmin,
  removeOwnAvatar,
  unusedAvatars,
  removeUser,
  saveOwnAvatar,
} from '../members.service'
import { saveOwnProfile } from '../profile.service'

afterAll(async () => {
  await cleanUpTestData()
  await prisma.$disconnect()
})

describe('メンバーの管理（サイト管理者だけ）', () => {
  it('管理者（admin）とメンバーは、一覧も役割の変更も削除もできない', async () => {
    const admin = await createTestUser('admin')
    const member = await createTestUser('member')
    const target = await createTestUser('member')
    for (const actor of [admin, member]) {
      await expect(listUsersForAdmin(actor)).rejects.toThrow(ForbiddenError)
      await expect(changeRole(actor, target.id, 'admin')).rejects.toThrow(ForbiddenError)
      await expect(changeNotifications(actor, target.id, true)).rejects.toThrow(ForbiddenError)
      await expect(removeUser(actor, target.id)).rejects.toThrow(ForbiddenError)
    }
    expect((await getMemberProfile(target.id)).role).toBe('member')
  })

  it('サイト管理者は役割を変えられる。自分の役割と、知らない役割には変えられない', async () => {
    const siteAdmin = await createTestUser('site_admin')
    const target = await createTestUser('member')
    await changeRole(siteAdmin, target.id, 'admin')
    expect((await getMemberProfile(target.id)).role).toBe('admin')
    await expect(changeRole(siteAdmin, siteAdmin.id, 'member')).rejects.toThrow(ForbiddenError)
    await expect(changeRole(siteAdmin, target.id, 'owner')).rejects.toThrow(ValidationError)
    await expect(changeRole(siteAdmin, 'no-such-user', 'admin')).rejects.toThrow(NotFoundError)
  })

  it('一覧にはメール未確認の人も出るが、パスワードのハッシュ値は含めない', async () => {
    const siteAdmin = await createTestUser('site_admin')
    const unverified = await createTestUser('member', { verified: false, passwordHash: '$2a$10$dummyhashdummyhashdummyhashdummyhashdummyhashdummyha' })
    const row = (await listUsersForAdmin(siteAdmin)).find((u) => u.id === unverified.id)
    expect(row).toMatchObject({ email: unverified.email, emailVerified: false, hasPassword: true, postCount: 0 })
    expect(JSON.stringify(row)).not.toContain('$2a$')
  })

  it('メール未確認の人は、出欠表や参加者の選択に出さない', async () => {
    const unverified = await createTestUser('member', { verified: false })
    const verified = await createTestUser('member')
    const ids = (await listActiveMembers()).map((m) => m.id)
    expect(ids).toContain(verified.id)
    expect(ids).not.toContain(unverified.id)
  })

  it('ユーザーを削除しても、その人が書いた活動報告は操作した管理者に引き継がれて残る', async () => {
    const siteAdmin = await createTestUser('site_admin')
    const leaving = await createTestUser('admin', { name: 'やめる管理者' })
    const { id: postId } = await createPostAsAdmin(leaving, {
      title: '引き継がれる報告', content: '本文', youtubeUrls: [], videoUrls: [], images: [], participantIds: [leaving.id], status: 'published',
    })
    const schedule = await createScheduleAsAdmin(leaving, { kind: 'activity', title: '残る予定', date: '2027-07-01T19:00', location: '', locationUrl: '', content: '' })
    await answerAttendance(leaving, 'activity', schedule.id, 'yes', new Date('2027-06-01T00:00:00Z'))

    const result = await removeUser(siteAdmin, leaving.id)
    expect(result.movedPosts).toBe(1)

    const post = await getPost(null, postId)
    expect(post.author?.id).toBe(siteAdmin.id)
    expect(post.participants).toHaveLength(0)
    // 予定そのものは残り、その人の出欠だけが消える
    const kept = await getSchedule(siteAdmin, 'activity', schedule.id)
    expect(kept.title).toBe('残る予定')
    expect(kept.counts.yes).toBe(0)
    await expect(getMemberProfile(leaving.id)).rejects.toThrow(NotFoundError)
    // 後始末: 引き継いだ予定は作成者が空になるので、ここで消す
    await prisma.activitySchedule.delete({ where: { id: schedule.id } })
  })

  it('自分自身は削除できない', async () => {
    const siteAdmin = await createTestUser('site_admin')
    await expect(removeUser(siteAdmin, siteAdmin.id)).rejects.toThrow(ForbiddenError)
  })
})

describe('自分のプロフィール', () => {
  it('名前・自己紹介・楽器・お知らせメールを保存できる', async () => {
    const member = await createTestUser('member')
    await saveOwnProfile(member, { name: ' 新しい名前 ', bio: 'よろしくお願いします', instruments: ['その他', 'ドラム'], otherInstruments: [' カスタネット ', ''], emailNotifications: true }, new Date())
    // 一覧に無い楽器は、書いた名前のまま、一覧の楽器のうしろに残る
    expect(await getOwnProfile(member)).toMatchObject({ name: '新しい名前', bio: 'よろしくお願いします', instruments: ['ドラム', 'カスタネット'], emailNotifications: true, email: member.email })
  })

  it('ほかの人から見えるプロフィールには、メールアドレスを含めない', async () => {
    const member = await createTestUser('member')
    expect(JSON.stringify(await getMemberProfile(member.id))).not.toContain(member.email)
  })

  it('お知らせメールの宛先は、通知が ON でメール確認済みの人だけ。操作した本人は除く', async () => {
    const on = await createTestUser('member')
    const off = await createTestUser('member')
    const unverified = await createTestUser('member', { verified: false })
    await saveOwnProfile(on, { name: 'ON の人', bio: '', instruments: [], emailNotifications: true }, new Date())
    await prisma.user.update({ where: { id: unverified.id }, data: { emailNotifications: true } })

    const emails = (await listNotificationRecipients()).map((r) => r.email)
    expect(emails).toContain(on.email)
    expect(emails).not.toContain(off.email)
    expect(emails).not.toContain(unverified.email)
    expect((await listNotificationRecipients(on.id)).map((r) => r.email)).not.toContain(on.email)
  })

  it('アイコンは、本人がアップロードした画像だけ登録できる', async () => {
    const member = await createTestUser('member')
    const other = await createTestUser('member')
    const own = (n: number) => `${imagePublicBase()}/avatars/${member.id}_${n}.jpg`

    await expect(saveOwnAvatar(member, 'https://evil.example/a.jpg')).rejects.toThrow(ValidationError)
    await expect(saveOwnAvatar(member, `${imagePublicBase()}/avatars/${other.id}_1766620800000.jpg`)).rejects.toThrow(ValidationError)

    expect(await saveOwnAvatar(member, own(1766620800000))).toEqual({ previousUrl: null })
    // 差し替えると、前のアイコンが片付けの対象として返る
    expect(await saveOwnAvatar(member, own(1766620800001))).toEqual({ previousUrl: own(1766620800000) })
    expect((await getMemberProfile(member.id)).avatarUrl).toBe(own(1766620800001))
    expect(await removeOwnAvatar(member)).toEqual({ previousUrl: own(1766620800001) })
    expect((await getMemberProfile(member.id)).avatarUrl).toBeNull()
  })

  it('使わなかったアイコンの片付けは、自分の写真だけ。いま使っているものは残す', async () => {
    const [member, other] = [await createTestUser('member'), await createTestUser('member')]
    const image = (userId: string, n: number) => `${imagePublicBase()}/avatars/${userId}_${n}.jpg`
    const [used, unused] = [image(member.id, 1766620800000), image(member.id, 1766620800001)]
    await saveOwnAvatar(member, used)
    expect(await unusedAvatars(member, [used, unused, image(other.id, 1766620800002), `${imagePublicBase()}/event-reports/1.jpg`, 3])).toEqual([unused])
    expect(await unusedAvatars(member, 'x')).toEqual([])
  })

  it('Google のアイコンなど外部の画像が入っていた人が消しても、外部の画像は片付けの対象にしない', async () => {
    const member = await createTestUser('member')
    await prisma.user.update({ where: { id: member.id }, data: { avatarUrl: 'https://lh3.googleusercontent.com/a/photo.jpg' } })
    expect(await removeOwnAvatar(member)).toEqual({ previousUrl: null })
  })
})
