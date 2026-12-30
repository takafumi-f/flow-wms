import { GET as candidates, POST as pick } from '@/app/api/shipping/[id]/picking/route';
import { loginAs } from './helpers/auth';
import {
  addItem, addLocation, addShipping, addStock, createTenant, find, getHistory, getQuantities,
  type Tenant,
} from './helpers/data';
import { call, callAtOnce, freezeTime, muteErrorLog } from './helpers/request';

let tenant: Tenant;
let other: Tenant;
let itemId: string;
let order: { id: string; lineIds: string[] };

beforeEach(async () => {
  [tenant, other] = [await createTenant(), await createTenant()];
  itemId = (await addItem(tenant)).id;
  order = await addShipping(tenant, [{ item_id: itemId, ordered_qty: 10 }]);
  loginAs(tenant.operator);
});

const getCandidates = (id = order.id, lineId = order.lineIds[0]) => (
  call(candidates, { id, query: { lineId } })
);
const pickFrom = (inventoryId: string, pickedQty: number, target = order, line = 0) => (
  call(pick, { id: target.id, body: { lineId: target.lineIds[line], pickedQty, inventoryId } })
);
const quantityOf = async (id: string) => (await find('inventory', id)).quantity;
const statusOf = async (id: string) => (await find('shipping_orders', id)).status;

describe('ピッキング候補', () => {
  it('[A-PIC-01] 候補は、期限の近い順、入荷の古い順、棚コード順に並べ、期限切れを末尾にする', async () => {
    freezeTime('2026-06-24T03:00:00Z');
    const add = async (code: string, expiry_date: string | null, received_at: string) => (
      addStock(tenant, itemId, 1, {
        location_id: (await addLocation(tenant, code)).id, expiry_date, received_at,
      })
    );
    // 期待する順番と違う順に登録する
    await add('NO-EXPIRY', null, '2026-01-01T00:00:00Z');
    await add('EXPIRED', '2026-06-01', '2026-01-01T00:00:00Z');
    await add('SOON-NEW-B', '2026-07-01', '2026-02-02T00:00:00Z');
    await add('LATER', '2026-08-01', '2026-01-01T00:00:00Z');
    await add('SOON-NEW-A', '2026-07-01', '2026-02-02T00:00:00Z');
    await add('SOON-OLD', '2026-07-01', '2026-02-01T00:00:00Z');

    const { status, body } = await getCandidates();
    expect(status).toBe(200);
    expect(body.map((c: { locationCode: string }) => c.locationCode)).toEqual([
      'SOON-OLD', 'SOON-NEW-A', 'SOON-NEW-B', 'LATER', 'NO-EXPIRY', 'EXPIRED',
    ]);
    expect(body.map((c: { isExpired: boolean }) => c.isExpired))
      .toEqual([false, false, false, false, false, true]);
  });

  it('[A-PIC-02] 候補に、取り出せない在庫と別の商品・別の倉庫の在庫を含めない', async () => {
    const valid = await addStock(tenant, itemId, 10, { reserved_qty: 3 });
    await addStock(tenant, itemId, 0);
    await addStock(tenant, itemId, 5, { reserved_qty: 5 });
    await addStock(tenant, (await addItem(tenant)).id, 5);
    await addStock(other, itemId, 5);

    const { body } = await getCandidates();
    expect(body).toEqual([expect.objectContaining({ inventoryId: valid.id, availableQty: 7 })]);
  });

  it('[A-PIC-03] 期限切れは、期限の翌日の0時（日本時間）から', async () => {
    const stock = await addStock(tenant, itemId, 10, { expiry_date: '2026-06-24' });

    freezeTime('2026-06-24T14:59:59Z'); // 6/24 23:59:59（日本時間）
    expect((await getCandidates()).body[0].isExpired).toBe(false);
    expect((await pickFrom(stock.id, 1)).status).toBe(200);

    freezeTime('2026-06-24T15:00:00Z'); // 6/25 0:00:00（日本時間）
    expect((await getCandidates()).body[0].isExpired).toBe(true);
    expect((await pickFrom(stock.id, 1)).status).toBe(422);
    expect(await quantityOf(stock.id)).toBe(9);
  });

  it('[A-PIC-04] 入荷日を日本時間で返す', async () => {
    await addStock(tenant, itemId, 1, { received_at: '2026-01-09T23:30:00Z' });
    expect((await getCandidates()).body[0].receivedDate).toBe('2026-01-10');
  });

  it('[A-PIC-05] 候補の取得で、明細IDの誤りと別の会社の出荷指示を拒否する', async () => {
    expect((await getCandidates(order.id, 'abc')).status).toBe(400);
    const foreign = await addShipping(other, [{ item_id: itemId, ordered_qty: 1 }]);
    expect((await getCandidates(foreign.id, foreign.lineIds[0])).status).toBe(404);
    const second = await addShipping(tenant, [{ item_id: itemId, ordered_qty: 1 }]);
    expect((await getCandidates(order.id, second.lineIds[0])).status).toBe(404);
  });

  it.failing('[A-PIC-15] 候補の取得は、オペレーター以上に限る', async () => {
    loginAs(tenant.viewer);
    expect((await getCandidates()).status).toBe(403);
  });
});

describe('ピッキングの登録', () => {
  it('[A-PIC-06] ピッキングした数量を在庫から減らし、履歴を残す', async () => {
    const location = await addLocation(tenant, 'A-01');
    const stock = await addStock(tenant, itemId, 30, { location_id: location.id, lot_number: 'L1' });
    expect(await pickFrom(stock.id, 4))
      .toEqual({ status: 200, body: { success: true, pickedQty: 4 } });
    expect(await quantityOf(stock.id)).toBe(26);
    expect(await getHistory(tenant)).toEqual([{
      type: 'ship', quantity: -4, location: 'A-01', lot: 'L1',
      referenceId: order.id, userId: tenant.operator.id,
    }]);
    expect(await find('shipping_order_lines', order.lineIds[0])).toMatchObject({
      picked_qty: 4, status: 'picking', location_id: location.id, lot_number: 'L1',
    });
    expect(await statusOf(order.id)).toBe('picking');
  });

  it('[A-PIC-07] 全明細が完了したら、梱包済みにする', async () => {
    const stock = await addStock(tenant, itemId, 30);
    order = await addShipping(tenant, [
      { item_id: itemId, ordered_qty: 10 }, { item_id: itemId, ordered_qty: 5 },
    ]);
    await pickFrom(stock.id, 10, order, 0);
    expect(await statusOf(order.id)).toBe('picking');
    await pickFrom(stock.id, 5, order, 1);
    expect(await statusOf(order.id)).toBe('packed');
  });

  it('[A-PIC-08] 複数の在庫から分けて取り出せる', async () => {
    const [first, second] = [await addStock(tenant, itemId, 6), await addStock(tenant, itemId, 9)];
    await pickFrom(first.id, 6);
    expect((await pickFrom(second.id, 4)).body.pickedQty).toBe(10);
    expect([await quantityOf(first.id), await quantityOf(second.id)]).toEqual([0, 5]);
    expect((await getHistory(tenant)).map((h) => h.quantity)).toEqual([-6, -4]);
    expect(await statusOf(order.id)).toBe('packed');
  });

  it('[A-PIC-09] 必要数を超えるピッキングはできない', async () => {
    const stock = await addStock(tenant, itemId, 30);
    expect((await pickFrom(stock.id, 11)).status).toBe(422);
    expect(await quantityOf(stock.id)).toBe(30);
  });

  it('[A-PIC-10] 引当分を除いた残数を超えて取り出せない', async () => {
    const stock = await addStock(tenant, itemId, 10, { reserved_qty: 7 });
    expect((await pickFrom(stock.id, 4)).status).toBe(422);
    expect(await quantityOf(stock.id)).toBe(10);
    expect((await pickFrom(stock.id, 3)).status).toBe(200);
  });

  it('[A-PIC-11] 別の商品と別の会社の在庫は取り出せない', async () => {
    const stocks = [
      await addStock(tenant, (await addItem(tenant)).id, 10),
      await addStock(other, itemId, 10),
    ];
    for (const { id } of stocks) {
      expect((await pickFrom(id, 1)).status).toBe(404);
      expect(await quantityOf(id)).toBe(10);
    }
  });

  it('[A-PIC-12] 出荷済み・キャンセル済みの出荷指示はピッキングできない', async () => {
    const stock = await addStock(tenant, itemId, 10);
    for (const status of ['shipped', 'cancelled']) {
      const closed = await addShipping(tenant, [{ item_id: itemId, ordered_qty: 10 }], { status });
      expect((await pickFrom(stock.id, 1, closed)).status).toBe(409);
    }
    expect(await quantityOf(stock.id)).toBe(10);
  });

  it('[A-PIC-13] 別の会社の出荷指示はピッキングできない', async () => {
    const stock = await addStock(tenant, itemId, 10);
    const foreign = await addShipping(other, [{ item_id: itemId, ordered_qty: 10 }]);
    expect((await pickFrom(stock.id, 1, foreign)).status).toBe(404);
    // 自分の会社でも、別の出荷指示の明細とは組み合わせられない
    const second = await addShipping(tenant, [{ item_id: itemId, ordered_qty: 10 }]);
    expect((await pickFrom(stock.id, 1, { ...second, id: order.id })).status).toBe(404);
    expect(await quantityOf(stock.id)).toBe(10);
  });

  it('[A-PIC-14] 同じ在庫を同時に取り出しても、在庫数を超えない', async () => {
    const stock = await addStock(tenant, itemId, 10);
    const second = await addShipping(tenant, [{ item_id: itemId, ordered_qty: 10 }]);
    const statuses = await callAtOnce(
      { table: 'inventory', id: stock.id },
      () => pickFrom(stock.id, 10),
      () => pickFrom(stock.id, 10, second),
    );
    expect(statuses).toEqual([200, 422]);
    expect(await quantityOf(stock.id)).toBe(0);
    expect(await getHistory(tenant)).toHaveLength(1);
  });

  it('[A-PIC-18] 同じ明細を2人が同時にピッキングしても、必要数を超えない', async () => {
    const stocks = [await addStock(tenant, itemId, 10), await addStock(tenant, itemId, 10)];
    const statuses = await callAtOnce(
      { table: 'shipping_order_lines', id: order.lineIds[0] },
      ...stocks.map(({ id }) => () => pickFrom(id, 10)),
    );
    expect(statuses).toEqual([200, 422]);
    expect((await getQuantities(tenant)).sort()).toEqual([0, 10]);
    expect((await find('shipping_order_lines', order.lineIds[0])).picked_qty).toBe(10);
  });

  it.failing('[A-PIC-16] 形式の違う出荷指示のIDは、見つからないものとして扱う', async () => {
    muteErrorLog();
    const stock = await addStock(tenant, itemId, 10);
    expect((await pickFrom(stock.id, 1, { ...order, id: 'abc' })).status).toBe(404);
    expect((await getCandidates('abc')).status).toBe(404);
  });

  it('[A-PIC-17] 入力の形式に誤りがあれば拒否する', async () => {
    const stock = await addStock(tenant, itemId, 10);
    expect((await pickFrom(stock.id, 0)).status).toBe(400);
    expect((await pickFrom(stock.id, 1.5)).status).toBe(400);
    expect((await pickFrom('', 1)).status).toBe(400);
    expect(await getQuantities(tenant)).toEqual([10]);
  });
});
