'use client'

import { FormError } from '@/components/FormError'
import { SubmitButton } from '@/components/SubmitButton'
import { useFormAction } from '@/components/useFormAction'
import { EMPTY_FORM_STATE } from '@/lib/form-state'
import type { ThumbnailState } from '../posts.types'

type Props = {
  action: (prev: ThumbnailState, formData: FormData) => Promise<ThumbnailState>
  current: string | null
  groups: { title: string; photos: string[] }[]
}

/** サムネに使う写真を選ぶボタンの並び。押すと、その写真に変わる */
export function ThumbnailChoices({ action, current, groups }: Props) {
  const [state, form] = useFormAction<ThumbnailState>(action, EMPTY_FORM_STATE)
  return (
    <form {...form}>
      {state.saved && (
        <p className="note" role="status">
          {state.later ? '写真を変えました。YouTube の上限のため、YouTube のほうは 毎日 朝4時ごろの処理で変わります。' : '変えました。YouTube では、前のサムネがしばらく出ることがあります。'}
        </p>
      )}
      <FormError message={state.error} />
      {groups.map(({ title, photos }) => (
        <section key={title}>
          <h2 className="section-title">{title}</h2>
          <ul className="photo-choices">
            {photos.map((url, index) => (
              <li key={url}>
                <SubmitButton name="photoUrl" value={url} className="photo-choice" disabled={url === current} ariaLabel={`${title} ${index + 1}${url === current ? '（いまの写真）' : 'に変える'}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={url} alt="" width={320} height={135} />
                  {url === current && <span className="photo-choice-mark">いまの写真</span>}
                </SubmitButton>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </form>
  )
}
