import { POST as complete } from '@/app/api/receiving/[id]/complete/route';
import { POST as inspect } from '@/app/api/receiving/[id]/inspect/route';
import sql from '@/lib/db';
import { loginAs } from './helpers/auth';
import {
  addItem, addLocation, addReceiving, addStock, createTenant, find, getHistory, getStock,
  type Tenant,
} from './helpers/data';
import { call, callAtOnce, freezeTime } from './helpers/request';

let tenant: Tenant;
let itemId: string;
let order: { id: string; lineIds: string[] };

beforeEach(async () => {
  tenant = await createTenant();
  itemId = (await addItem(tenant)).id;
  await addLocation(tenant, 'A-01');
  order = await addReceiving(tenant, [{ item_id: itemId, ordered_qty: 10 }]);
  loginAs(tenant.operator);
});

const scan = (overrides = {}, id = order.id) => call(inspect, {
  id, body: { lineId: order.lineIds[0], scannedQty: 1, locationCode: 'A-01', ...overrides },
});
const receivedQty = async (lineId = order.lineIds[0]) => (
  (await find('receiving_order_lines', lineId)).received_qty
);

describe('入荷検品', () => {
  it('[A-RIN-01] 検品した数量を在庫に加え、履歴を残す', async () => {
    const res = await scan({ scannedQty: 4 });
    expect(res).toEqual({
      status: 200, body: { success: true, receivedQty: 4, orderStatus: 'in_progress' },
    });
    expect(await receivedQty()).toBe(4);
    expect(await getStock(tenant)).toEqual([
      expect.objectContaining({ location: 'A-01', itemId, quantity: 4 }),
    ]);
    expect(await getHistory(tenant)).toEqual([{
      type: 'receive', quantity: 4, location: 'A-01', lot: null,
      referenceId: order.id, userId: tenant.operator.id,
    }]);
    expect((await find('receiving_orders', order.id)).status).toBe('in_progress');
  });

  it('[A-RIN-02] 全明細が予定数に達したら、自動で入荷完了にする', async () => {
    const twoLines = await addReceiving(tenant, [
      { item_id: itemId, ordered_qty: 10 }, { item_id: itemId, ordered_qty: 5 },
    ]);
    const [first, second] = twoLines.lineIds;
    const partial = await scan({ lineId: first, scannedQty: 10 }, twoLines.id);
    expect(partial.body.orderStatus).toBe('in_progress');
    const last = await scan({ lineId: second, scannedQty: 5 }, twoLines.id);
    expect(last.body.orderStatus).toBe('completed');

    const saved = await find('receiving_orders', twoLines.id);
    expect(saved.status).toBe('completed');
    expect(saved.received_at).toBeInstanceOf(Date);
  });

  it('[A-RIN-03] 棚・商品・ロット・期限が同じ在庫は合算する', async () => {
    const same = { lotNumber: 'L1', expiryDate: '2027-01-31' };
    await scan({ ...same, scannedQty: 4 });
    await scan({ ...same, scannedQty: 3 });
    expect(await getStock(tenant)).toEqual([
      expect.objectContaining({ quantity: 7, lot: 'L1', expiry: '2027-01-31' }),
    ]);
  });

  it('[A-RIN-04] 商品・ロット・期限のどれかが違えば、別の在庫にする', async () => {
    const location = await addLocation(tenant, 'B-01');
    const otherItem = await addItem(tenant);
    await addStock(tenant, otherItem.id, 9, { location_id: location.id });
    await scan({ locationCode: 'B-01', scannedQty: 1 });
    expect((await getStock(tenant)).map((s) => [s.itemId, s.quantity]))
      .toEqual([[itemId, 1], [otherItem.id, 9]]);
    await sql`DELETE FROM inventory WHERE warehouse_id = ${tenant.warehouseId}`;

    await scan({ lotNumber: 'L1', expiryDate: '2027-01-31', scannedQty: 1 });
    await scan({ lotNumber: 'L1', expiryDate: '2027-02-28', scannedQty: 2 });
    await scan({ lotNumber: 'L2', expiryDate: '2027-01-31', scannedQty: 3 });
    expect(await getStock(tenant)).toEqual([
      expect.objectContaining({ lot: 'L1', expiry: '2027-01-31', quantity: 1 }),
      expect.objectContaining({ lot: 'L1', expiry: '2027-02-28', quantity: 2 }),
      expect.objectContaining({ lot: 'L2', expiry: '2027-01-31', quantity: 3 }),
    ]);
  });

  describe('既存の在庫がある棚への格納', () => {
    const oldDate = '2026-01-10T00:00:00.000Z';
    const now = '2026-06-24T03:00:00.000Z';

    const scanOnto = async (quantity: number) => {
      const location = await addLocation(tenant, 'B-01');
      await addStock(tenant, itemId, quantity, { location_id: location.id, received_at: oldDate });
      freezeTime(now);
      await scan({ locationCode: 'B-01', scannedQty: 2 });
      const [stock] = await getStock(tenant);
      return { quantity: stock.quantity, receivedAt: stock.receivedAt.toISOString() };
    };

    it('[A-RIN-05] 合算するときは、古い入荷日を残す', async () => {
      expect(await scanOnto(5)).toEqual({ quantity: 7, receivedAt: oldDate });
    });

    it('[A-RIN-06] 在庫が0になった行を再利用するときは、入荷日を新しくする', async () => {
      expect(await scanOnto(0)).toEqual({ quantity: 2, receivedAt: now });
    });
  });

  it('[A-RIN-07] 予定のロットは残し、在庫には検品したロットを登録する', async () => {
    order = await addReceiving(tenant, [{ item_id: itemId, ordered_qty: 10, lot_number: 'PLAN' }]);
    await scan({ lotNumber: 'ACTUAL' });
    expect((await find('receiving_order_lines', order.lineIds[0])).lot_number).toBe('PLAN');
    expect((await getStock(tenant))[0].lot).toBe('ACTUAL');
    expect((await getHistory(tenant))[0].lot).toBe('ACTUAL');
  });

  it('[A-RIN-08] 残数を超える検品はできない', async () => {
    expect((await scan({ scannedQty: 11 })).status).toBe(422);
    expect(await receivedQty()).toBe(0);
    expect(await getStock(tenant)).toEqual([]);
  });

  it('[A-RIN-09] ロット管理品のロットと、期限管理品の期限は必須', async () => {
    const lotItem = await addItem(tenant, { lot_managed: true });
    const expiryItem = await addItem(tenant, { expiry_managed: true });
    order = await addReceiving(tenant, [
      { item_id: lotItem.id, ordered_qty: 1 }, { item_id: expiryItem.id, ordered_qty: 1 },
    ]);
    const [lotLine, expiryLine] = order.lineIds;
    expect((await scan({ lineId: lotLine, expiryDate: '2027-01-31' })).status).toBe(422);
    expect((await scan({ lineId: expiryLine, lotNumber: 'L1' })).status).toBe(422);
    expect(await getStock(tenant)).toEqual([]);

    expect((await scan({ lineId: lotLine, lotNumber: 'L1' })).status).toBe(200);
    expect((await scan({ lineId: expiryLine, expiryDate: '2027-01-31' })).status).toBe(200);
  });

  it('[A-RIN-10] 存在しない棚と無効な棚には格納できない', async () => {
    await addLocation(tenant, 'OFF-1', { is_active: false });
    for (const locationCode of ['NONE', 'OFF-1']) {
      expect((await scan({ locationCode })).status).toBe(422);
    }
    expect(await receivedQty()).toBe(0);
    expect(await getStock(tenant)).toEqual([]);
  });

  it('[A-RIN-11] 完了・キャンセル済みの入荷予定は検品できない', async () => {
    for (const status of ['completed', 'cancelled']) {
      order = await addReceiving(tenant, [{ item_id: itemId, ordered_qty: 10 }], { status });
      expect((await scan()).status).toBe(409);
    }
    expect(await getStock(tenant)).toEqual([]);
  });

  it('[A-RIN-12] 別の会社の入荷予定は検品できない', async () => {
    const other = await createTenant();
    order = await addReceiving(other, [{ item_id: (await addItem(other)).id, ordered_qty: 10 }]);
    expect((await scan()).status).toBe(404);
    expect(await receivedQty()).toBe(0);

    // 自分の会社でも、別の入荷予定の明細とは組み合わせられない
    const [first, second] = [
      await addReceiving(tenant, []),
      await addReceiving(tenant, [{ item_id: itemId, ordered_qty: 10 }]),
    ];
    expect((await scan({ lineId: second.lineIds[0] }, first.id)).status).toBe(404);
    expect(await getStock(tenant)).toEqual([]);
  });

  it('[A-RIN-13] 入力の形式に誤りがあれば拒否する', async () => {
    const invalid = [
      { scannedQty: 0 }, { scannedQty: 1.5 }, { expiryDate: '2026-02-31' }, { locationCode: ' ' },
    ];
    for (const input of invalid) expect((await scan(input)).status).toBe(400);
    expect(await getStock(tenant)).toEqual([]);
  });

  it('[A-RIN-14] 同時に検品しても、予定数を超えない', async () => {
    const scanAll = () => scan({ scannedQty: 10 });
    const line = { table: 'receiving_order_lines', id: order.lineIds[0] };
    expect(await callAtOnce(line, scanAll, scanAll)).toEqual([200, 409]);
    expect(await receivedQty()).toBe(10);
    expect(await getStock(tenant)).toEqual([expect.objectContaining({ quantity: 10 })]);
  });

  it('[A-RIN-18] 同じ棚へ同時に格納しても、在庫を二重に作らない', async () => {
    const second = await addReceiving(tenant, [{ item_id: itemId, ordered_qty: 10 }]);
    const location = await addLocation(tenant, 'B-01');
    const statuses = await callAtOnce(
      { table: 'locations', id: location.id },
      () => scan({ locationCode: 'B-01', scannedQty: 4 }),
      () => scan({ locationCode: 'B-01', scannedQty: 3, lineId: second.lineIds[0] }, second.id),
    );
    expect(statuses).toEqual([200, 200]);
    expect(await getStock(tenant)).toEqual([expect.objectContaining({ quantity: 7 })]);
  });
});

describe('入荷完了', () => {
  const statusOf = async (id: string) => (await find('receiving_orders', id)).status;

  it('[A-RIN-15] 不足のまま入荷完了にできる', async () => {
    const { id } = await addReceiving(tenant, [
      { item_id: itemId, ordered_qty: 10, received_qty: 10 },
      { item_id: itemId, ordered_qty: 5, received_qty: 2 },
    ], { status: 'in_progress' });
    expect(await call(complete, { id, body: {} }))
      .toEqual({ status: 200, body: { success: true, shortageLines: 1 } });
    const saved = await find('receiving_orders', id);
    expect(saved.status).toBe('completed');
    expect(saved.received_at).toBeInstanceOf(Date);
  });

  it('[A-RIN-16] 1つも検品していなければ、入荷完了にできない', async () => {
    expect((await call(complete, { id: order.id, body: {} })).status).toBe(422);
    expect(await statusOf(order.id)).toBe('pending');
  });

  it('[A-RIN-17] 完了・キャンセル済みと、別の会社の入荷予定は完了にできない', async () => {
    const line = { item_id: itemId, ordered_qty: 10, received_qty: 5 };
    for (const status of ['completed', 'cancelled']) {
      const { id } = await addReceiving(tenant, [line], { status });
      expect((await call(complete, { id, body: {} })).status).toBe(409);
    }
    const { id } = await addReceiving(await createTenant(), [line], { status: 'in_progress' });
    expect((await call(complete, { id, body: {} })).status).toBe(404);
    expect(await statusOf(id)).toBe('in_progress');
  });

  it('[A-RIN-19] 同時に入荷完了にしても、成功するのは1回だけ', async () => {
    const { id } = await addReceiving(tenant, [
      { item_id: itemId, ordered_qty: 10, received_qty: 5 },
    ], { status: 'in_progress' });
    const finish = () => call(complete, { id, body: {} });
    expect(await callAtOnce({ table: 'receiving_orders', id }, finish, finish)).toEqual([200, 409]);
  });
});
