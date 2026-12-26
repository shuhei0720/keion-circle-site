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
          サイトを動かすために使う外部のサービス（「AIに頼む」については次の項目）は、これに含みません。
          メンバーが「LINE で送る」や「LINE で催促する」を押したときは、送る文面（催促では、未回答の人の名前を含みます）を LINE に渡します。
        </p>
      </section>
      <section>
        <h2 className="section-title">4. AI の機能について</h2>
        <p>
          「AIに頼む」を使うと、入力した文章と、答えるために必要な本サイトの内容（予定、出欠、日程調整の回答とひとこと、活動報告とその下書き、コメント、メンバーの名前・役割・楽器、動画の状態）を、
          AI の提供元である Anthropic, PBC（米国）に送信します。ほかのメンバーが使ったときに、あなたの名前・回答・コメントなどが含まれることがあります。
          本サイトが、メールアドレスとパスワードを付けて送ることはありません。選んだ写真と動画も送りません（枚数と本数だけを伝えます）。送った内容は、安全のための確認などの目的で、提供元に一定の期間（30日程度）保存されます。
          やり取りの文章は、本サイトのデータベースには保存しません。
        </p>
      </section>
      <section>
        <h2 className="section-title">5. 動画について</h2>
        <p>
          活動報告に付けた動画は、本サイトの保存場所（Cloudflare, Inc. のストレージ）か、YouTube（Google LLC）に限定公開で保存します。
          YouTube の動画は、URL を知っている人なら見られます。
          YouTube に保存するときは YouTube API サービスを使い、動画・題名・活動報告の URL を送ります。チャンネルとつながっている間に動画をサイトから消すと、YouTube からも消します。
        </p>
        <p>
          本サイトが使うのは、サークルの管理者がつないだチャンネルだけです。つないだチャンネルの名前と、操作に使う鍵を保存し、鍵は暗号化します。本サイトの「接続を切る」で、どちらも消します。
          管理者は <a href="https://myaccount.google.com/permissions">Google のアカウントの設定</a>からも接続を切れます。この場合、保存した鍵は使えなくなります。
        </p>
        <p>
          YouTube の動画を見るときは、<a href="https://www.youtube.com/t/terms">YouTube の利用規約</a>と
          <a href="https://policies.google.com/privacy">Google のプライバシーポリシー</a>が適用されます。
        </p>
      </section>
      <section>
        <h2 className="section-title">6. 個人情報の管理</h2>
        <p>
          本サイトは、個人情報の紛失、破壊、改ざん、漏洩などを防止するため、適切なセキュリティ対策を実施します。
          個人情報は、データベースにて厳重に管理されます。
          また、データが失われたときに備えて、データベースの控えを毎日、外部から見えない場所（Cloudflare, Inc. のストレージ）に保存します。
          控えは最長で約13か月残るため、削除した内容も、その間は控えの中に残ります。
        </p>
      </section>
      <section>
        <h2 className="section-title">7. Cookie（クッキー）について</h2>
        <p>
          本サイトでは、ユーザーの利便性向上のため Cookie を使用しています。
          Cookie は、ユーザーのログイン状態の維持などに利用されます。
          ブラウザの設定で Cookie を無効にすることも可能ですが、一部のサービスが利用できなくなる場合があります。
        </p>
      </section>
      <section>
        <h2 className="section-title">8. アクセス解析ツールについて</h2>
        <p>
          本サイトでは、サービス向上のため、アクセス解析ツールを使用する場合があります。
          これらのツールは Cookie を使用してユーザーの行動を分析しますが、個人を特定する情報は含まれません。
        </p>
      </section>
      <section>
        <h2 className="section-title">9. プライバシーポリシーの変更</h2>
        <p>
          本プライバシーポリシーは、必要に応じて変更されることがあります。
          変更後のプライバシーポリシーは、本ページに掲載した時点で効力を生じるものとします。
        </p>
      </section>
      <section>
        <h2 className="section-title">10. お問い合わせ</h2>
        <p>
          本プライバシーポリシーに関するお問い合わせは、サークル管理者までご連絡ください。
        </p>
      </section>
      <p className="meta">制定日: 2025年12月21日 ｜ 改定日: 2026年12月26日（4 と 5 を追加し、3 に外部のサービスについての説明を追加）</p>
    </>
  )
}
