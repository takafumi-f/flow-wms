import type { Sql, TransactionSql } from 'postgres';
import { BusinessError } from '@/lib/api-helpers';
import { getTokyoDate } from '@/lib/utils/date';
import { getTenantLimits, isWithinPlanLimit, type PlanLimits, type TenantContract } from '@/lib/utils/tenant';
import type { SessionUser } from '@/types';

// 管理者によるユーザーと倉庫の変更を、会社ごとに1件ずつ順番に処理する。
// 同時に操作されても、契約の上限を超えたり、管理者がいなくなったりしないようにするため
export async function lockTenantForAdminChange(
  tx: TransactionSql,
  actor: SessionUser,
): Promise<PlanLimits> {
  const [tenant] = await tx<TenantContract[]>`
    SELECT plan, max_orders_per_month, max_users, max_warehouses
    FROM tenants WHERE id = ${actor.tenantId} FOR UPDATE
  `;
  // ログイン中に無効化・権限変更された管理者の操作を受け付けない
  const [admin] = await tx`
    SELECT 1 FROM users
    WHERE id = ${actor.id} AND tenant_id = ${actor.tenantId} AND is_active AND role = 'admin'
  `;
  if (!tenant || !admin) throw new BusinessError('この操作を行う権限がありません', 403);
  return getTenantLimits(tenant);
}

export interface OrderUsage {
  count: number;
  limit: number;
}

// 今月（日本時間）に登録した出荷指示の件数。会社の全倉庫の合計で、キャンセルした分も含む
async function countMonthlyOrders(db: Sql | TransactionSql, tenantId: string): Promise<number> {
  const [row] = await db`
    SELECT COUNT(*)::int AS cnt
    FROM shipping_orders so
    JOIN warehouses w ON w.id = so.warehouse_id
    WHERE w.tenant_id = ${tenantId}
      AND so.created_at >= date_trunc('month', ${getTokyoDate()}::date::timestamp) AT TIME ZONE 'Asia/Tokyo'
  `;
  return row.cnt;
}

// 上限のない会社では null を返す
export async function getOrderUsage(db: Sql, tenantId: string): Promise<OrderUsage | null> {
  const [tenant] = await db<TenantContract[]>`
    SELECT plan, max_orders_per_month, max_users, max_warehouses FROM tenants WHERE id = ${tenantId}
  `;
  const limit = getTenantLimits(tenant).maxOrdersPerMonth;
  return limit === Infinity ? null : { count: await countMonthlyOrders(db, tenantId), limit };
}

export async function assertCanAddOrder(tx: TransactionSql, tenantId: string): Promise<void> {
  // 同時に登録されても上限を超えないように、会社ごとに1件ずつ数える
  const [tenant] = await tx<TenantContract[]>`
    SELECT plan, max_orders_per_month, max_users, max_warehouses
    FROM tenants WHERE id = ${tenantId} FOR NO KEY UPDATE
  `;
  const limit = getTenantLimits(tenant).maxOrdersPerMonth;
  if (limit !== Infinity && !isWithinPlanLimit(await countMonthlyOrders(tx, tenantId), limit)) {
    throw new BusinessError(
      `今月の受注数が、ご契約の上限（${limit.toLocaleString('ja-JP')}件）に達しているため登録できません`,
      422,
    );
  }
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
    throw new BusinessError(`ご契約で有効にできるユーザーは${maxUsers}人までです`, 422);
  }
}

export async function assertCanAddActiveWarehouse(
  tx: TransactionSql,
  tenantId: string,
  maxWarehouses: number,
): Promise<void> {
  const [row] = await tx`
    SELECT COUNT(*)::int AS cnt FROM warehouses WHERE tenant_id = ${tenantId} AND is_active
  `;
  if (!isWithinPlanLimit(row.cnt, maxWarehouses)) {
    throw new BusinessError(`ご契約で有効にできる倉庫は${maxWarehouses}か所までです`, 422);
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
