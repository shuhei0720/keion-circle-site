import { ROLE_CHOICES, isAdminRole, isRole, isSiteAdminRole, roleLabel } from '../roles'

describe('役割の判定', () => {
  it.each([
    ['site_admin', true, true],
    ['admin', true, false],
    ['member', false, false],
    ['', false, false],
    ['ADMIN', false, false],
    [null, false, false],
    [undefined, false, false],
  ])('%p → 管理者以上 %p / サイト管理者 %p', (role, admin, siteAdmin) => {
    expect(isAdminRole(role)).toBe(admin)
    expect(isSiteAdminRole(role)).toBe(siteAdmin)
  })

  it('知らない役割は、役割として受け付けない（役割の変更で使う）', () => {
    expect(ROLE_CHOICES.every(isRole)).toBe(true)
    expect(isRole('owner')).toBe(false)
    expect(isRole(null)).toBe(false)
    expect(isRole(1)).toBe(false)
  })

  it('表示名にする。知らない値はメンバーとして表示する', () => {
    expect(roleLabel('site_admin')).toBe('サイト管理者')
    expect(roleLabel('admin')).toBe('管理者')
    expect(roleLabel('member')).toBe('メンバー')
    expect(roleLabel(null)).toBe('メンバー')
  })
})
