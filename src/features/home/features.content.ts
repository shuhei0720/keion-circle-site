// ログインしていない人のトップに出す、機能の紹介の文。操作の手順は src/features/guide/guide.content.ts に書く。
import type clips from './clips.json'

type Feature = { clip: keyof typeof clips; title: string; lead: string; points: string[] }

export const FEATURES: Feature[] = [
  { clip: 'top-poll', title: '日程調整', lead: '候補の日に ○△× で答える。', points: ['集まれる人が多い日が、上に出る', '登録していない人も、名前を書けば答えられる', '決まった日は、そのまま予定になる'] },
  { clip: 'top-attendance', title: '予定と出欠', lead: '練習とライブの日時・場所と、来る人が分かる。', points: ['答えていない人には、前もってメールが届く', 'スマホのカレンダーに入る'] },
  { clip: 'top-songs', title: '曲の投票', lead: '次のライブの曲を、投票で決める。', points: ['曲名を打つと、アーティストと動画が入る', 'だれがどの楽器をやるかも決められる'] },
  { clip: 'top-own', title: '写真と動画', lead: '練習とライブの写真・動画を、活動報告に残す。', points: ['自分が出た曲の頭から見られる', '1時間の動画も載せられる'] },
  { clip: 'top-fees', title: '集金', lead: 'スタジオ代などを、だれがいくら払ったかの表にする。', points: ['払っていない人には、期限の前にメールが届く'] },
  { clip: 'top-ai', title: 'AIに頼む', lead: '「活動報告を作って」と書くと、AIが代わりに作る。', points: ['足りないことは、AIが聞いてくる', '公開する前に、中身を確かめられる'] },
]

/** 動画を付けずに、使い方のページへつなぐもの。id は使い方の項目 */
export const MORE_FEATURES = [
  { id: 'own-tasks', label: '準備の担当に入る' },
  { id: 'push', label: 'スマホに通知が届く' },
  { id: 'calendar', label: '予定をカレンダーに入れる' },
  { id: 'profile', label: '自分のページを作る' },
]
