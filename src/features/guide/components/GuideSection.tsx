import clips from '../clips.json'
import type { GuideTopic } from '../guide.content'
import type { Clip } from '../guide.logic'
import { GuideClip } from './GuideClip'

/** 使い方の1項目。手順と、あれば操作の動画 */
export function GuideSection({ topic }: { topic: GuideTopic }) {
  const clip = (clips as Record<string, Clip | undefined>)[topic.id]
  const title = <h3 className="entry-title">{topic.title}</h3>
  return (
    <section id={topic.id} className="entry guide-topic">
      {clip ? (
        <GuideClip name={topic.id} title={topic.title} steps={topic.steps} clip={clip}>
          {title}
        </GuideClip>
      ) : (
        <div>
          {title}
          <ol className="guide-steps">
            {topic.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </div>
      )}
    </section>
  )
}
