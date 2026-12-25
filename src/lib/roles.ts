// 役割（ロール）の判定。画面の出し分けと service の認可の両方で使う。

export type Role = 'site_admin' | 'admin' | 'member'

/** 役割の選択肢（権限の弱い順） */
export const ROLE_CHOICES: readonly Role[] = ['member', 'admin', 'site_admin']

/** 管理者以上（admin / site_admin）か */
export function isAdminRole(role: string | null | undefined): boolean {
  return role === 'admin' || role === 'site_admin'
}

/** サイト管理者か */
export function isSiteAdminRole(role: string | null | undefined): boolean {
  return role === 'site_admin'
}

export function isRole(value: unknown): value is Role {
  return value === 'site_admin' || value === 'admin' || value === 'member'
}

export function roleLabel(role: string | null | undefined): string {
  if (role === 'site_admin') return 'サイト管理者'
  if (role === 'admin') return '管理者'
  return 'メンバー'
}
