import { NextRequest, NextResponse } from 'next/server';
import {
  requireSession, requireWarehouseRole, isSessionUser, apiError, BusinessError, isUniqueViolation,
  toErrorResponse,
} from '@/lib/api-helpers';
import { recordAudit } from '@/lib/audit';
import {
  assertOrderReferences, getShippingContent, insertShippingLines, omitUndefined,
} from '@/lib/orders';
import { ShippingOrderUpdateSchema } from '@/lib/schemas';
import { returnPickedStock } from '@/lib/shipping';
import { getChanges } from '@/lib/utils/audit';
import { hasRole } from '@/lib/utils/role';
import { isUuid } from '@/lib/utils/uuid';
import sql from '@/lib/db';

const SHIP_TO_COLUMNS = ['ship_to_name', 'ship_to_postal', 'ship_to_address', 'ship_to_tel'];

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireSession();
  if (!isSessionUser(user)) return user;

  const { id } = await params;
  if (!isUuid(id)) return apiError('出荷指示が見つかりません', 404);

  const [order] = await sql`
    SELECT so.*, p.name AS customer_name
    FROM shipping_orders so
    LEFT JOIN partners p ON p.id = so.customer_id
    WHERE so.id = ${id}
      AND so.warehouse_id = ${user.warehouseId!}
  `;

  if (!order) return apiError('出荷指示が見つかりません', 404);

  const lines = await sql`
    SELECT sol.*, i.code AS item_code, i.name AS item_name, i.unit,
           l.code AS location_code
    FROM shipping_order_lines sol
    JOIN items i ON i.id = sol.item_id
    LEFT JOIN locations l ON l.id = sol.location_id
    WHERE sol.shipping_order_id = ${id}
    ORDER BY sol.created_at, sol.id
  `;

  return NextResponse.json({ ...order, lines });
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireWarehouseRole('operator');
  if (!isSessionUser(user)) return user;

  const { id } = await params;
  const body = await req.json().catch(() => null);
  if (!body) return apiError('入力内容に誤りがあります', 400);

  // ほかの状態への変更は、ピッキング（picking）と出荷確定（ship）のAPIだけで行う
  if (body.status && body.status !== 'cancelled') {
    return apiError('この状態には変更できません', 400);
  }

  // 状態と追跡番号のほかの項目があれば、内容の修正として扱う
  const isEdit = Object.keys(body).some((key) => !['status', 'trackingNumber'].includes(key));
  if (isEdit && (body.status || body.trackingNumber)) {
    return apiError('内容の修正と、キャンセル・追跡番号の変更は同時にできません', 400);
  }
  const parsed = isEdit ? ShippingOrderUpdateSchema.safeParse(body) : null;
  if (parsed && !parsed.success) {
    return apiError('入力内容に誤りがあります', 400, parsed.error.flatten());
  }
  const content = parsed?.data;

  try {
    const updated = await sql.begin(async (tx) => {
      // ピッキングは明細、出荷指示の順に行を押さえる。互いに待ち合わないように、同じ順にする
      await tx`
        SELECT 1 FROM shipping_order_lines sol
        JOIN shipping_orders so ON so.id = sol.shipping_order_id
        WHERE so.id = ${id} AND so.warehouse_id = ${user.warehouseId}
        ORDER BY sol.id
        FOR UPDATE OF sol
      `;
      // 確定の処理と同時に行われても、確定後の状態を変えないように行を押さえる
      const [order] = await tx`
        SELECT * FROM shipping_orders
        WHERE id = ${id} AND warehouse_id = ${user.warehouseId}
        FOR UPDATE
      `;
      if (!order) throw new BusinessError('出荷指示が見つかりません', 404);

      if (content) {
        if (['shipped', 'cancelled'].includes(order.status)) {
          throw new BusinessError('出荷済みまたはキャンセル済みの出荷指示は修正できません', 422);
        }
        // 取り出した商品と指示が食い違わないように、ピッキングを始めた後は変えない
        if (order.status !== 'pending') {
          throw new BusinessError('ピッキングを始めた出荷指示は修正できません', 422);
        }
        await assertOrderReferences(tx, user.tenantId, {
          itemIds: content.lines.map((l) => l.itemId), partnerId: content.customerId,
        });

        const before = await getShippingContent(tx, id);
        const [row] = await tx`
          UPDATE shipping_orders SET ${tx(omitUndefined({
            order_number: content.orderNumber, customer_id: content.customerId,
            picking_method: content.pickingMethod, priority: content.priority,
            required_date: content.requiredDate, shipping_carrier: content.shippingCarrier,
            ship_to_name: content.shipToName, ship_to_postal: content.shipToPostal,
            ship_to_address: content.shipToAddress, ship_to_tel: content.shipToTel,
            note: content.note,
          }))}
          WHERE id = ${id}
          RETURNING *
        `;
        // 明細のIDも新しくなるため、修正前に開いた画面からはピッキングできない
        await tx`DELETE FROM shipping_order_lines WHERE shipping_order_id = ${id}`;
        await insertShippingLines(tx, id, content.lines);

        const changes = getChanges(before, await getShippingContent(tx, id));
        // 配送先は個人情報のため、変えたことだけを残す
        const isShipToChanged = SHIP_TO_COLUMNS.some((column) => row[column] !== order[column]);
        await recordAudit(tx, req.headers, user, {
          action: 'update',
          targetType: 'shipping_order', targetId: id, targetLabel: row.order_number,
          before: changes.before,
          after: { ...changes.after, ...(isShipToChanged && { ship_to: '変更' }) },
        });
        return row;
      }

      if (body.status && ['shipped', 'cancelled'].includes(order.status)) {
        throw new BusinessError('出荷済みまたはキャンセル済みの出荷指示は、状態を変更できません', 422);
      }
      if (body.status && order.status !== 'pending') {
        if (!hasRole(user.role, 'manager')) {
          throw new BusinessError('ピッキング開始後のキャンセルは、マネージャー以上だけができます', 403);
        }
        await returnPickedStock(tx, {
          orderId: id, warehouseId: user.warehouseId, userId: user.id,
        });
      }

      const [row] = await tx`
        UPDATE shipping_orders
        SET status = COALESCE(${body.status ?? null}, status),
            tracking_number = COALESCE(${body.trackingNumber ?? null}, tracking_number)
        WHERE id = ${id}
        RETURNING *
      `;
      await recordAudit(tx, req.headers, user, {
        action: body.status ? 'cancel' : 'update',
        targetType: 'shipping_order', targetId: id, targetLabel: row.order_number,
        ...getChanges(order, row),
      });
      return row;
    });
    return NextResponse.json(updated);
  } catch (err) {
    if (isUniqueViolation(err)) {
      return apiError(`出荷番号「${content?.orderNumber}」はすでに登録されています`, 409);
    }
    return toErrorResponse(err, '[PUT /api/shipping/:id]');
  }
}
