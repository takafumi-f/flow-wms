import {
  AUDIT_ACTION_LABELS, formatAuditDetails, getChanges, getRecordValues,
} from '@/lib/utils/audit';
import { getClientIp } from '@/lib/utils/client-ip';

describe('getChanges / getRecordValues', () => {
  it('[U-AUD-01] 変わった項目だけを、変更前と変更後の組で返す', () => {
    const before = { name: 'A', price: 1, note: null, day: new Date(0) };
    expect(getChanges(before, { name: 'B', price: 1, note: 'x', day: new Date(0) }))
      .toEqual({ before: { name: 'A', note: null }, after: { name: 'B', note: 'x' } });
    expect(getChanges(before, before)).toEqual({ before: {}, after: {} });
  });

  it('[U-AUD-02] IDと自動で変わる日時は残さない', () => {
    const row = { id: '1', tenant_id: '2', created_by: '3', updated_at: new Date(), code: 'A', note: null };
    expect(getRecordValues(row)).toEqual({ code: 'A' });
    expect(getChanges(row, { ...row, id: '9', updated_at: new Date(0) })).toEqual({ before: {}, after: {} });
  });
});

describe('formatAuditDetails', () => {
  it('[U-AUD-03] 変更前があれば「変更前 → 変更後」、なければ値だけを表示する', () => {
    expect(formatAuditDetails({ unit_price: 100, note: null }, { unit_price: 120, note: '急ぎ' }))
      .toEqual(['単価: 100 → 120', '備考: （なし） → 急ぎ']);
    expect(formatAuditDetails(null, { location: 'A-01', quantity: 0 })).toEqual(['棚: A-01', '数量: 0']);
    expect(formatAuditDetails(null, null)).toEqual([]);
  });

  it('[U-AUD-04] 状態や権限を日本語にし、知らない値はそのまま表示する', () => {
    expect(formatAuditDetails(
      { status: 'pending', is_active: true, role: 'viewer' },
      { status: 'cancelled', is_active: false, role: 'その他' },
    )).toEqual(['状態: 未処理 → キャンセル', '有効: はい → いいえ', '権限: 閲覧者 → その他']);
    expect(formatAuditDetails(null, { new_field: 1 })).toEqual(['new_field: 1']);
    expect(AUDIT_ACTION_LABELS.login_failed).toBe('ログイン失敗');
  });
});

describe('getClientIp', () => {
  const ipOf = (value?: string) => getClientIp(new Headers(value ? { 'x-forwarded-for': value } : {}));

  it('[U-AUD-05] 転送元の一覧の、先頭のIPアドレスを返す', () => {
    expect(ipOf('192.0.2.10, 10.0.0.1')).toBe('192.0.2.10');
    expect(ipOf('::ffff:192.0.2.10')).toBe('192.0.2.10');
    expect(ipOf('2001:db8::1')).toBe('2001:db8::1');
  });

  it('[U-AUD-06] IPアドレスではない値は、わからないものとして扱う', () => {
    expect(ipOf()).toBeNull();
    expect(ipOf("1.1.1.1'; DROP TABLE users")).toBeNull();
    expect(ipOf('999.0.0.1')).toBeNull();
  });
});
