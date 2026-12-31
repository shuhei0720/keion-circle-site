import NextAuth from 'next-auth'
import GoogleProvider from 'next-auth/providers/google'
import CredentialsProvider from 'next-auth/providers/credentials'
import { prisma } from '@/lib/prisma'
import bcrypt from 'bcryptjs'
import { log } from '@/lib/logging/logger'
import { clearLoginFailures, clientAddress, isLoginBlocked, isLoginStillValid, recordLoginFailure } from '@/lib/login-guard'
import { isTooLongUrl, oneLine } from '@/lib/text'
import { findUserIdByEmail, isUnverifiedByGoogle } from '@/lib/user-email'

/**
 * 登録のないメールアドレスでも、パスワードの照合と同じだけ時間を掛けるための値
 * （応答の速さから「登録があるかどうか」を探られないようにする）。だれのパスワードでもない。
 */
const DUMMY_PASSWORD_HASH = '$2b$10$moZgDx.Wt4H8luhxBgsTfOWvWXr3yeNbIolL6cujNigMGHBm0l8tG'

/**
 * NextAuth v5 認証設定
 * - Google OAuth: Google アカウントでログイン
 * - Credentials: メールアドレスとパスワードでログイン
 * - JWT Strategy: IDとroleのみ保存（Cookieサイズ最小化）
 */
export const { handlers, signIn, signOut, auth } = NextAuth({
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
      authorization: {
        params: {
          // access_type: "offline" は付けない。使わない更新用の鍵がログインのたびに増え、
          // 1人100個の上限を超えると、YouTube とつないだ鍵が古い順に無効にされるため
          // 許可の画面は、Google が必要と判断したときだけ出る。毎回出すのは、使うアカウントを選ぶ画面
          prompt: 'select_account',
          response_type: 'code'
        }
      }
    }),
    CredentialsProvider({
      name: 'Credentials',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' }
      },
      async authorize(credentials, request) {
        if (typeof credentials?.email !== 'string' || typeof credentials?.password !== 'string') return null
        const email = credentials.email.trim()
        const password = credentials.password
        if (!email || !password) return null

        // 続けて失敗している相手は、パスワードを確かめる前に止める（総当たりを防ぐ）
        const address = clientAddress(request.headers)
        const now = new Date()
        if (await isLoginBlocked(email, address, now)) return null

        const id = await findUserIdByEmail(email)
        const user = id
          ? await prisma.user.findUnique({ where: { id }, select: { id: true, email: true, password: true, emailVerified: true } })
          : null

        // 登録が無い・パスワードが無い人でも、同じだけ時間を掛けて照合する
        const matches = await bcrypt.compare(password, user?.password ?? DUMMY_PASSWORD_HASH)
        // メールアドレスの確認が済んでいない人は、ログインできない
        if (!user?.password || !user.emailVerified || !matches) {
          await recordLoginFailure(email, address, now)
          return null
        }

        await clearLoginFailures(email, address)
        return { id: user.id, email: user.email }
      }
    })
  ],
  session: {
    strategy: 'jwt',
    // 月に1〜2回しか開かない人が、開くたびにログインし直さなくて済む長さ。パスワードを変えれば、残りの期間があっても無効になる
    maxAge: 365 * 24 * 60 * 60,
  },
  cookies: {
    sessionToken: {
      // localhostかどうかで判定（開発環境とCI環境はHTTPなので__Secure-は使えない）
      name: (process.env.AUTH_URL?.includes('localhost') || process.env.NEXTAUTH_URL?.includes('localhost'))
        ? 'next-auth.session-token'
        : '__Secure-next-auth.session-token',
      options: {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: !(process.env.AUTH_URL?.includes('localhost') || process.env.NEXTAUTH_URL?.includes('localhost')),
      },
    },
  },
  trustHost: true,
  pages: {
    signIn: '/auth/signin',
    signOut: '/',
    // Google から戻れなかったとき（途中で別のタブからやり直したなど）は、英語のエラー画面ではなくログイン画面で知らせる
    error: '/auth/signin',
  },
  callbacks: {
    async redirect({ url, baseUrl }) {
      // 長すぎるものは、読まずにホームへ（ログインしていない人からも届くので、読む処理に時間を使わせない）
      if (isTooLongUrl(url)) return baseUrl
      // サイト内のパス（/posts など）はそのまま使う。「//」で始まるものは外部サイト扱いになるので通さない
      if (url.startsWith('/') && !url.startsWith('//')) {
        return `${baseUrl}${url}`
      }
      // 絶対 URL は、同じオリジンのときだけ使う（前方一致では `https://自サイト.evil.example` を通してしまう）
      try {
        if (new URL(url).origin === new URL(baseUrl).origin) return url
      } catch {
        // URL として読めないものはホームへ
      }
      return baseUrl
    },
    async signIn({ user, account, profile }) {
      if (account?.provider === 'google' && user.email) {
        if (isUnverifiedByGoogle(profile)) {
          log.warn('auth.googleUnverifiedEmail')
          return false
        }
        try {
          const id = await findUserIdByEmail(user.email)
          if (!id) {
            await prisma.user.create({
              data: {
                email: user.email,
                // 名前が無くても、メールアドレスからは作らない。ほかのメンバーに見えるため
                name: oneLine(user.name ?? '') || null,
                role: 'member',
                emailVerified: new Date(), // Google認証済みなので検証済み
                emailNotifications: true, // デフォルトで通知を有効化
              },
              select: { id: true },
            })
            return true
          }
          const dbUser = await prisma.user.findUnique({ where: { id }, select: { emailVerified: true } })
          if (dbUser && !dbUser.emailVerified) {
            // メールアドレスの確認が済んでいない登録は、だれが作ったものか分からない
            // （他人のメールアドレスで先に登録しておく、という乗っ取りがありうる）。
            // Google で本人と確かめられたので確認済みにし、登録のときのパスワードは捨てる。
            // パスワードでもログインしたい人は「パスワードを忘れたとき」から決め直せる。
            await prisma.user.update({ where: { id }, data: { emailVerified: new Date(), password: null } })
          }
        } catch (error) {
          log.error('auth.googleSignIn', error)
          return false
        }
      }
      return true
    },
    async jwt({ token, user }) {
      // 初回ログイン時（userが存在する）
      if (user?.email) {
        const id = await findUserIdByEmail(user.email)
        const dbUser = id
          ? await prisma.user.findUnique({ where: { id }, select: { id: true, role: true, passwordChangedAt: true } })
          : null

        if (dbUser) {
          token.sub = dbUser.id
          token.role = dbUser.role
          // このログインの時点での「パスワードを変えた日時」。あとで変えられたら、このログインは無効になる
          token.pwdAt = dbUser.passwordChangedAt?.getTime() ?? 0
        }
      }

      return token
    },
    async session({ session, token }) {
      if (token.sub) {
        // データベースから最新のユーザー情報を取得
        const dbUser = await prisma.user.findUnique({
          where: { id: token.sub },
          select: { id: true, name: true, email: true, role: true, passwordChangedAt: true }
        })

        // ログインのあとにパスワードが変えられていたら、ログインしていない扱いにする
        // （id を入れなければ、getCurrentUser は未ログインと判定する）。
        // パスワードを盗まれた人が再設定したときに、盗んだ側のログインも切れるようにするため。
        if (dbUser && isLoginStillValid(dbUser.passwordChangedAt, token.pwdAt)) {
          session.user.id = dbUser.id
          session.user.name = dbUser.name || null
          session.user.email = dbUser.email || ''
          session.user.role = dbUser.role
        }
      }

      return session
    },
  },
})
