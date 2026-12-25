// E2E で使う固定ユーザー。作成は e2e/global-setup.ts、ログインは e2e/helpers.ts の関数を使う。
export const E2E_PASSWORD = 'password123'

export const E2E_USERS = {
  siteAdmin: { email: 'admin@example.com', name: 'サイト管理者テスト', role: 'site_admin', verified: true },
  admin: { email: 'admin-role@example.com', name: '管理者テスト', role: 'admin', verified: true },
  member: { email: 'test@example.com', name: 'メンバーテスト', role: 'member', verified: true },
  member2: { email: 'member2@example.com', name: 'メンバーテスト2', role: 'member', verified: true },
  /** 役割の変更を試すための人（ほかのテストのログインには使わない） */
  roleTarget: { email: 'role-target@example.com', name: '役割変更テスト', role: 'member', verified: true },
  /** プロフィールの編集を試すための人 */
  profile: { email: 'profile@example.com', name: 'プロフィールテスト', role: 'member', verified: true },
  /** 登録の途中の人（確認メールのリンクを、まだ開いていない） */
  unverified: { email: 'unverified@example.com', name: '未確認テスト', role: 'member', verified: false },
} as const

export type E2eUserKey = keyof typeof E2E_USERS

/** テストが作るデータの題名の先頭。後始末（e2e/global-teardown.ts）は、この先頭のものだけを消す */
export const E2E_PREFIX = 'E2E '
/** テストが登録するメールアドレスの末尾 */
export const E2E_SIGNUP_DOMAIN = '@e2e-signup.test'
