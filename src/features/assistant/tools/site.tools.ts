// サイトそのものの道具（自分のアイコンとパスワード、動画の状態、バックアップ）。
import { ValidationError } from '@/lib/errors'
import { formatInstant } from '@/lib/wallclock'
import { requestPasswordReset } from '@/features/auth/auth.service'
import { formatSize } from '@/features/backup/backup.logic'
import { getBackupOverview, takeBackupNow } from '@/features/backup/backup.service'
import { prepareAvatarImage, removeAvatarImages } from '@/features/media/media.service'
import { getOwnProfile, saveOwnAvatar } from '@/features/members/members.service'
import { listYouTubeVideos } from '@/features/posts/post-videos.service'
import { pickFiles } from '../assistant.files'
import { assertStored } from './stored-files'
import { readTool, requiredText, type AssistantTool } from './tool'

const VIDEO_STATE = { ready: '再生できる', processing: 'YouTube で処理中', missing: 'YouTube に無い', 'other-channel': '別のチャンネルの動画', unknown: '分からない', blocked: '再生できない', failed: '処理に失敗' }
const AUTO_STATE = { running: '動いている', waiting: 'まだ1回目の前（次の朝4時台から）', stopped: '止まっている' }
/** 一覧で返す数 */
const LIST_LIMIT = 40

export const siteTools: AssistantTool[] = [
  {
    name: 'set_my_avatar',
    description: '会話の中で選ばれた写真を、頼んだ人自身のアイコンにする。実行の前に、画面で利用者の確認が入る。',
    properties: { photo: { type: 'string', description: '写真の名前。<files> にあるもの（例: 写真1）' } },
    required: ['photo'],
    status: 'アイコンの変更を準備中',
    writes: true,
    prepare: async ({ actor, files, defer }, input) => {
      const urls = pickFiles(files, 'photo', [requiredText(input, 'photo')])
      if (urls.length !== 1) throw new ValidationError('アイコンにする写真を1枚だけ指定してください')
      await assertStored(files, urls)
      const { avatarUrl } = await getOwnProfile(actor)
      return {
        confirm: { title: '自分のアイコンを変更する', rows: [], photos: urls, warnings: avatarUrl ? ['いまのアイコンには戻せません'] : [] },
        run: async () => {
          const { previousUrl } = await saveOwnAvatar(actor, await prepareAvatarImage(actor, urls[0]))
          // この会話で選んだ写真なら、「やっぱり前のに」と戻せるように残す（会話を消すときに片付く）
          if (previousUrl && !files.some((file) => file.url === previousUrl)) defer('members.removeAvatar', () => removeAvatarImages([previousUrl]))
          return { result: { ok: true }, done: { label: 'アイコンを変更しました', href: '/profile' } }
        },
      }
    },
  },
  {
    name: 'send_password_mail',
    description: '頼んだ人自身に、パスワードを決め直すためのメールを送る。届いたメールのリンクから、本人が新しいパスワードを入れる。実行の前に、画面で利用者の確認が入る。',
    properties: {},
    status: 'メールを送信中',
    writes: true,
    prepare: async ({ actor, now }) => ({
      confirm: { title: 'パスワードを決め直すメールを自分に送る', rows: [], warnings: ['前に届いたメールのリンクは使えなくなります'] },
      run: async () => {
        const { email } = await getOwnProfile(actor)
        if (!email) throw new ValidationError('メールアドレスが登録されていません')
        if (!(await requestPasswordReset(email, now))) throw new ValidationError('少し前に送ったばかりなので、送り直していません。届いているメールを使うように伝えてください')
        return { result: { ok: true }, done: { label: 'パスワードを決め直すメールを送りました', href: null } }
      },
    }),
  },
  readTool({
    name: 'list_videos',
    description: 'サイトから YouTube に上げた動画の状態（再生できるか、どの活動報告に付いているか、サムネが付いているか）と、YouTube との接続を調べる。サムネを付ける・写真を選び直せるのは manage_path の画面だけ。',
    properties: {},
    adminOnly: true,
    status: '動画を確認中',
    read: async ({ actor, now }) => {
      const { connection, problem, videos } = await listYouTubeVideos(actor, now)
      return {
        manage_path: '/posts/videos',
        youtube: connection === null ? 'つないでいない' : connection.expired ? '接続が切れている（サイト管理者がつなぎ直す）' : 'つながっている',
        problem,
        total: videos.length,
        // 報告に付く前の題名はファイル名なので、題名は渡さない
        videos: videos.slice(0, LIST_LIMIT).map(({ condition, post, hasThumbnail, hasPhotos, sourceUrl }) => ({
          state: VIDEO_STATE[condition.state],
          ...('reason' in condition ? { reason: condition.reason } : {}),
          post: post ? { title: post.title, path: `/posts/${post.id}` } : 'どの報告にも付いていない',
          // 公開していない報告の動画・YouTube に無い動画・前につないでいたチャンネルの動画には付かない
          ...(post?.published && condition.state !== 'missing' && condition.state !== 'other-channel' ? { thumbnail: hasThumbnail ? '付いている' : hasPhotos || !sourceUrl ? 'まだ無い（毎朝の処理で自動で付く）' : 'まだ無い（manage_path の「サムネの無い動画」で付ける）' } : {}),
        })),
      }
    },
  }),
  readTool({
    name: 'get_backup',
    description: 'バックアップが動いているか、最後に保存したのはいつかを調べる。',
    properties: {},
    siteAdminOnly: true,
    status: 'バックアップを確認中',
    read: async ({ actor, now }) => {
      const { entries, auto } = await getBackupOverview(actor, now)
      return { path: '/backup', auto: AUTO_STATE[auto], total: entries.length, latest: entries[0] ? { at: formatInstant(entries[0].takenAt), kind: entries[0].kind === 'auto' ? '自動' : '手動', size: formatSize(entries[0].size) } : null }
    },
  }),
  {
    name: 'take_backup',
    description: 'いまの内容をバックアップに保存する（写真と動画のファイルは含まない）。毎日の自動の保存とは別に、足りないときだけ使う。実行の前に、画面で利用者の確認が入る。',
    properties: {},
    siteAdminOnly: true,
    status: 'バックアップを保存中',
    writes: true,
    prepare: async ({ actor, now }) => ({
      confirm: { title: 'バックアップを保存する', rows: [], warnings: [] },
      run: async () => {
        const entry = await takeBackupNow(actor, now, { cleanUp: false })
        return { result: { ok: true, at: formatInstant(entry.takenAt), size: formatSize(entry.size), path: '/backup' }, done: { label: 'バックアップを保存しました', href: '/backup' } }
      },
    }),
  },
]
