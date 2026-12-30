import { hasRole } from '@/lib/utils/role';
import type { UserRole } from '@/types';

describe('hasRole', () => {
  it('指定したロール以上なら true', () => {
    expect(hasRole('operator', 'operator')).toBe(true);
    expect(hasRole('manager', 'operator')).toBe(true);
    expect(hasRole('admin', 'manager')).toBe(true);
  });

  it('指定したロール未満なら false', () => {
    expect(hasRole('viewer', 'operator')).toBe(false);
    expect(hasRole('operator', 'manager')).toBe(false);
    expect(hasRole('manager', 'admin')).toBe(false);
  });

  it('未知のロールには権限を与えない', () => {
    expect(hasRole('unknown' as UserRole, 'viewer')).toBe(false);
  });
});
