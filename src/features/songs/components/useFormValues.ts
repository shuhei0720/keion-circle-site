import { useCallback, useLayoutEffect, useState, type RefObject } from 'react'

/**
 * フォームの入力欄の中身を、変わるたびに読む（合計や残りの票を出すため）。欄の値は、ブラウザに持たせたままにする。
 * 画面の準備ができる前に選ばれた分も、はじめに読む。
 * @param paused 欄を押せなくしている間は true（押せない欄は読めないので、前に読んだ中身を使い続ける）
 * @param source 欄のもとの値。ほかの画面で変わって欄が作り直されたら、読み直す
 * @returns values: 読む前と、保存できて欄が元に戻ったあとは null（元の値を使う）
 */
export function useFormValues(ref: RefObject<HTMLFormElement | null>, paused = false, source = ''): { values: FormData | null; readValues: () => void; forgetValues: () => void } {
  const [values, setValues] = useState<FormData | null>(null)
  const readValues = useCallback(() => {
    if (!paused) setValues(ref.current && new FormData(ref.current))
  }, [ref, paused])
  useLayoutEffect(readValues, [readValues, source])
  return { values, readValues, forgetValues: () => setValues(null) }
}
