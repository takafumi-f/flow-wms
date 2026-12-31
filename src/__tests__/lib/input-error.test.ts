import { z } from 'zod';
import {
  ItemSchema, LocationSchema, PartnerSchema, PasswordChangeSchema, ReceivingOrderSchema, SignupSchema,
  UserSchema, WarehouseSchema,
} from '@/lib/schemas';

// 最初のエラーの文章を返す
const messageOf = (schema: z.ZodType, input: unknown) => schema.safeParse(input).error?.issues[0].message;

it('[U-ERR-01] 未入力は「入力してください」とする', () => {
  const text = z.string().trim().min(1);
  for (const input of [undefined, null, '', '  ']) expect(messageOf(text, input)).toBe('入力してください');
  expect(messageOf(ReceivingOrderSchema, { orderNumber: 'A', lines: [] })).toBe('入力してください');
});

it('[U-ERR-02] 長さと大きさの制限を、数を示して伝える', () => {
  expect(messageOf(z.string().max(1000), 'x'.repeat(1001))).toBe('1,000文字以内で入力してください');
  expect(messageOf(z.string().min(8), 'x')).toBe('8文字以上で入力してください');
  expect(messageOf(z.number().max(10), 11)).toBe('10以下の数を入力してください');
  expect(messageOf(z.number().min(1), 0)).toBe('1以上の数を入力してください');
  expect(messageOf(z.number().positive(), 0)).toBe('0より大きい数を入力してください');
  expect(messageOf(z.array(z.string()).max(1), ['a', 'b'])).toBe('1件以内にしてください');
});

it('[U-ERR-03] 種類と形式の誤りを伝える', () => {
  expect(messageOf(z.number().int(), 1.5)).toBe('整数で入力してください');
  expect(messageOf(z.coerce.number(), 'abc')).toBe('数字で入力してください');
  expect(messageOf(z.string().email(), 'abc')).toBe('メールアドレスの形式が正しくありません');
  expect(messageOf(z.enum(['a', 'b']), 'c')).toBe('選択肢から選んでください');
  expect(messageOf(z.guid(), 'abc')).toBe('形式が正しくありません');
  const order = { orderNumber: 'A', lines: [{ itemId: '00000000-0000-0000-0000-000000000001', orderedQty: 1 }] };
  for (const expectedDate of ['2026-02-31', '6/24']) {
    expect(messageOf(ReceivingOrderSchema, { ...order, expectedDate })).toBe('正しい日付を入力してください');
  }
});

it('[U-ERR-04] 項目に決めた文章があれば、それを使う', () => {
  expect(messageOf(LocationSchema.pick({ code: true }), { code: '棚1' }))
    .toBe('棚コードは英数字とハイフンで入力してください');
  expect(messageOf(PasswordChangeSchema, { currentPassword: 'x', newPassword: 'a1!' }))
    .toBe('パスワードは8文字以上にしてください');
});

it('[U-ERR-05] マスタとアカウントの入力エラーに、英語を含めない', () => {
  const schemas = {
    ItemSchema, LocationSchema, PartnerSchema, PasswordChangeSchema, SignupSchema, UserSchema, WarehouseSchema,
  };
  for (const [name, schema] of Object.entries(schemas)) {
    const inputOf = (value: unknown) => Object.fromEntries(Object.keys(schema.shape).map((key) => [key, value]));
    for (const input of [{}, inputOf(-1.5), inputOf('x'.repeat(600)), inputOf({})]) {
      const messages = schema.safeParse(input).error?.issues.map((issue) => issue.message) ?? [];
      expect([name, messages.length > 0]).toEqual([name, true]);
      expect(messages.filter((message) => /[A-Za-z]/.test(message))).toEqual([]);
    }
  }
});
