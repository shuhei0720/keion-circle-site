import type { NextConfig } from "next";

/**
 * 写真の保存先（Supabase Storage）。ここに置かれた写真だけを、小さく変換して配る。
 * 環境変数から決めるので、独自ドメインやローカルの代役（scripts/dev-storage.js）でもそのまま動く。
 */
function imageSource(): { protocol: 'http' | 'https'; hostname: string; port: string; local: boolean } | null {
  try {
    const url = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '')
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    return {
      protocol: url.protocol === 'http:' ? 'http' : 'https',
      hostname: url.hostname,
      port: url.port,
      local: ['localhost', '127.0.0.1'].includes(url.hostname),
    }
  } catch {
    return null
  }
}

const source = imageSource()

const nextConfig: NextConfig = {
  reactStrictMode: true,

  // AGENTS.md は人が決めたルールの置き場所なので、開発サーバーに書き足させない
  agentRules: false,
  experimental: { agentUpgrade: false },

  // ほかのサイトの中に、このサイトの画面を埋め込ませない。透明にして重ねると、見ている人に、気づかせずにボタンを押させられる
  // X-Frame-Options は、frame-ancestors を知らない古いブラウザのため。
  // CSP の、行き先を並べる指定（script-src・img-src など）は付けない。写真・動画・YouTube などの行き先を全部書き出すことになり、漏れるとその機能が止まる
  headers: async () => [
    {
      source: '/:path*',
      headers: [
        { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
        { key: 'X-Frame-Options', value: 'DENY' },
      ],
    },
    // 活動報告・ログインしていない人のトップ（最近の活動報告が出る）・ログインなしで答える日程調整には、人の名前や写真が載る。
    // リンクを知っている人は読めるが、検索には載せない
    ...['/', '/posts/:path*', '/answer/:path*'].map((source) => ({ source, headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow, noimageindex' }] })),
  ],

  // 写真は、表示する枠に合わせた大きさを配る（原寸の写真をそのまま送らない）
  images: {
    formats: ['image/webp'],
    // 変換結果を 31 日間使い回す（写真は差し替えず、別のファイルとして保存するため）
    minimumCacheTTL: 60 * 60 * 24 * 31,
    // 作る大きさを絞る（変換回数を抑える）
    imageSizes: [96, 240],
    deviceSizes: [480, 828, 1200, 2048],
    qualities: [75],
    // 変換するのは、自分の保存先に置いた写真だけ（よその Supabase の画像を変換させて、変換の枠を使われないようにする）。
    // 保存先が設定されていないときだけ、Supabase 全体を許す（ビルド時に設定を渡し忘れても、写真が出なくならないように）
    remotePatterns: source
      ? [{ protocol: source.protocol, hostname: source.hostname, port: source.port, pathname: '/storage/v1/object/public/**' }]
      : [{ protocol: 'https', hostname: '*.supabase.co', pathname: '/storage/v1/object/public/**' }],
    // 保存先がローカルの代役のとき（開発・テスト）だけ、ローカルのアドレスからの取得を許す
    dangerouslyAllowLocalIP: source?.local ?? false,
  },
};

export default nextConfig;
