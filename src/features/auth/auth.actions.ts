'use server'

import { AuthError } from 'next-auth'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { actionError, formText } from '@/lib/action'
import { signIn } from '@/lib/auth'
import type { FormState } from '@/lib/form-state'
import { clientAddress, isLoginBlocked } from '@/lib/login-guard'
import { safeReturnPath } from './auth.logic'
import { isPendingSignUp, requestPasswordResetFromForm, resendVerification, setPasswordWithLink, signUp } from './auth.service'

export type SignInState = FormState & { pendingEmail?: string }

/** メールアドレスとパスワードでログインする。成功したら、元いたページへ戻る */
export async function signInAction(_prev: SignInState, formData: FormData): Promise<SignInState> {
  const email = formText(formData, 'email').trim()
  const password = formText(formData, 'password')
  const redirectTo = safeReturnPath(formText(formData, 'callbackUrl'))
  try {
    await signIn('credentials', { email, password, redirectTo })
  } catch (err) {
    if (err instanceof AuthError) {
      if (await isLoginBlocked(email, clientAddress(await headers()), new Date())) {
        return { error: 'ログインに何度も失敗したため、一時的に止めています。15分ほど待ってからやり直してください。パスワードを忘れた場合は下のリンクから再設定してください。' }
      }
      if (await isPendingSignUp(email)) {
        return { error: '登録が終わっていません。確認メールのリンクを開いてパスワードを決めてください。', pendingEmail: email }
      }
      return { error: 'メールアドレスかパスワードが正しくありません。' }
    }
    return actionError('auth.signIn', err)
  }
  return { error: null }
}

export async function googleSignInAction(formData: FormData): Promise<void> {
  await signIn('google', { redirectTo: safeReturnPath(formText(formData, 'callbackUrl')) })
}

export async function signUpAction(_prev: FormState, formData: FormData): Promise<FormState> {
  try {
    await signUp({ name: formText(formData, 'name'), email: formText(formData, 'email') }, clientAddress(await headers()), new Date())
  } catch (err) {
    return actionError('auth.signUp', err)
  }
  return { error: null, saved: true }
}

export async function resendVerificationAction(_prev: FormState, formData: FormData): Promise<FormState> {
  try {
    await resendVerification(formText(formData, 'email'), clientAddress(await headers()), new Date())
  } catch (err) {
    return actionError('auth.resendVerification', err)
  }
  return { error: null, saved: true }
}

export async function forgotPasswordAction(_prev: FormState, formData: FormData): Promise<FormState> {
  try {
    await requestPasswordResetFromForm(formText(formData, 'email'), clientAddress(await headers()), new Date())
  } catch (err) {
    return actionError('auth.forgotPassword', err)
  }
  return { error: null, saved: true }
}

const linkInput = (formData: FormData) => ({ token: formText(formData, 'token'), password: formText(formData, 'password'), passwordConfirm: formText(formData, 'passwordConfirm') })

/** 登録の完了。メールのリンクを開いた人がパスワードを決め、そのままログインする */
export async function completeSignUpAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const input = linkInput(formData)
  let email: string
  try {
    ;({ email } = await setPasswordWithLink('verify', input, new Date()))
  } catch (err) {
    return actionError('auth.completeSignUp', err)
  }
  try {
    await signIn('credentials', { email, password: input.password, redirectTo: '/' })
  } catch (err) {
    // 登録は終わっている。続けてのログインだけができなかったときは、ログイン画面へ送る
    if (err instanceof AuthError) redirect('/auth/signin?registered=1')
    throw err
  }
  return { error: null }
}

export async function resetPasswordAction(_prev: FormState, formData: FormData): Promise<FormState> {
  try {
    await setPasswordWithLink('reset', linkInput(formData), new Date())
  } catch (err) {
    return actionError('auth.resetPassword', err)
  }
  redirect('/auth/signin?reset=done')
}
