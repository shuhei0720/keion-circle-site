'use server'

import { AuthError } from 'next-auth'
import { redirect } from 'next/navigation'
import { actionError, formText } from '@/lib/action'
import { signIn } from '@/lib/auth'
import type { FormState } from '@/lib/form-state'
import { safeReturnPath } from './auth.logic'
import { isUnverifiedLogin, requestPasswordReset, resendVerification, resetPassword, signUp } from './auth.service'

export type SignInState = FormState & { unverifiedEmail?: string }

/** メールアドレスとパスワードでログインする。成功したら、元いたページへ戻る */
export async function signInAction(_prev: SignInState, formData: FormData): Promise<SignInState> {
  const email = formText(formData, 'email').trim()
  const password = formText(formData, 'password')
  const redirectTo = safeReturnPath(formText(formData, 'callbackUrl'))
  try {
    await signIn('credentials', { email, password, redirectTo })
  } catch (err) {
    if (err instanceof AuthError) {
      if (await isUnverifiedLogin(email, password)) {
        return { error: 'メールアドレスの確認がまだ終わっていません。登録のときに届いたメールのリンクを開いてください。', unverifiedEmail: email }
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
    await signUp(
      { name: formText(formData, 'name'), email: formText(formData, 'email'), password: formText(formData, 'password'), passwordConfirm: formText(formData, 'passwordConfirm') },
      new Date()
    )
  } catch (err) {
    return actionError('auth.signUp', err)
  }
  return { error: null, saved: true }
}

export async function resendVerificationAction(_prev: FormState, formData: FormData): Promise<FormState> {
  try {
    await resendVerification(formText(formData, 'email'), new Date())
  } catch (err) {
    return actionError('auth.resendVerification', err)
  }
  return { error: null, saved: true }
}

export async function forgotPasswordAction(_prev: FormState, formData: FormData): Promise<FormState> {
  try {
    await requestPasswordReset(formText(formData, 'email'), new Date())
  } catch (err) {
    return actionError('auth.forgotPassword', err)
  }
  return { error: null, saved: true }
}

export async function resetPasswordAction(_prev: FormState, formData: FormData): Promise<FormState> {
  try {
    await resetPassword({ token: formText(formData, 'token'), password: formText(formData, 'password'), passwordConfirm: formText(formData, 'passwordConfirm') }, new Date())
  } catch (err) {
    return actionError('auth.resetPassword', err)
  }
  redirect('/auth/signin?reset=done')
}
