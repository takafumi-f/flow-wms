import type { OrderUsage } from '@/lib/tenants';
import { calcUsagePercent, isWithinPlanLimit, ORDER_WARNING_PERCENT } from '@/lib/utils/tenant';

// 今月の受注数が契約の上限に近づいたら知らせる
export async function OrderLimitNotice({ tenantId }: { tenantId: string }) {
  const [{ default: sql }, { getOrderUsage }] = await Promise.all([
    import('@/lib/db'), import('@/lib/tenants'),
  ]);
  const usage = await getOrderUsage(sql, tenantId);
  if (!usage || calcUsagePercent(usage.count, usage.limit) < ORDER_WARNING_PERCENT) return null;
  return <Notice {...usage} />;
}

function Notice({ count, limit }: OrderUsage) {
  const text = `今月の受注数は ${count.toLocaleString('ja-JP')} / ${limit.toLocaleString('ja-JP')} 件です。`;
  return isWithinPlanLimit(count, limit) ? (
    <p role="status" className="rounded-md bg-yellow-50 px-3 py-2 text-sm text-yellow-800">
      {text}上限に達すると、新しい出荷指示を登録できなくなります
    </p>
  ) : (
    <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-600">
      {text}ご契約の上限に達したため、新しい出荷指示を登録できません。上限の変更は、FLOW WMS の運営会社へご連絡ください
    </p>
  );
}
