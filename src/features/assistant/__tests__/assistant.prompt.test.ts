import { systemPrompt } from '../assistant.prompt'

const member = systemPrompt('member')
const admin = systemPrompt('admin')
const siteAdmin = systemPrompt('site_admin')

/** 管理者の道具（予定の登録・曲の投票を作る・準備を足す・集金の表・活動報告）の進め方 */
const ADMIN_STEPS = [
  '予定: 必須は日時',
  '曲の投票: 必須は無い',
  '課題曲を足す: 必須は',
  '準備を足す: 必須は',
  '準備の担当: 必須は',
  '集金の表: 必須は',
  '活動報告: 必須は無い',
  '活動報告に写真や動画を足す: 必須は',
  '# 活動報告の進め方',
  'create_report',
  '「すぐ公開して」「下書きだけ」',
  '活動報告を書く頼みは',
  'やった練習を登録する',
  '写真と動画を選べる',
  '金額や数は',
]

describe('systemPrompt', () => {
  it('メンバーには、持っていない道具の進め方を渡さない', () => {
    for (const text of ADMIN_STEPS) expect(member).not.toContain(text)
    // メンバーも使う道具の進め方は残す
    for (const text of ['日程調整: 必須は候補の日時', '曲の候補: 必須は曲名だけ', '日程調整の回答と曲の投票への票: 必須は', '日程を決める: いちばん集まれる日が同点なら', '懇親会があるか（任意）: 日程調整を作る頼みで', '場所は、前の予定で使った場所を並べる']) expect(member).toContain(text)
    // 日付の決まりは、メンバーにも要る（「この前の練習、どうだった？」）。管理者には、登録の例を足す
    expect(member).toContain('済んだことの話なら、過ぎた日のうちいちばん近い日にする')
    expect(admin).toContain('活動報告を作る・やった練習を登録するなど、済んだことの話なら、過ぎた日のうちいちばん近い日にする')
    // 写真は、アイコンにするものだけを選べる
    expect(member).toContain('アイコンにする写真を、下の『写真を選ぶ』から選んでください')
    expect(member).not.toContain('動画1')
  })

  it('メンバーにも、だれができるかは書く（断るときの理由になる）', () => {
    for (const text of ['登録と変更は管理者', '投票を作るのは管理者', '足すのは管理者', '表を作るのは管理者', '書くのは管理者', '権限が無くてできないことは、管理者に頼むように案内する']) expect(member).toContain(text)
  })

  it('管理者には、管理者の道具の進め方を渡す', () => {
    for (const text of ADMIN_STEPS) expect(admin).toContain(text)
    expect(admin).toContain('日程や曲を決める: 日程は、いちばん集まれる日が同点なら')
    expect(admin).toContain('懇親会があるか（任意）: 予定か日程調整を作る頼みで')
    expect(admin).toContain('写真・動画を、下の『写真を選ぶ』『動画を選ぶ』から選んでください')
    // より新しい予定の下書きがあれば、その続きにする。まだ報告の無い予定が無ければ、いちばん新しい下書きの続きにする
    expect(admin).toContain('それより新しい予定の下書きがあれば、その下書きの続きにする')
    expect(admin).toContain('まだ報告の無い予定が無く、下書きだけがあるときは、いちばん新しい下書きの続きにする')
    expect(member).not.toContain('report_drafts')
    // 下書きの続きは、書いてある文を残して足す。公開まで行う
    expect(admin).toContain('update_post で直す（3 の create_report の代わり。下書きに書いてある文は残して足し、publish: true を付ける。「下書き」と言われたときだけ付けない）')
    // 下書きのある予定では、create_report は断られる。続きを直す
    expect(admin).toContain('その予定の report が「下書きがある」なら、新しく作らずに、その下書きを get_post で読んで、update_post で直す')
    expect(member).not.toContain('update_post')
  })

  it('バックアップの道具は、サイト管理者にだけ書く。ほかの人には、サイト管理者に頼むように伝えさせる', () => {
    expect(siteAdmin).toContain('get_backup と take_backup')
    expect(siteAdmin).toContain('「バックアップ」の画面 /backup')
    for (const text of [member, admin]) {
      expect(text).not.toContain('take_backup')
      expect(text).not.toContain('/backup')
      expect(text).toContain('今すぐ保存するのは、サイト管理者だけ。頼まれたら、サイト管理者に頼むように伝える')
    }
    // バックアップのほかは、管理者と同じ
    expect(siteAdmin.split('\n').filter((line) => !line.startsWith('- バックアップ: '))).toEqual(admin.split('\n').filter((line) => !line.startsWith('- バックアップ: ')))
  })

  it('どの役割にも、できないことを案内する先を書く', () => {
    for (const text of [member, admin, siteAdmin]) {
      expect(text).toContain('ログアウト（マイページ /profile のいちばん下の「ログアウト」）')
      expect(text).toContain('「メンバーの管理」の画面 /users/manage。サイト管理者だけ')
      expect(text).toContain('活動報告は編集画面（管理者だけ')
      expect(text).toContain('決めた日程調整を受付中に戻すこと（予定を削除したあとに、作った人と管理者が、日程調整の画面の「受付中に戻す」で戻せる')
      // id を入れて組み立てる path は書かない（「id は見せない」「path が分からないときは書かない」とぶつかる）
      expect(text).not.toContain('/posts/〈id〉/edit')
    }
    // 編集画面の path（edit_path）は、管理者の get_post にしか無い。メンバーには書かない
    expect(member).not.toContain('edit_path')
    expect(admin).toContain('活動報告は編集画面（管理者だけ。get_post の edit_path）')
  })

  it('「全部」と言い切られたら、聞かずに全部進めさせる', () => {
    for (const text of [member, admin]) expect(text).toContain('当てはまるものを全部並べて1回で聞き、まとめて進める。「全部参加で」のように、全部と言い切られていれば、聞かずに全部進める')
  })

  it('予定の登録を頼まれたメンバーには、日程調整で自分から予定を作れることも教えさせる', () => {
    expect(member).toContain('予定の登録を頼まれたときは、日程調整を作って自分で日程を決めれば予定になることも伝える')
    expect(admin).not.toContain('予定の登録を頼まれたときは')
  })

  it('集金の表では、立て替えた人の分を、作ったあとに済みにさせる', () => {
    expect(admin).toContain('集めるときに、立て替えた人が表に入っていれば、作ったあとに settle_fee で、その人の分に「受け取った」を付ける')
    expect(member).not.toContain('settle_fee')
  })

  it('スマホの通知は、お知らせメールを止めていても届くと教えさせる', () => {
    for (const text of [member, admin]) expect(text).toContain('スマホの通知: お知らせメールと同じ内容が届く（お知らせメールを止めていても届く）')
  })

  it('ほかの人の日程調整の回答を頼まれたら、本人に送る文面を一緒に出させる', () => {
    for (const text of [member, admin]) expect(text).toContain('ほかの人の回答を頼まれたら、本人に送る文面（get_share_text）を一緒に出す')
  })

  it('役割が同じなら、毎回同じ文になる。知らない役割は、メンバーと同じ', () => {
    expect(systemPrompt('admin')).toBe(admin)
    expect(systemPrompt('unknown')).toBe(member)
    expect(member).not.toBe(admin)
  })
})
