// 使い方のページに載せる手順。動画は scripts/record-guide.js で撮り直せる。
import type { StaticImageData } from 'next/image'
import assistantGif from './images/assistant.gif'
import assistantStill from './images/assistant.webp'
import assistantReportGif from './images/assistant-report.gif'
import assistantReportStill from './images/assistant-report.webp'
import attendanceGif from './images/attendance.gif'
import attendanceStill from './images/attendance.webp'
import feesNewGif from './images/fees-new.gif'
import feesNewStill from './images/fees-new.webp'
import pollAnswerGif from './images/poll-answer.gif'
import pollAnswerStill from './images/poll-answer.webp'
import pollDecideGif from './images/poll-decide.gif'
import pollDecideStill from './images/poll-decide.webp'
import pollNewGif from './images/poll-new.gif'
import pollNewStill from './images/poll-new.webp'
import postsGif from './images/posts.gif'
import postsStill from './images/posts.webp'
import profileGif from './images/profile.gif'
import profileStill from './images/profile.webp'
import reportGif from './images/report.gif'
import reportStill from './images/report.webp'
import scheduleNewGif from './images/schedule-new.gif'
import scheduleNewStill from './images/schedule-new.webp'
import songsGif from './images/songs.gif'
import songsStill from './images/songs.webp'
import tasksGif from './images/tasks.gif'
import tasksStill from './images/tasks.webp'

export type Clip = {
  gif: StaticImageData
  /** 動かす前に見せる絵 */
  still: StaticImageData
}

export type GuideTopic = {
  /** ページの中のリンク先（`#attendance`） */
  id: string
  title: string
  steps: string[]
  clip?: Clip
}

export const MEMBER_TOPICS: GuideTopic[] = [
  {
    id: 'start',
    title: '登録する',
    steps: [
      '「新規登録」で名前とメールアドレスを入力する。',
      '届いたメールのリンクを開き、パスワードを決める。リンクの期限は24時間。',
      'Google アカウントなら、「ログイン」の「Google でログイン」で登録も済む。',
      'ログインは1年続く。共用のパソコンでは、使い終わったらマイページのいちばん下で「ログアウト」を押す。',
      '端末をなくしたら、手元の端末でログアウトし、ログイン画面の「パスワードを忘れた場合」でパスワードを決め直す。なくした端末のログインが切れる。',
      'スマホのホーム画面に置くとき: iPhone は Safari の共有ボタンから「ホーム画面に追加」。Android は Chrome のメニューから「ホーム画面に追加」。',
    ],
  },
  {
    id: 'poll-new',
    title: '日程調整を作る',
    steps: [
      '「日程調整」の「日程調整を作る」を押し、題名を書く。',
      '開始時刻を決めて、カレンダーの日付を押す。押した日が候補に入る。もう一度押すと外れる。',
      '「土」や「日」を押すと、その曜日がまとめて入る。時刻は日ごとに変えられる。',
      '「作成する」を押す。メンバーにお知らせメールが届く。',
      '「案内文をコピー」を押し、部のチャットに貼る。URL を開けば、サイトに登録していない人も答えられる。',
      '締切を入れると、前日の18時台に未回答の人へメールが届く（お知らせメールを止めている人を除く）。前日に作った日程調整では締切の日に届き、締切の日に作った日程調整では届かない。',
    ],
    clip: { gif: pollNewGif, still: pollNewStill },
  },
  {
    id: 'poll-answer',
    title: '日程調整に答える',
    steps: [
      '「出欠を入力する」を押す。日程ごとに ○ △ × を選ぶ。はじめは全部 × になっている。',
      '「入力する」を押すと、表に出る。',
      '直すときは、表の自分の名前を押す。日程が決まるまで変えられる。',
      '登録していない人は、案内文の URL を開く。名前を書けば、ログインせずに答えられる。URL を知っている人は、だれでもその回答を直せる。',
    ],
    clip: { gif: pollAnswerGif, still: pollAnswerStill },
  },
  {
    id: 'poll-decide',
    title: '日程を決める（作った人と管理者）',
    steps: [
      '表の下の「日程を決める」を押し、日時を選ぶ。○ がいちばん多い日には「最多」と付く。',
      '「この日程に決める」を押すと予定ができる。回答は出欠として登録される。登録していない人の名前も、予定の出欠に出る。',
      'メンバーにお知らせメールが届く。',
    ],
    clip: { gif: pollDecideGif, still: pollDecideStill },
  },
  {
    id: 'attendance',
    title: '出欠を答える',
    steps: [
      'ホームの「やること」に、未回答の予定が出る。',
      '○ △ × のどれかを押すと保存される。予定の日までは変えられる。',
      '題名を押すと、参加する人や持ち物が見られる。遅れるときなどは、コメントに書く。',
    ],
    clip: { gif: attendanceGif, still: attendanceStill },
  },
  {
    id: 'songs',
    title: '演奏する曲に投票する',
    steps: [
      '「曲」を押し、受付中の投票を開く。',
      '候補は「候補を出す」から足す。曲名を途中まで打つと、下に曲が出る。押すとアーティスト・曲の長さ・動画も入る。エクセルの表は「まとめて貼る」に貼る。',
      '曲ごとに ◎ ○ △ を選ぶ。◎ は2票、○ は3票、△ は4票まで。「投票を保存」を押す。決まるまでは変えられる。',
      '「担当」を押すと、楽器を選んで担当に入れる。だれがどれに投票したかも見られる。',
    ],
    clip: { gif: songsGif, still: songsStill },
  },
  {
    id: 'song-parts',
    title: '課題曲の担当に入る・演奏した曲を見る',
    steps: [
      'ライブのページを開く。「課題曲」の下で曲と楽器を選び、「担当に入る」を押す。',
      '自分の名前の横の「外れる」で外せる。',
      '「曲」の「演奏した曲」に、終わったライブの曲が並ぶ。曲名・メンバー・ライブで絞り込める。',
    ],
  },
  {
    id: 'own-tasks',
    title: '準備の担当に入る',
    steps: [
      '予定のページの「準備」で「担当に入る」を押す。「外れる」で外せる。',
      '終わったら「済みにする」を押す。',
      '残っている自分の準備は、ホームの「やること」に出る。',
    ],
  },
  {
    id: 'fees',
    title: '払うお金を確かめる',
    steps: [
      '自分が払う集金は、ホームの「やること」に金額と一緒に出る。',
      '支払いは、現金などで直接する。受け取った管理者が「受け取った」を押すと、支払い済みになる。',
      '補助などを受け取ったときは、その表の自分の行の「受け取った」を押す。',
      '「集金」には、だれがいくら残っているかも出る。',
    ],
  },
  {
    id: 'calendar',
    title: '予定をスマホのカレンダーに入れる',
    steps: [
      'マイページの「カレンダー」を開く。',
      'iPhone は「iPhone のカレンダーに登録」を押す。カレンダーが開いたら「検索」を押し、次の画面で右上の「✓」を押す。',
      'Google カレンダーは、パソコンで「URL をコピー」を押す。Google カレンダーの左の「他のカレンダー」の横の「＋」から「URL で追加」を選び、貼る。一般公開の欄はオフのままにする。',
      '登録は1回。予定の追加・変更・取り消しも、遅れて反映される。',
    ],
  },
  {
    id: 'posts',
    title: '活動報告を見る',
    steps: [
      '写真を押すと大きくなる。横に送ると次の写真。',
      '「いいね！」は一覧からも押せる。コメントは報告を開いて書く。自分のコメントは消せる。',
      '前の報告は、「活動報告」の上の欄で探せる。演奏した曲・場所・参加した人の名前でも見つかる。',
    ],
    clip: { gif: postsGif, still: postsStill },
  },
  {
    id: 'profile',
    title: 'マイページを書く',
    steps: [
      'アイコンは、写真を選ぶと保存される。',
      '名前・楽器・自己紹介を変えたら「保存する」を押す。',
      'お知らせメールを止めるときは、「お知らせメール」のチェックを外して「保存する」を押す。',
    ],
    clip: { gif: profileGif, still: profileStill },
  },
  {
    id: 'push',
    title: 'スマホの通知を受け取る',
    steps: [
      'iPhone は、はじめに Safari の共有ボタンから「ホーム画面に追加」を選ぶ。できた「BOLD軽音」を開いてログインする。',
      'マイページの「スマホの通知」で「この端末で受け取る」を押し、許可する。',
      '届くのは、お知らせメールと同じ内容。押すと、そのページが開く。',
      'オン・オフは端末ごと。ログアウトすると止まる。',
    ],
  },
  {
    id: 'invite',
    title: '新しいメンバーを招待する',
    steps: ['「メンバー」のいちばん下の「招待の文面をコピー」を押し、相手に送る。'],
  },
]

/** AI の機能が使えるとき（鍵が設定されているとき）だけ出す */
export const ASSISTANT_TOPIC: GuideTopic = {
  id: 'assistant',
  title: 'AIに頼む',
  steps: [
    'ホームの「やること」の黄色い帯の「AIに頼む」を押すと、その頼みが始まる。',
    '日程調整などを作るときは「AIに頼む」の例文を押す。〇〇を書き換えて頼む。',
    'ほかのことも、欄に書けば頼める。',
    '予定の登録など、ほかの人にも見える操作は先に内容が出る。「実行する」を押すまで保存されない。',
    '自分のアイコンも変えられる。欄の下で写真を選んで頼む。',
    '部のチャットに貼る文も作れる（例: まだ答えていない人への催促の文を作って）。',
    '使える量には、5時間と1週間の上限がある。使った割合と戻る時刻は、入力欄の下に出る。',
    '削除はできない。それぞれの画面で消す。',
  ],
  clip: { gif: assistantGif, still: assistantStill },
}

export const ASSISTANT_ADMIN_TOPIC: GuideTopic = {
  id: 'assistant-report',
  title: '活動報告をAIに頼む',
  steps: [
    '「AIに頼む」の例文「〇〇の活動報告を作って」を押す。〇〇を予定の名前に書き換えて頼む。',
    '当日の様子を聞かれるので、短く書く。写真と動画は、欄の下で選ぶ。',
    '「頼む」を押すと、できた報告が出る。直したいところは書いて頼む。',
    '「実行する」で公開される。メンバーにお知らせメールが届く。',
  ],
  clip: { gif: assistantReportGif, still: assistantReportStill },
}

export const ADMIN_TOPICS: GuideTopic[] = [
  {
    id: 'schedule-new',
    title: '予定を登録する',
    steps: [
      '「予定」の「活動の予定を登録する」か「ライブを登録する」を押す。',
      '題名・日時・場所を入力する。場所の地図は自動で付く。ライブは課題曲も書ける。',
      '「登録する」を押す。メンバーにお知らせメールが届く。',
      '同じような予定は、前の予定の「この予定をもとに登録」から作れる。',
      'これからの予定の日時や場所を変えたときと削除したときも、メールが届く。',
      '未回答の人には、予定の2日前の18時台にメールが届く（お知らせメールを止めている人を除く）。2日前に登録した予定では前日に届き、前日に登録した予定では届かない。',
      '早く知らせたいときは、予定のページの「催促の文面をコピー」を押し、部のチャットに貼る。',
      '部のチャットなどで聞いた出欠は、予定のページの「ほかの人の出欠を入れる」から入れる。',
    ],
    clip: { gif: scheduleNewGif, still: scheduleNewStill },
  },
  {
    id: 'tasks',
    title: '準備の担当を決める',
    steps: [
      '予定のページの「準備を足す」を開く。スタジオの予約・写真の撮影・活動報告は入力済み。1行に1つずつ書き、「足す」を押す。',
      '「担当を決める」を開き、人を選んで保存する。担当になった人にメールが届く。',
      '「未定」のままにすると、メンバーが自分で担当に入れる。',
      '終わったら「済みにする」を押す。押せるのは担当の人と管理者。',
      '残っている準備は、担当の人のホームの「やること」に出る。担当の決まっていない準備は、管理者のホームに出る。',
    ],
    clip: { gif: tasksGif, still: tasksStill },
  },
  {
    id: 'songs-decide',
    title: '演奏する曲を決める',
    steps: [
      '「曲」の「曲の投票を作る」を押し、題名・ライブ・締切を入力する。メンバーにお知らせメールが届く。',
      '前回選ばれなかった曲は、作るときに引き継げる。',
      '締切の前日の18時台に、未投票の人へメールが届く（お知らせメールを止めている人を除く）。前日に作った投票では締切の日に届き、締切の日に作った投票では届かない。',
      '票が集まったら「曲を決める」を押す。5位までの曲が選ばれているので、違うところだけ直す。',
      '「この曲に決める」を押すと、動画と担当がライブの課題曲に入る。メンバーにお知らせメールが届く。',
    ],
  },
  {
    id: 'fees-new',
    title: 'お金を集める・渡す',
    steps: [
      '予定のページの「参加する人から集金する」を押す。参加と答えた人が選ばれている。予定と関係のない集金は「集金」の「集金の表を作る」から。',
      '金額は、1人あたりか合計で入れる。合計は人数で割られる。金額が違う人だけ、選んでから名前の横に入れる。',
      'サイトに登録していない人は、「登録していない人」の欄に1行に1人ずつ書く。金額が違う人は「鈴木 1500」のように書く。メールは届かないので、部のチャットで知らせる。',
      '「作成する」を押す。選んだメンバーに、自分の金額の書かれたメールが届く。',
      '受け取ったら、その人の「受け取った」を押す。',
      '期限を入れると、前日の18時台に未払いの人へメールが届く（お知らせメールを止めている人を除く）。前日に作った表では期限の日に届き、期限の日に作った表では届かない。',
      '残っている人には、表のページの「文面をコピー」を押し、部のチャットに貼る。',
    ],
    clip: { gif: feesNewGif, still: feesNewStill },
  },
  {
    id: 'report',
    title: '活動報告を書く',
    steps: [
      '終わった予定は、ホームの「やること」に出る。「報告を書く」を押す。',
      '日時・場所・参加した人は入力済み。写真を選び、感想を足す。',
      '一覧では、1枚目の写真が大きく出る。ほかの写真の「1枚目に」を押すと変わる。',
      '「公開する」を押す。メンバーにお知らせメールが届く。',
      '途中で画面を閉じても、同じ端末で開けば続きから書ける。別の端末で続きを書くときは「下書き保存」を押す。',
    ],
    clip: { gif: reportGif, still: reportStill },
  },
  {
    id: 'video',
    title: '活動報告に動画を付ける',
    steps: [
      '活動報告を書く画面の「動画」で選ぶ。部の YouTube とつないであれば、限定公開で上がる。',
      'iPhone は、選んだあとに待ち時間がある。iPhone が動画を変換している時間で、長い動画ほどかかる。',
      '送り終わるまで、画面を閉じない。',
      '「YouTube の1日の上限に達しました」と出たら、翌日の同じ時刻よりあとにやり直す。',
    ],
  },
]

export const SITE_ADMIN_TOPICS: GuideTopic[] = [
  {
    id: 'members',
    title: 'メンバーを管理する',
    steps: ['管理メニューの「メンバーの管理」で、役割の変更と削除ができる。削除は元に戻せない。', '「管理者」は、予定と活動報告を作れる。「サイト管理者」は、メンバーの管理とバックアップもできる。'],
  },
]
