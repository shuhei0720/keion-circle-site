import type { Metadata } from 'next'

export const metadata: Metadata = { title: 'プライバシーポリシー' }

export default function PrivacyPage() {
  return (
    <>
      <h1 className="page-title">プライバシーポリシー</h1>
      <section>
        <h2 className="section-title">1. 個人情報の取得について</h2>
        <p>
          当サークルサイト（以下「本サイト」）では、ユーザー登録時にメールアドレス、氏名などの個人情報を取得します。
          Google OAuth を利用した場合は、Google アカウントから取得した情報（メールアドレス、氏名、プロフィール画像）を利用します。
        </p>
      </section>
      <section>
        <h2 className="section-title">2. 個人情報の利用目的</h2>
        <p>取得した個人情報は以下の目的で利用します：</p>
        <ul className="dot-list">
          <li>本サイトのサービス提供のため</li>
          <li>ユーザー認証のため</li>
          <li>サークル活動の連絡・調整のため</li>
          <li>投稿、イベント、活動スケジュール、チャット機能の提供のため</li>
          <li>サービスの改善・向上のため</li>
        </ul>
      </section>
      <section>
        <h2 className="section-title">3. 個人情報の第三者提供</h2>
        <p>
          本サイトは、法令に基づく場合を除き、ユーザーの同意なく個人情報を第三者に提供することはありません。
        </p>
      </section>
      <section>
        <h2 className="section-title">4. 個人情報の管理</h2>
        <p>
          本サイトは、個人情報の紛失、破壊、改ざん、漏洩などを防止するため、適切なセキュリティ対策を実施します。
          個人情報は、データベースにて厳重に管理されます。
        </p>
      </section>
      <section>
        <h2 className="section-title">5. Cookie（クッキー）について</h2>
        <p>
          本サイトでは、ユーザーの利便性向上のため Cookie を使用しています。
          Cookie は、ユーザーのログイン状態の維持などに利用されます。
          ブラウザの設定で Cookie を無効にすることも可能ですが、一部のサービスが利用できなくなる場合があります。
        </p>
      </section>
      <section>
        <h2 className="section-title">6. アクセス解析ツールについて</h2>
        <p>
          本サイトでは、サービス向上のため、アクセス解析ツールを使用する場合があります。
          これらのツールは Cookie を使用してユーザーの行動を分析しますが、個人を特定する情報は含まれません。
        </p>
      </section>
      <section>
        <h2 className="section-title">7. プライバシーポリシーの変更</h2>
        <p>
          本プライバシーポリシーは、必要に応じて変更されることがあります。
          変更後のプライバシーポリシーは、本ページに掲載した時点で効力を生じるものとします。
        </p>
      </section>
      <section>
        <h2 className="section-title">8. お問い合わせ</h2>
        <p>
          本プライバシーポリシーに関するお問い合わせは、サークル管理者までご連絡ください。
        </p>
      </section>
      <p className="meta">制定日: 2025年12月21日</p>
    </>
  )
}
