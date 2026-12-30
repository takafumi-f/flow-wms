import type { Plan } from '@/types';

export interface PlanLimits {
  maxOrdersPerMonth: number;
  maxUsers: number;
  maxWarehouses: number;
}

export const PLAN_LABELS: Record<Plan, string> = {
  free: 'フリー',
  starter: 'スターター',
  growth: 'グロース',
  enterprise: 'エンタープライズ',
};

const PLAN_LIMITS: Record<Plan, PlanLimits> = {
  free:         { maxOrdersPerMonth: 100,      maxUsers: 2,        maxWarehouses: 1 },
  starter:      { maxOrdersPerMonth: 3_000,    maxUsers: 10,       maxWarehouses: 1 },
  growth:       { maxOrdersPerMonth: 30_000,   maxUsers: 30,       maxWarehouses: 3 },
  enterprise:   { maxOrdersPerMonth: Infinity, maxUsers: Infinity, maxWarehouses: Infinity },
};

export function getPlanLimits(plan: Plan): PlanLimits {
  return PLAN_LIMITS[plan];
}

// 会社ごとに設定した上限（tenants の項目）
export interface TenantContract {
  plan: Plan;
  max_orders_per_month: number;
  max_users: number;
  max_warehouses: number;
}

// 会社に適用する上限。エンタープライズは、設定した値にかかわらず無制限
export function getTenantLimits(tenant: TenantContract): PlanLimits {
  if (tenant.plan === 'enterprise') return PLAN_LIMITS.enterprise;
  return {
    maxOrdersPerMonth: tenant.max_orders_per_month,
    maxUsers: tenant.max_users,
    maxWarehouses: tenant.max_warehouses,
  };
}

export function isWithinPlanLimit(current: number, limit: number): boolean {
  return limit === Infinity || current < limit;
}

// 受注数がこの割合になったら知らせる
export const ORDER_WARNING_PERCENT = 80;

export function calcUsagePercent(current: number, limit: number): number {
  if (limit === Infinity || limit === 0) return 0;
  return Math.min(100, Math.round((current / limit) * 100));
}
