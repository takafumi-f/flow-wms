import type { z } from 'zod';

const format = (value: number | bigint) => value.toLocaleString('ja-JP');

// 入力エラーを、画面にそのまま表示できる日本語にする。スキーマの項目に文章を書いた場合は、そちらが使われる
export function getInputErrorMessage(issue: z.core.$ZodRawIssue): string {
  if (issue.input === undefined || issue.input === null) return '入力してください';

  switch (issue.code) {
    case 'too_small':
      if (issue.origin === 'string') {
        return issue.minimum === 1 ? '入力してください' : `${format(issue.minimum)}文字以上で入力してください`;
      }
      if (issue.origin === 'array') {
        return issue.minimum === 1 ? '入力してください' : `${format(issue.minimum)}件以上にしてください`;
      }
      return issue.inclusive
        ? `${format(issue.minimum)}以上の数を入力してください`
        : `${format(issue.minimum)}より大きい数を入力してください`;
    case 'too_big':
      if (issue.origin === 'string') return `${format(issue.maximum)}文字以内で入力してください`;
      if (issue.origin === 'array') return `${format(issue.maximum)}件以内にしてください`;
      return issue.inclusive
        ? `${format(issue.maximum)}以下の数を入力してください`
        : `${format(issue.maximum)}より小さい数を入力してください`;
    case 'invalid_type':
      if (issue.expected === 'int') return '整数で入力してください';
      if (issue.expected === 'number') return '数字で入力してください';
      return '形式が正しくありません';
    case 'invalid_format':
      return issue.format === 'email' ? 'メールアドレスの形式が正しくありません' : '形式が正しくありません';
    case 'invalid_value':
      return '選択肢から選んでください';
    default:
      return '入力内容に誤りがあります';
  }
}
