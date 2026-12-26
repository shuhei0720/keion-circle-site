// YouTube の接続と動画の記録を、まっさらに戻す（テスト用。ローカルのデータベースだけ）。
import { withDatabase } from './database'

export async function resetYouTube(): Promise<void> {
  await withDatabase(async (prisma) => {
    await prisma.youTubeConnection.deleteMany()
    await prisma.youTubeVideo.deleteMany()
  })
}
