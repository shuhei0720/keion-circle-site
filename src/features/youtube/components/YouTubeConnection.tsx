import { ActionForm } from '@/components/ActionForm'
import { SubmitButton } from '@/components/SubmitButton'
import { formatInstant } from '@/lib/wallclock'
import type { LongUploads } from '@/lib/youtube-api'
import { longVideoProblem } from '../youtube.logic'
import { connectYouTubeAction, disconnectYouTubeAction } from '../youtube.actions'
import type { ConnectionInfo } from '../youtube.types'

type Props = {
  connection: ConnectionInfo | null
  /** 15分を超える動画を上げられるか */
  longUploads: LongUploads
  /** つなぐ・切るができる人か（サイト管理者） */
  canConnect: boolean
  /** 確認用のサイトか。本番の接続を変えないよう、つなぐ・切るボタンを出さない */
  preview: boolean
  redirectUri: string
}

function ConnectForm({ label }: { label: string }) {
  return (
    <ActionForm action={connectYouTubeAction}>
      <SubmitButton className="btn btn-primary" pendingLabel="Google の画面へ移動中…">
        {label}
      </SubmitButton>
    </ActionForm>
  )
}

function DisconnectForm() {
  return (
    <ActionForm action={disconnectYouTubeAction}>
      <SubmitButton className="linklike danger" confirm={{ text: 'YouTube との接続を切りますか？\n上げた動画は残りますが、サイトから消したり題名を変えたりできなくなります。', yes: '接続を切る' }}>
        接続を切る
      </SubmitButton>
    </ActionForm>
  )
}

/** 動画を上げる先のチャンネルと、つなぐ・切るボタン */
export function YouTubeConnection({ connection, longUploads, canConnect, preview, redirectUri }: Props) {
  if (preview) return <p className="note">確認用のサイトでは、つなぐ・切る操作はできません。</p>
  if (connection && !connection.expired) {
    return (
      <>
        <p>
          接続中のチャンネル: <strong>{connection.channelTitle}</strong>（{formatInstant(connection.connectedAt, 'date')}から）
        </p>
        <p className="meta">活動報告で選んだ動画は、ここに限定公開で上がります。題名の変更と削除も、報告に合わせて自動で行います。曲名から動画を探すときにも使います。</p>
        {longUploads !== 'allowed' && (
          <p className="note-error">
            {longVideoProblem(longUploads)}
            {longUploads === 'eligible' && (
              <>
                このチャンネルのアカウントで{' '}
                <a href="https://www.youtube.com/verify" target="_blank" rel="noopener noreferrer">
                  YouTube の確認の画面
                </a>
                を開いてください。
              </>
            )}
          </p>
        )}
        {canConnect && <DisconnectForm />}
      </>
    )
  }
  if (!canConnect) return <p className={connection ? 'note-error' : 'note'}>{connection ? 'YouTube との接続が切れています。' : 'YouTube とはまだつながっていません。'}つなげるのはサイト管理者です。</p>
  if (connection) {
    return (
      <>
        <p className="note-error">YouTube との接続が切れています。つなぎ直すまで動画を上げられません。上げた動画は残っています。</p>
        <ConnectForm label="YouTube とつなぎ直す" />
        <p className="meta" style={{ marginTop: 12 }}>接続を切ると、動画はサイトの保存先に上がるようになります。</p>
        <DisconnectForm />
      </>
    )
  }
  return (
    <>
      <p>つなぐと、活動報告で選んだ動画が YouTube に限定公開で上がります。いまはサイトの保存先に入ります。</p>
      <details className="setup-steps">
        <summary>つなぐ前にすること（はじめの1回だけ）</summary>
        <ol>
          <li>
            Google Cloud の{' '}
            <a href="https://console.cloud.google.com/apis/library/youtube.googleapis.com" target="_blank" rel="noreferrer">
              YouTube Data API v3
            </a>{' '}
            で「有効にする」を押す
          </li>
          <li>
            <a href="https://console.cloud.google.com/auth/clients" target="_blank" rel="noreferrer">
              クライアント
            </a>{' '}
            でログイン用のクライアントを開き、「承認済みのリダイレクト URI」に次を足して保存する
            <br />
            <code>{redirectUri}</code>
          </li>
          <li>
            <a href="https://console.cloud.google.com/auth/audience" target="_blank" rel="noreferrer">
              対象
            </a>{' '}
            の公開ステータスが「本番環境」か確かめる（「テスト中」だと7日で切れる）
          </li>
          <li>
            15分を超える動画を上げるなら、
            <a href="https://www.youtube.com/verify" target="_blank" rel="noreferrer">
              チャンネルの電話番号
            </a>
            を確認する
          </li>
          <li>下のボタンを押し、動画を置くチャンネルを選ぶ。「Google で確認されていません」と出たら「詳細」から進む（自分たちのサイトなので問題ない）</li>
        </ol>
      </details>
      <ConnectForm label="YouTube とつなぐ" />
    </>
  )
}
