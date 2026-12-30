import type { TransactionSql } from 'postgres';
import { BusinessError } from '@/lib/api-helpers';
import { getPlanLimits, isWithinPlanLimit } from '@/lib/utils/tenant';
import type { Plan, SessionUser } from '@/types';

// ユーザーの登録・更新を、テナント単位で1件ずつ順番に処理する。
// 同時に操作されても、契約の人数を超えたり、管理者がいなくなったりしないようにするため
export async function lockTenantForUserChange(
  tx: TransactionSql,
  actor: SessionUser,
): Promise<{ maxUsers: number }> {
  const [tenant] = await tx`
    SELECT plan, max_users FROM tenants WHERE id = ${actor.tenantId} FOR UPDATE
  `;
  // ログイン中に無効化・権限変更された管理者の操作を受け付けない
  const [admin] = await tx`
    SELECT 1 FROM users
    WHERE id = ${actor.id} AND tenant_id = ${actor.tenantId} AND is_active AND role = 'admin'
  `;
  if (!tenant || !admin) throw new BusinessError('この操作を行う権限がありません', 403);

  const isUnlimited = getPlanLimits(tenant.plan as Plan)?.maxUsers === Infinity;
  return { maxUsers: isUnlimited ? Infinity : Number(tenant.max_users) };
}

export async function assertCanAddActiveUser(
  tx: TransactionSql,
  tenantId: string,
  maxUsers: number,
): Promise<void> {
  const [row] = await tx`
    SELECT COUNT(*)::int AS cnt FROM users WHERE tenant_id = ${tenantId} AND is_active
  `;
  if (!isWithinPlanLimit(row.cnt, maxUsers)) {
    throw new BusinessError(`ご契約のプランで有効にできるユーザーは${maxUsers}人までです`, 422);
  }
}

// 自分の会社の有効な倉庫であることを確かめて返す
export async function getActiveWarehouse(
  tx: TransactionSql,
  tenantId: string,
  warehouseId: string,
): Promise<{ name: string }> {
  const [warehouse] = await tx<{ name: string }[]>`
    SELECT name FROM warehouses WHERE id = ${warehouseId} AND tenant_id = ${tenantId} AND is_active
  `;
  if (!warehouse) throw new BusinessError('担当倉庫が見つかりません', 422);
  return warehouse;
}
