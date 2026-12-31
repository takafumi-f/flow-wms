import type { ISql, TransactionSql } from 'postgres';
import type { z } from 'zod';
import { BusinessError } from '@/lib/api-helpers';
import sql from '@/lib/db';
import type { ReceivingOrderLineSchema, ShippingOrderLineSchema } from '@/lib/schemas';
import { isUuid } from '@/lib/utils/uuid';
import type { PickingMethod, ReceivingStatus, ShippingCarrier, ShippingStatus } from '@/types';

type Values = Record<string, unknown>;

// 検索して選ぶ欄の、選択済みの商品・取引先
interface Choice { id: string; code: string; name: string }

// 配送先に住所を入れられる顧客。項目の名前は取引先一覧のAPIに合わせる
export interface Customer extends Choice {
  postal_code: string | null;
  address: string | null;
  tel: string | null;
}

export interface EditableReceivingOrder {
  id: string;
  status: ReceivingStatus;
  orderNumber: string;
  supplier: Choice | null;
  expectedDate: string | null;
  note: string | null;
  lines: { item: Choice; orderedQty: number; lotNumber: string | null; expiryDate: string | null }[];
}

export interface EditableShippingOrder {
  id: string;
  status: ShippingStatus;
  orderNumber: string;
  customer: Customer | null;
  pickingMethod: PickingMethod;
  priority: number;
  requiredDate: string | null;
  shippingCarrier: ShippingCarrier | null;
  shipToName: string | null;
  shipToPostal: string | null;
  shipToAddress: string | null;
  shipToTel: string | null;
  note: string | null;
  lines: { item: Choice; orderedQty: number }[];
}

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

// 修正で省略された項目を除き、元の値を残す
export function omitUndefined(values: Values): Values {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined));
}

// 明細は登録日時の順に表示する。NOW() は1つのトランザクションの中で変わらないため、
// 入力した順になるように、1行ごとの時刻を入れる
export async function insertReceivingLines(
  tx: TransactionSql,
  orderId: string,
  lines: z.infer<typeof ReceivingOrderLineSchema>[],
): Promise<void> {
  for (const line of lines) {
    await tx`
      INSERT INTO receiving_order_lines (
        receiving_order_id, item_id, ordered_qty, lot_number, expiry_date, created_at
      ) VALUES (
        ${orderId}, ${line.itemId}, ${line.orderedQty},
        ${line.lotNumber ?? null}, ${line.expiryDate ?? null}, clock_timestamp()
      )
    `;
  }
}

export async function insertShippingLines(
  tx: TransactionSql,
  orderId: string,
  lines: z.infer<typeof ShippingOrderLineSchema>[],
): Promise<void> {
  for (const line of lines) {
    await tx`
      INSERT INTO shipping_order_lines (shipping_order_id, item_id, ordered_qty, created_at)
      VALUES (${orderId}, ${line.itemId}, ${line.orderedQty}, clock_timestamp())
    `;
  }
}

// 監査ログに残す入荷予定の内容。修正の前と後に取得して比べる
export async function getReceivingContent(tx: ISql, id: string): Promise<Values> {
  const [content] = await tx`
    SELECT ro.order_number, p.name AS supplier,
           to_char(ro.expected_date, 'YYYY-MM-DD') AS expected_date, ro.note,
           (SELECT string_agg(
                     i.code || ' × ' || rol.ordered_qty
                       || COALESCE('（ロット ' || rol.lot_number || '）', '')
                       || COALESCE('（期限 ' || to_char(rol.expiry_date, 'YYYY-MM-DD') || '）', ''),
                     '、' ORDER BY rol.created_at, i.code, rol.id)
            FROM receiving_order_lines rol JOIN items i ON i.id = rol.item_id
            WHERE rol.receiving_order_id = ro.id) AS lines
    FROM receiving_orders ro LEFT JOIN partners p ON p.id = ro.supplier_id
    WHERE ro.id = ${id}
  `;
  return content;
}

// 監査ログに残す出荷指示の内容。配送先は個人情報のため含めない
export async function getShippingContent(tx: ISql, id: string): Promise<Values> {
  const [content] = await tx`
    SELECT so.order_number, p.name AS customer, so.picking_method, so.priority,
           to_char(so.required_date, 'YYYY-MM-DD') AS required_date, so.shipping_carrier, so.note,
           (SELECT string_agg(i.code || ' × ' || sol.ordered_qty, '、' ORDER BY sol.created_at, sol.id)
            FROM shipping_order_lines sol JOIN items i ON i.id = sol.item_id
            WHERE sol.shipping_order_id = so.id) AS lines
    FROM shipping_orders so LEFT JOIN partners p ON p.id = so.customer_id
    WHERE so.id = ${id}
  `;
  return content;
}

// 入荷予定の修正画面に表示する内容。倉庫にない場合は null
export async function getEditableReceivingOrder(
  id: string,
  warehouseId: string,
): Promise<EditableReceivingOrder | null> {
  if (!isUuid(id)) return null;
  const [order] = await sql<EditableReceivingOrder[]>`
    SELECT ro.id, ro.status, ro.order_number AS "orderNumber", ro.note,
           to_char(ro.expected_date, 'YYYY-MM-DD') AS "expectedDate",
           CASE WHEN p.id IS NOT NULL
                THEN json_build_object('id', p.id, 'code', p.code, 'name', p.name) END AS supplier,
           (SELECT COALESCE(json_agg(json_build_object(
                     'item', json_build_object('id', i.id, 'code', i.code, 'name', i.name),
                     'orderedQty', rol.ordered_qty, 'lotNumber', rol.lot_number,
                     'expiryDate', rol.expiry_date
                   ) ORDER BY rol.created_at, i.code, rol.id), '[]')
            FROM receiving_order_lines rol JOIN items i ON i.id = rol.item_id
            WHERE rol.receiving_order_id = ro.id) AS lines
    FROM receiving_orders ro LEFT JOIN partners p ON p.id = ro.supplier_id
    WHERE ro.id = ${id} AND ro.warehouse_id = ${warehouseId}
  `;
  return order ?? null;
}

// 出荷指示の修正画面に表示する内容。倉庫にない場合は null
export async function getEditableShippingOrder(
  id: string,
  warehouseId: string,
): Promise<EditableShippingOrder | null> {
  if (!isUuid(id)) return null;
  const [order] = await sql<EditableShippingOrder[]>`
    SELECT so.id, so.status, so.order_number AS "orderNumber", so.note, so.priority,
           so.picking_method AS "pickingMethod", so.shipping_carrier AS "shippingCarrier",
           to_char(so.required_date, 'YYYY-MM-DD') AS "requiredDate",
           so.ship_to_name AS "shipToName", so.ship_to_postal AS "shipToPostal",
           so.ship_to_address AS "shipToAddress", so.ship_to_tel AS "shipToTel",
           CASE WHEN p.id IS NOT NULL
                THEN json_build_object(
                  'id', p.id, 'code', p.code, 'name', p.name,
                  'postal_code', p.postal_code, 'address', p.address, 'tel', p.tel
                ) END AS customer,
           (SELECT COALESCE(json_agg(json_build_object(
                     'item', json_build_object('id', i.id, 'code', i.code, 'name', i.name),
                     'orderedQty', sol.ordered_qty
                   ) ORDER BY sol.created_at, sol.id), '[]')
            FROM shipping_order_lines sol JOIN items i ON i.id = sol.item_id
            WHERE sol.shipping_order_id = so.id) AS lines
    FROM shipping_orders so LEFT JOIN partners p ON p.id = so.customer_id
    WHERE so.id = ${id} AND so.warehouse_id = ${warehouseId}
  `;
  return order ?? null;
}
