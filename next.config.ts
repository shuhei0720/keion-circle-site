import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== 'production'

const nextConfig: NextConfig = {
  reactStrictMode: true,

  // 写真は、表示する枠に合わせた大きさを配る（原寸の写真をそのまま送らない）
  images: {
    formats: ['image/webp'],
    // 変換結果を 31 日間使い回す（写真は差し替えず、別のファイルとして保存するため）
    minimumCacheTTL: 60 * 60 * 24 * 31,
    // 作る大きさを絞る（変換回数を抑える）
    imageSizes: [96, 240],
    deviceSizes: [480, 828, 1200, 2048],
    qualities: [75],
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '*.supabase.co',
        pathname: '/storage/v1/object/public/**',
      },
      // ローカル開発では scripts/dev-storage.js が写真を配る
      ...(isDev
        ? [{ protocol: 'http' as const, hostname: 'localhost', pathname: '/storage/v1/object/public/**' }]
        : []),
    ],
    dangerouslyAllowLocalIP: isDev,
  },
};

export default nextConfig;
