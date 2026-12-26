// 活動報告の動画の送り先（ブラウザ専用）。YouTube とつながっていれば YouTube、まだならサイトの保存先。
import type { VideoDestination } from '@/features/media/components/VideoPicker'
import { formatBytes } from '@/features/media/media.logic'
import { uploadVideo } from '@/features/media/upload/video-upload'
import { uploadToYouTube } from '@/features/youtube/upload/youtube-upload'

export const VIDEO_DESTINATIONS: Record<'youtube' | 'site', VideoDestination> = {
  youtube: {
    name: 'youtubeUrls',
    accept: 'video/*,.mp4,.mov,.m4v,.webm,.mkv,.avi',
    label: '動画を選ぶ（YouTube に限定公開で上がります。長い動画も可）',
    note: '元の画質のまま送ります。1GB で数分〜20分ほどです。Wi-Fi 推奨。',
    upload: uploadToYouTube,
    doneText: ({ bytes }) => `送信済み（${formatBytes(bytes)}）。YouTube の処理が終わると再生できます。`,
  },
  site: {
    name: 'videoUrls',
    accept: 'video/mp4,video/quicktime,video/webm,video/x-m4v,.mp4,.mov,.m4v,.webm',
    label: '動画を選ぶ（長い動画も可）',
    note: '1時間の動画で10〜30分ほどかかります。Wi-Fi 推奨。',
    // 端末の中で軽い形（720p）に変換しながら、小分けにして送る
    upload: uploadVideo,
    doneText: ({ bytes, converted }) => `送信済み（${formatBytes(bytes)}・${converted ? '変換済み' : '元の動画のまま'}）`,
  },
}
