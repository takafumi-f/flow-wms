// アカウント作成を受け付けるか。メールアドレスの本人確認がまだないため、
// 本番環境では、SIGNUP_ENABLED=true と明示したときだけ受け付ける
export function isSignupEnabled(env: Record<string, string | undefined> = process.env): boolean {
  if (env.SIGNUP_ENABLED) return env.SIGNUP_ENABLED === 'true';
  return env.NODE_ENV !== 'production';
}
