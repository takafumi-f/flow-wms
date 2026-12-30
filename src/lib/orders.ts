import type { TransactionSql } from 'postgres';
import { BusinessError } from '@/lib/api-helpers';

// 入荷予定・出荷指示に、別の会社の商品や取引先が登録されないようにする
export async function assertOrderReferences(
  tx: TransactionSql,
  tenantId: string,
  { itemIds, partnerId }: { itemIds: string[]; partnerId?: string | null },
): Promise<void> {
  const [unknownItem] = await tx`
    SELECT 1 FROM unnest(${itemIds}::uuid[]) AS line(item_id)
    WHERE NOT EXISTS (
      SELECT 1 FROM items i WHERE i.id = line.item_id AND i.tenant_id = ${tenantId}
    )
  `;
  if (unknownItem) throw new BusinessError('商品が見つかりません', 422);

  if (!partnerId) return;
  const [partner] = await tx`
    SELECT 1 FROM partners WHERE id = ${partnerId} AND tenant_id = ${tenantId}
  `;
  if (!partner) throw new BusinessError('取引先が見つかりません', 422);
}
