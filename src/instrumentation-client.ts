// 画面の準備より先に、ブラウザの中で1回だけ動く（Next.js の決まった名前のファイル）。
import { watchInstallPrompt } from '@/features/members/install-prompt'

// どのページで、いつ合図が出るか分からない。画面の準備を待っていると、先に出た合図を受け取れない
watchInstallPrompt()
