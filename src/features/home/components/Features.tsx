import Link from 'next/link'
import { isAiConfigured } from '@/lib/ai'
import clips from '../clips.json'
import { FEATURES, MORE_FEATURES } from '../features.content'
import { FeatureClip } from './FeatureClip'

/** ログインしていない人に見せる、機能の紹介 */
export function Features() {
  // AI の鍵が無い間は、使い方のページやメニューと同じく、AI の分を出さない
  const features = FEATURES.filter(({ clip }) => clip !== 'top-ai' || isAiConfigured())
  return (
    <>
      <h2 className="features-title">このサイトでできること</h2>
      {features.map(({ clip, title, lead, points }) => (
        <section key={clip} className="feature">
          <div className="feature-text">
            <h3>{title}</h3>
            <p className="feature-lead">{lead}</p>
            <ul className="dot-list">
              {points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          </div>
          <div className="feature-clip">
            <FeatureClip name={clip} title={title} clip={clips[clip]} />
          </div>
        </section>
      ))}
      <section className="feature-more">
        <h3>ほかにできること</h3>
        <p>
          {MORE_FEATURES.map(({ id, label }, index) => (
            <span key={id}>
              {index > 0 && <span className="sep">|</span>}
              <Link href={`/guide#${id}`}>{label}</Link>
            </span>
          ))}
        </p>
        <p>
          <Link href="/guide">使い方をすべて見る »</Link>
        </p>
      </section>
      <section className="feature-end">
        <p>部員は、Googleのアカウントで登録できます。</p>
        <div className="top-links">
          <Link href="/auth/signup" className="top-login">
            新規登録
          </Link>
          <Link href="/auth/signin">ログイン</Link>
        </div>
      </section>
    </>
  )
}
