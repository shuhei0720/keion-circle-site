import NextAuth from "next-auth"
import GoogleProvider from "next-auth/providers/google"
import CredentialsProvider from "next-auth/providers/credentials"
import { prisma } from "@/lib/prisma"
import bcrypt from "bcryptjs"
import { log } from "@/lib/logging/logger"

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
          prompt: "consent",
          access_type: "offline",
          response_type: "code"
        }
      }
    }),
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" }
      },
      async authorize(credentials) {
        
        if (!credentials?.email || !credentials?.password) {
          return null
        }

        const user = await prisma.user.findUnique({
          where: { email: credentials.email as string },
          select: { id: true, email: true, password: true, role: true, emailVerified: true }
        })

        if (!user || !user.password) {
          return null
        }

        // メールアドレス検証チェック
        if (!user.emailVerified) {
          return null
        }

        const isPasswordValid = await bcrypt.compare(
          credentials.password as string,
          user.password
        )

        if (!isPasswordValid) {
          return null
        }

        const result = {
          id: user.id,
          email: user.email,
        }
        return result
      }
    })
  ],
  session: {
    strategy: "jwt",
    maxAge: 60 * 24 * 60 * 60,
  },
  cookies: {
    sessionToken: {
      // localhostかどうかで判定（開発環境とCI環境はHTTPなので__Secure-は使えない）
      name: (process.env.AUTH_URL?.includes('localhost') || process.env.NEXTAUTH_URL?.includes('localhost'))
        ? `next-auth.session-token`
        : `__Secure-next-auth.session-token`,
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
  },
  callbacks: {
    async redirect({ url, baseUrl }) {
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
    async signIn({ user, account }) {
      
      if (account?.provider === "google" && user.email) {
        try {
          let dbUser = await prisma.user.findUnique({
            where: { email: user.email }
          })

          if (!dbUser) {
            dbUser = await prisma.user.create({
              data: {
                email: user.email,
                name: user.name || user.email.split('@')[0],
                role: "member",
                emailVerified: new Date(), // Google認証済みなので検証済み
                emailNotifications: true, // デフォルトで通知を有効化
              }
            })
          } else if (!dbUser.emailVerified) {
            // 既存ユーザーでemailVerifiedがnullの場合、検証済みに更新
            await prisma.user.update({
              where: { email: user.email },
              data: { emailVerified: new Date() }
            })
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
        const dbUser = await prisma.user.findUnique({
          where: { email: user.email },
          select: { id: true, role: true }
        })
        
        if (dbUser) {
          token.sub = dbUser.id
          token.role = dbUser.role
        }
      }
      
      return token
    },
    async session({ session, token }) {
      
      if (token.sub) {
        // データベースから最新のユーザー情報を取得
        const dbUser = await prisma.user.findUnique({
          where: { id: token.sub },
          select: { id: true, name: true, email: true, role: true }
        })
        
        if (dbUser) {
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
