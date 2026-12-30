import {
  ItemSchema, ItemUpdateSchema, LocationSchema, PasswordSchema, UserUpdateSchema,
} from '@/lib/schemas';

describe('PasswordSchema', () => {
  it('[U-MST-01] パスワードは、8文字以上で英字・数字・記号を含めば通る', () => {
    expect(PasswordSchema.safeParse('abcd123!').success).toBe(true);
  });

  it.each(['abc123!', 'abcdefgh!', '12345678!', 'abcd1234', 'abcd123 '])('[U-MST-02] パスワード %p は通らない', (v) => {
    expect(PasswordSchema.safeParse(v).success).toBe(false);
  });

  it('[U-MST-03] パスワードは、bcrypt の上限である72バイトを超えると通らない', () => {
    expect(PasswordSchema.safeParse(`a1!${'x'.repeat(69)}`).success).toBe(true);
    expect(PasswordSchema.safeParse(`a1!${'x'.repeat(70)}`).success).toBe(false);
    expect(PasswordSchema.safeParse(`a1!${'あ'.repeat(24)}`).success).toBe(false);
  });
});

describe('マスタのスキーマ', () => {
  it('[U-MST-04] 商品は、空白だけのコードや名前を受け付けない', () => {
    expect(ItemSchema.safeParse({ code: ' ', name: '商品' }).success).toBe(false);
    expect(ItemSchema.safeParse({ code: 'A', name: ' ' }).success).toBe(false);
    expect(ItemSchema.parse({ code: ' A ', name: '商品' })).toMatchObject({ code: 'A', unit: '個', unitPrice: 0 });
  });

  it('[U-MST-05] 更新では、コードを無視し、有効・無効の指定を必須にする', () => {
    expect(ItemUpdateSchema.safeParse({ name: '商品' }).success).toBe(false);
    expect(ItemUpdateSchema.parse({ code: 'X', name: '商品', isActive: true })).not.toHaveProperty('code');
  });

  it('[U-MST-06] 棚コードは英数字とハイフンに限る', () => {
    const base = { zone: 'A', locationType: 'picking' };
    expect(LocationSchema.safeParse({ ...base, code: 'A-01-01-1' }).success).toBe(true);
    expect(LocationSchema.safeParse({ ...base, code: 'A 01' }).success).toBe(false);
    expect(LocationSchema.safeParse({ ...base, code: '棚1' }).success).toBe(false);
  });

  it('[U-MST-07] ユーザーの更新では、パスワードを省略できる', () => {
    const user = {
      name: '山田', role: 'viewer', isActive: true,
      warehouseId: '00000000-0000-0000-0000-000000000010',
    };
    expect(UserUpdateSchema.safeParse(user).success).toBe(true);
    expect(UserUpdateSchema.safeParse({ ...user, password: 'short' }).success).toBe(false);
  });

  it('[U-MST-08] IDは、版の番号がなくても受け付け、形式が違えば受け付けない', () => {
    const isValid = (warehouseId: string) => UserUpdateSchema.safeParse({
      name: '山田', role: 'viewer', isActive: true, warehouseId,
    }).success;
    expect(isValid('7f3c1e2a-1b2c-4d3e-8f4a-0123456789ab')).toBe(true);
    expect(isValid('00000000-0000-0000-0000-000000000010')).toBe(true);
    for (const id of ['', 'abc', '7f3c1e2a1b2c4d3e8f4a0123456789ab', '7f3c1e2a-1b2c-4d3e-8f4a-0123456789ab ']) {
      expect(isValid(id)).toBe(false);
    }
  });
});
