import { randomBytes } from 'node:crypto'
import { CopyButton } from '@/components/CopyButton'

const BUCKET = 'keion-backup'

function External({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  )
}

/** まだ設定していないときに出す、設定の手順（サイト管理者だけが見る） */
export function BackupSetup() {
  // 合い言葉は、開くたびに新しく作る。どこにも保存しない（Vercel に貼り付けたものだけが有効になる）
  const variables = `BACKUP_BUCKET_NAME=${BUCKET}\nCRON_SECRET=${randomBytes(24).toString('hex')}`
  return (
    <>
      <p className="note">
        <strong>自動バックアップは、まだ動いていません。</strong>次の4つを行うと、毎日ひとりでに保存されるようになります。
      </p>
      <ol className="step-list">
        <li>
          <External href="https://dash.cloudflare.com/?to=/:account/r2/new">Cloudflare R2</External> で、<strong>{BUCKET}</strong>{' '}
          という名前のバケットを作る。公開の設定（Public access）は、オフのままにする
        </li>
        <li>
          <External href="https://dash.cloudflare.com/?to=/:account/r2/api-tokens">R2 の API トークン</External>{' '}
          で、いま使っているトークンを編集し、使えるバケットに {BUCKET} を加える（「すべてのバケット」になっていれば、そのままでよい）
        </li>
        <li>
          <External href="https://vercel.com/shuheis-projects-9dfe3053/keion-circle-site/settings/environment-variables">Vercel の環境変数</External>{' '}
          に、次の2行を貼り付けて保存する（環境は Production だけ）
          <pre className="code-box">{variables}</pre>
          <CopyButton text={variables}>2行をコピー</CopyButton>
        </li>
        <li>
          <External href="https://vercel.com/shuheis-projects-9dfe3053/keion-circle-site/deployments">Vercel の Deployments</External>{' '}
          で、いちばん新しいものを Redeploy する。終わったら、この画面で「いますぐ保存」を押して確かめる
        </li>
      </ol>
    </>
  )
}
