import { randomUUID } from 'node:crypto';
import sql from '@/lib/db';
import { POST as move } from '@/app/api/inventory/move/route';
import { GET as list, POST as create } from '@/app/api/shipping/route';
import { GET as detail, PUT as update } from '@/app/api/shipping/[id]/route';
import { POST as pick } from '@/app/api/shipping/[id]/picking/route';
import { POST as ship } from '@/app/api/shipping/[id]/ship/route';
import { getEditableShippingOrder } from '@/lib/orders';
import { getOrderUsage } from '@/lib/tenants';
import { loginAs } from './helpers/auth';
import {
  addItem, addLocation, addPartner, addShipping, addStock, addWarehouse, countOrders, createTenant, find,
  getHistory, getQuantities, getStock, type Tenant,
} from './helpers/data';
import { call, callAtOnce, freezeTime, muteErrorLog } from './helpers/request';

let tenant: Tenant;
let other: Tenant;
let itemId: string;

beforeEach(async () => {
  [tenant, other] = [await createTenant(), await createTenant()];
  itemId = (await addItem(tenant)).id;
  loginAs(tenant.operator);
});

const newOrder = (overrides = {}) => ({
  orderNumber: 'SHP-NEW', lines: [{ itemId, orderedQty: 10 }], ...overrides,
});
const orderNumbers = (body: { data: { order_number: string }[] }) => (
  body.data.map((o) => o.order_number)
);

const statusOf = async (id: string) => (await find('shipping_orders', id)).status;

describe('出荷指示の登録', () => {
  it('[A-SHP-01] 出荷指示と明細を登録する', async () => {
    const customer = await addPartner(tenant);
    const res = await call(create, {
      body: newOrder({
        customerId: customer.id, requiredDate: '2026-06-30', shippingCarrier: 'yamato',
        shipToName: '山田商店', shipToPostal: '1000001', shipToAddress: '東京都',
        shipToTel: '0300000000', note: '割れ物',
        lines: [{ itemId, orderedQty: 10 }, { itemId, orderedQty: 5 }],
      }),
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      status: 'pending', priority: 5, warehouse_id: tenant.warehouseId, order_number: 'SHP-NEW',
      customer_id: customer.id, shipping_carrier: 'yamato', ship_to_name: '山田商店',
      ship_to_postal: '1000001', ship_to_address: '東京都', ship_to_tel: '0300000000',
      note: '割れ物', created_by: tenant.operator.id,
    });

    const { body } = await call(detail, { id: res.body.id });
    expect(body.required_date).toMatch('2026-06-30');
    expect(body.lines.map((l: { ordered_qty: number }) => l.ordered_qty).sort()).toEqual([10, 5]);
    expect(body.lines[0]).toMatchObject({ item_id: itemId, picked_qty: 0, status: 'pending' });
  });

  it('[A-SHP-02] 入力に誤りがあれば登録しない', async () => {
    const invalid = [
      newOrder({ lines: [] }),
      newOrder({ lines: [{ itemId, orderedQty: 0 }] }),
      newOrder({ priority: 11 }),
      newOrder({ shippingCarrier: 'unknown' }),
    ];
    for (const body of invalid) expect((await call(create, { body })).status).toBe(400);
    expect(await countOrders('shipping_orders', tenant)).toBe(0);
  });

  it('[A-SHP-03] 同じ倉庫で伝票番号が重複したら登録しない', async () => {
    expect((await call(create, { body: newOrder() })).status).toBe(201);
    expect((await call(create, { body: newOrder() })).status).toBe(409);
    expect(await countOrders('shipping_orders', tenant)).toBe(1);
  });

  it('[A-SHP-04] 明細の1つでも登録に失敗したら、全体を取り消す', async () => {
    muteErrorLog();
    // 2件目は、DBに保存できる上限を超える数量
    const lines = [{ itemId, orderedQty: 1 }, { itemId, orderedQty: 2_147_483_648 }];
    const res = await call(create, { body: newOrder({ lines }) });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(await countOrders('shipping_orders', tenant)).toBe(0);
  });

  it('[A-SHP-12] 存在しない日付は受け付けない', async () => {
    const res = await call(create, { body: newOrder({ requiredDate: '2026-02-31' }) });
    expect(res.status).toBe(400);
    expect(await countOrders('shipping_orders', tenant)).toBe(0);
    for (const key of ['dateFrom', 'dateTo']) {
      expect((await call(list, { query: { [key]: '2026-02-31' } })).status).toBe(400);
    }
    expect((await call(create, { body: newOrder({ requiredDate: '2028-02-29' }) })).status).toBe(201);
  });

  it('[A-SHP-13] 別の会社の商品・取引先は登録できない', async () => {
    const foreignItem = { itemId: (await addItem(other)).id, orderedQty: 1 };
    const invalid = [
      newOrder({ lines: [foreignItem] }),
      newOrder({ lines: [{ itemId, orderedQty: 1 }, foreignItem] }),
      newOrder({ lines: [{ itemId: randomUUID(), orderedQty: 1 }] }),
      newOrder({ customerId: (await addPartner(other)).id }),
    ];
    for (const body of invalid) expect((await call(create, { body })).status).toBe(422);
    expect(await countOrders('shipping_orders', tenant)).toBe(0);
  });
});

describe('受注数の上限', () => {
  const useLimit = async (overrides: Record<string, unknown>) => {
    await sql`UPDATE tenants SET ${sql(overrides)} WHERE id = ${tenant.id}`;
  };
  const register = async (orderNumber: string) => (
    (await call(create, { body: newOrder({ orderNumber }) })).status
  );

  it('[A-SHP-24] 今月の受注数が契約の上限に達したら、登録できない', async () => {
    await useLimit({ max_orders_per_month: 3 });
    const { id: warehouse_id } = await addWarehouse(tenant.id);
    await addShipping(tenant, [], { status: 'cancelled' });
    await addShipping(tenant, [], { warehouse_id }); // 会社の全倉庫を合計する
    await addShipping(other, []);
    expect(await register('SHP-1')).toBe(201);
    expect(await register('SHP-2')).toBe(422);
    await useLimit({ plan: 'enterprise' });
    expect(await register('SHP-2')).toBe(201);
  });

  it('[A-SHP-25] 受注数は、日本時間の月の初めから数える', async () => {
    freezeTime('2026-06-24T03:00:00Z');
    await useLimit({ max_orders_per_month: 1 });
    const { id } = await addShipping(tenant, [], { created_at: '2026-05-31T23:59:59+09:00' });
    expect(await getOrderUsage(sql, tenant.id)).toEqual({ count: 0, limit: 1 });
    await sql`UPDATE shipping_orders SET created_at = '2026-06-01T00:00:00+09:00' WHERE id = ${id}`;
    expect(await getOrderUsage(sql, tenant.id)).toEqual({ count: 1, limit: 1 });
    expect(await register('SHP-1')).toBe(422);
    await useLimit({ plan: 'enterprise' });
    expect(await getOrderUsage(sql, tenant.id)).toBeNull();
  });

  it('[A-SHP-26] 同時に登録しても、契約の受注数を超えない', async () => {
    await useLimit({ max_orders_per_month: 1 });
    expect(await callAtOnce(
      { table: 'tenants', id: tenant.id },
      () => call(create, { body: newOrder({ orderNumber: 'SHP-1' }) }),
      () => call(create, { body: newOrder({ orderNumber: 'SHP-2' }) }),
    )).toEqual([201, 422]);
    expect(await countOrders('shipping_orders', tenant)).toBe(1);
  });
});

describe('出荷指示の一覧', () => {
  it('[A-SHP-05] 一覧は、担当倉庫の分だけを優先度の高い順、期日の近い順に返す', async () => {
    const customer = await addPartner(tenant, { name: '得意先A' });
    const add = (order_number: string, priority: number, required_date: string) => (
      addShipping(tenant, [], { order_number, priority, required_date, customer_id: customer.id })
    );
    await add('LOW', 1, '2026-06-01');
    await add('HIGH-LATE', 9, '2026-06-30');
    await add('HIGH-SOON', 9, '2026-06-10');
    await addShipping(other, []);

    const { status, body } = await call(list);
    expect(status).toBe(200);
    expect(orderNumbers(body)).toEqual(['HIGH-SOON', 'HIGH-LATE', 'LOW']);
    expect(body.data[0].customer_name).toBe('得意先A');
    expect(body.total).toBe(3);
  });

  it('[A-SHP-06] 一覧を、状態と出荷期日で絞り込む', async () => {
    await addShipping(tenant, [], { order_number: 'P-0630', required_date: '2026-06-30' });
    await addShipping(tenant, [], { order_number: 'P-0701', required_date: '2026-07-01' });
    await addShipping(tenant, [], {
      order_number: 'S-0702', required_date: '2026-07-02', status: 'shipped',
    });

    const search = async (query: Record<string, string>) => (
      orderNumbers((await call(list, { query })).body).sort()
    );
    expect(await search({ status: 'shipped' })).toEqual(['S-0702']);
    expect(await search({ dateFrom: '2026-07-01' })).toEqual(['P-0701', 'S-0702']);
    expect(await search({ dateTo: '2026-07-01' })).toEqual(['P-0630', 'P-0701']);
    expect(await search({ status: 'pending', dateFrom: '2026-07-01' })).toEqual(['P-0701']);
  });

  it('[A-SHP-15] 一覧の条件に誤りがあれば拒否する', async () => {
    const invalid: Record<string, string>[] = [{ status: 'unknown' }, { page: '0' }, { limit: '101' }];
    for (const query of invalid) expect((await call(list, { query })).status).toBe(400);
  });
});

describe('出荷指示の詳細と更新', () => {
  it('[A-SHP-07] 詳細は、明細を登録順に、商品名を含めて返す', async () => {
    const item = await addItem(tenant, { code: 'ITM-B', name: '商品B' });
    const { id } = await addShipping(tenant, [
      { item_id: item.id, ordered_qty: 5, created_at: '2026-06-02T00:00:00Z' },
      { item_id: itemId, ordered_qty: 10, created_at: '2026-06-01T00:00:00Z' },
    ]);
    const { status, body } = await call(detail, { id });
    expect(status).toBe(200);
    expect(body.lines).toHaveLength(2);
    expect(body.lines[1]).toMatchObject({ item_code: 'ITM-B', item_name: '商品B', ordered_qty: 5 });
  });

  it('[A-SHP-08] 別の会社の出荷指示は、見ることも変えることもできない', async () => {
    const { id } = await addShipping(other, []);
    expect((await call(detail, { id })).status).toBe(404);
    expect((await call(update, { id, body: { status: 'cancelled' } })).status).toBe(404);
    expect(await statusOf(id)).toBe('pending');
  });

  it('[A-SHP-09] 追跡番号の変更とキャンセルができる', async () => {
    const { id } = await addShipping(tenant, []);
    expect((await call(update, { id, body: { trackingNumber: 'T-1' } })).body)
      .toMatchObject({ tracking_number: 'T-1', status: 'pending' });
    const res = await call(update, { id, body: { status: 'cancelled' } });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ tracking_number: 'T-1', status: 'cancelled' });
  });

  it('[A-SHP-16] 更新する内容がなければ拒否する', async () => {
    const { id } = await addShipping(tenant, []);
    expect((await call(update, { id })).status).toBe(400);
  });

  it('[A-SHP-10] 更新のAPIでは、キャンセル以外の状態に変更できない', async () => {
    const { id } = await addShipping(tenant, [], { status: 'packed' });
    for (const status of ['pending', 'picking', 'packed', 'shipped']) {
      expect((await call(update, { id, body: { status } })).status).toBe(400);
    }
    expect(await statusOf(id)).toBe('packed');
  });

  it('[A-SHP-11] 出荷済み・キャンセル済みの出荷指示は、キャンセルできない', async () => {
    loginAs(tenant.manager);
    for (const status of ['shipped', 'cancelled']) {
      const { id } = await addShipping(tenant, [], { status });
      expect((await call(update, { id, body: { status: 'cancelled' } })).status).toBe(422);
      expect(await statusOf(id)).toBe(status);
      expect((await call(update, { id, body: { trackingNumber: 'T-2' } })).body)
        .toMatchObject({ status, tracking_number: 'T-2' });
    }
  });

  it('[A-SHP-14] 形式の違うIDは、見つからないものとして扱う', async () => {
    expect((await call(detail, { id: 'abc' })).status).toBe(404);
    expect((await call(update, { id: 'abc', body: { trackingNumber: 'x' } })).status).toBe(404);
  });
});

describe('ピッキング開始後のキャンセル', () => {
  const RECEIVED_AT = '2026-01-09T23:30:00.000Z';
  let id: string;
  let lineId: string;

  beforeEach(async () => {
    ({ id, lineIds: [lineId] } = await addShipping(tenant, [{ item_id: itemId, ordered_qty: 10 }]));
    loginAs(tenant.manager);
  });

  const cancel = () => call(update, { id, body: { status: 'cancelled' } });
  const pickFrom = (inventoryId: string, pickedQty: number) => (
    call(pick, { id, body: { lineId, pickedQty, inventoryId } })
  );
  const addAt = async (code: string, quantity: number, overrides = {}) => (
    addStock(tenant, itemId, quantity, {
      location_id: (await addLocation(tenant, code)).id, received_at: RECEIVED_AT, ...overrides,
    })
  );

  it('[A-SHP-18] ピッキング開始後のキャンセルは、マネージャー以上に限る', async () => {
    const stock = await addAt('A-01', 10);
    await pickFrom(stock.id, 4);
    loginAs(tenant.operator);
    expect((await cancel()).status).toBe(403);
    expect(await statusOf(id)).toBe('picking');
    expect(await getQuantities(tenant)).toEqual([6]);

    loginAs(tenant.manager);
    expect((await cancel()).body).toMatchObject({ id, status: 'cancelled' });
  });

  it('[A-SHP-19] 取り出した在庫を、ロット・期限・入荷日を変えずに元の棚へ戻す', async () => {
    const lotA = await addAt('A-01', 4, {
      lot_number: 'LOT-A', serial_number: 'S-1', expiry_date: '2099-12-31',
    });
    const plain = await addAt('B-01', 10, { received_at: '2026-02-01T00:00:00.000Z' });
    const before = await getStock(tenant);
    for (const [inventoryId, quantity] of [[lotA.id, 4], [plain.id, 2], [plain.id, 4]]) {
      expect((await pickFrom(inventoryId, quantity)).status).toBe(200);
    }
    expect(await statusOf(id)).toBe('packed');

    expect((await cancel()).status).toBe(200);
    expect(await getStock(tenant)).toEqual(before);
    expect((await getHistory(tenant)).filter((h) => h.type === 'ship_cancel')).toEqual([
      { type: 'ship_cancel', quantity: 4, location: 'A-01', lot: 'LOT-A', referenceId: id, userId: tenant.manager.id },
      { type: 'ship_cancel', quantity: 6, location: 'B-01', lot: null, referenceId: id, userId: tenant.manager.id },
    ]);
    expect(await find('shipping_order_lines', lineId))
      .toMatchObject({ picked_qty: 0, status: 'pending', location_id: null, lot_number: null });
  });

  it('[A-SHP-20] 取り出した後に在庫の行がなくなっていても、元の棚へ戻す', async () => {
    const stock = await addAt('A-01', 10, { lot_number: 'LOT-A', expiry_date: '2099-12-31' });
    await pickFrom(stock.id, 4);
    await addLocation(tenant, 'B-01');
    const moved = await call(move, {
      body: { inventoryId: stock.id, toLocationCode: 'B-01', quantity: 6 },
    });
    expect(moved.status).toBe(200);
    expect(await find('inventory', stock.id)).toBeUndefined();

    expect((await cancel()).status).toBe(200);
    const same = { itemId, lot: 'LOT-A', serial: null, expiry: '2099-12-31', receivedAt: new Date(RECEIVED_AT) };
    expect(await getStock(tenant)).toEqual([
      { ...same, location: 'A-01', quantity: 4 }, { ...same, location: 'B-01', quantity: 6 },
    ]);
  });

  it('[A-SHP-21] 戻す先の棚が1つでも無効なら、全体を取り消す', async () => {
    const [a, b] = [await addAt('A-01', 5), await addAt('B-01', 5)];
    await pickFrom(a.id, 5);
    await pickFrom(b.id, 5);
    await sql`UPDATE locations SET is_active = false WHERE id = ${b.location_id}`;
    expect((await cancel()).status).toBe(422);
    expect(await statusOf(id)).toBe('packed');
    expect(await getQuantities(tenant)).toEqual([0, 0]);
    expect((await find('shipping_order_lines', lineId)).picked_qty).toBe(10);
  });

  it('[A-SHP-22] 取り出した在庫の記録がなければ、キャンセルできない', async () => {
    const stock = await addAt('A-01', 10);
    await pickFrom(stock.id, 4);
    // 入荷日を記録していなかった頃の履歴
    await sql`UPDATE inventory_transactions SET stock_received_at = NULL WHERE reference_id = ${id}`;
    expect((await cancel()).status).toBe(422);
    // 履歴がない
    await sql`DELETE FROM inventory_transactions WHERE reference_id = ${id}`;
    expect((await cancel()).status).toBe(422);
    expect(await statusOf(id)).toBe('picking');
    expect(await getQuantities(tenant)).toEqual([6]);
  });

  it('[A-SHP-17] 出荷確定と同時に行ったキャンセルは受け付けない', async () => {
    const stock = await addAt('A-01', 10);
    await pickFrom(stock.id, 10);
    const statuses = await callAtOnce(
      { table: 'shipping_orders', id },
      () => call(ship, { id, body: { lines: [{ lineId, inspectedQty: 10 }] } }),
      cancel,
    );
    expect(statuses).toEqual([200, 422]);
    expect(await statusOf(id)).toBe('shipped');
    expect(await getQuantities(tenant)).toEqual([0]);
  });

  it('[A-SHP-23] ピッキングと同時にキャンセルしても、在庫の合計は変わらない', async () => {
    const stock = await addAt('A-01', 10);
    await pickFrom(stock.id, 3);
    // キャンセルが先なら、ピッキングを受け付けない
    expect(await callAtOnce({ table: 'shipping_orders', id }, cancel, () => pickFrom(stock.id, 4)))
      .toEqual([200, 409]);
    expect(await getQuantities(tenant)).toEqual([10]);

    // ピッキングが先なら、取り出した分も戻す
    ({ id, lineIds: [lineId] } = await addShipping(tenant, [{ item_id: itemId, ordered_qty: 10 }]));
    expect(await callAtOnce({ table: 'shipping_orders', id }, () => pickFrom(stock.id, 4), cancel))
      .toEqual([200, 200]);
    expect(await getQuantities(tenant)).toEqual([10]);
    expect(await statusOf(id)).toBe('cancelled');
  });
});

describe('出荷指示の修正', () => {
  // 明細を、画面に表示する順に返す
  const linesOf = async (id: string) => [...await sql`
    SELECT item_id AS "itemId", ordered_qty AS qty, picked_qty AS picked, status
    FROM shipping_order_lines WHERE shipping_order_id = ${id} ORDER BY created_at
  `];
  const dateOf = async (id: string) => (
    await sql`SELECT to_char(required_date, 'YYYY-MM-DD') AS day FROM shipping_orders WHERE id = ${id}`
  )[0].day;
  const SHIP_TO = {
    ship_to_name: '山田商店', ship_to_postal: '1000001', ship_to_address: '東京都',
    ship_to_tel: '0300000000',
  };

  it('[A-SHP-27] ピッキングを始める前なら、内容と明細を修正できる', async () => {
    const [before, after] = [await addPartner(tenant), await addPartner(tenant)];
    const added = await addItem(tenant);
    const { id } = await addShipping(tenant, [
      { item_id: itemId, ordered_qty: 10 }, { item_id: itemId, ordered_qty: 5 },
    ], { customer_id: before.id, required_date: '2026-06-30' });
    const untouched = await addShipping(tenant, [{ item_id: itemId, ordered_qty: 7 }]);
    await sql`UPDATE tenants SET max_orders_per_month = 1 WHERE id = ${tenant.id}`;

    const res = await call(update, {
      id,
      body: {
        orderNumber: 'SHP-FIXED', customerId: after.id, pickingMethod: 'zone', priority: 9,
        requiredDate: '2026-07-01', shippingCarrier: 'sagawa', note: '割れ物',
        shipToName: '山田商店', shipToPostal: '1000001', shipToAddress: '東京都', shipToTel: '0300000000',
        lines: [{ itemId, orderedQty: 12 }, { itemId: added.id, orderedQty: 3 }],
      },
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id, order_number: 'SHP-FIXED', customer_id: after.id, picking_method: 'zone', priority: 9,
      shipping_carrier: 'sagawa', note: '割れ物', status: 'pending', ...SHIP_TO,
    });
    expect(await dateOf(id)).toBe('2026-07-01');
    expect(await linesOf(id)).toEqual([
      { itemId, qty: 12, picked: 0, status: 'pending' },
      { itemId: added.id, qty: 3, picked: 0, status: 'pending' },
    ]);
    expect(await linesOf(untouched.id)).toHaveLength(1);
  });

  it('[A-SHP-28] 修正で省略した項目は残し、空を指定した項目は消す', async () => {
    const customer = await addPartner(tenant);
    const values = {
      customer_id: customer.id, picking_method: 'wave', priority: 8, shipping_carrier: 'yamato',
      note: '割れ物', ...SHIP_TO,
    };
    const { id } = await addShipping(tenant, [], { ...values, required_date: '2026-06-30' });
    expect((await call(update, { id, body: newOrder() })).status).toBe(200);
    expect(await find('shipping_orders', id)).toMatchObject(values);
    expect(await dateOf(id)).toBe('2026-06-30');

    const body = newOrder({
      customerId: null, requiredDate: null, shippingCarrier: null, note: null,
      shipToName: null, shipToPostal: null, shipToAddress: null, shipToTel: null,
    });
    expect((await call(update, { id, body })).status).toBe(200);
    expect(await find('shipping_orders', id)).toMatchObject({
      customer_id: null, required_date: null, shipping_carrier: null, note: null,
      ship_to_name: null, ship_to_postal: null, ship_to_address: null, ship_to_tel: null,
      picking_method: 'wave', priority: 8,
    });
  });

  it('[A-SHP-29] ピッキングを始めた後と、出荷済み・キャンセル済みの出荷指示は、内容を修正できない', async () => {
    loginAs(tenant.admin);
    for (const status of ['picking', 'packed', 'shipped', 'cancelled']) {
      const { id } = await addShipping(tenant, [
        { item_id: itemId, ordered_qty: 5, picked_qty: 1 },
      ], { status, order_number: status });
      expect((await call(update, { id, body: newOrder() })).status).toBe(422);
      expect(await find('shipping_orders', id)).toMatchObject({ status, order_number: status });
      expect(await linesOf(id)).toMatchObject([{ qty: 5, picked: 1 }]);
    }
  });

  it('[A-SHP-30] 修正の内容に誤りがあれば、元の内容のまま残す', async () => {
    muteErrorLog();
    await addShipping(tenant, [], { order_number: 'SHP-USED' });
    const { id } = await addShipping(tenant, [{ item_id: itemId, ordered_qty: 5 }], {
      order_number: 'SHP-OLD',
    });
    const cases: [number, unknown][] = [
      [400, newOrder({ lines: [] })],
      [400, { orderNumber: 'SHP-NEW' }],
      [400, { lines: [{ itemId, orderedQty: 1 }] }],
      [400, newOrder({ priority: 11 })],
      [400, newOrder({ status: 'cancelled' })],
      [400, newOrder({ trackingNumber: 'T-1' })],
      [409, newOrder({ orderNumber: 'SHP-USED' })],
      [422, newOrder({ lines: [{ itemId: (await addItem(other)).id, orderedQty: 1 }] })],
      [422, newOrder({ customerId: (await addPartner(other)).id })],
      // 2件目は、DBに保存できる上限を超える数量
      [500, newOrder({ lines: [{ itemId, orderedQty: 1 }, { itemId, orderedQty: 2_147_483_648 }] })],
    ];
    for (const [status, body] of cases) {
      expect([(await call(update, { id, body })).status, body]).toEqual([status, body]);
    }
    expect(await find('shipping_orders', id))
      .toMatchObject({ order_number: 'SHP-OLD', status: 'pending', tracking_number: null });
    expect(await linesOf(id)).toMatchObject([{ qty: 5 }]);
  });

  it('[A-SHP-31] ピッキングと同時に修正しても、先に処理した方だけを受け付ける', async () => {
    const stock = await addStock(tenant, itemId, 10);
    const race = async (orderNumber: string, isPickFirst: boolean) => {
      const { id, lineIds: [lineId] } = await addShipping(tenant, [{ item_id: itemId, ordered_qty: 10 }]);
      const operations = [
        () => call(pick, { id, body: { lineId, pickedQty: 4, inventoryId: stock.id } }),
        () => call(update, {
          id, body: newOrder({ orderNumber, lines: [{ itemId, orderedQty: 3 }] }),
        }),
      ];
      if (!isPickFirst) operations.reverse();
      const statuses = await callAtOnce({ table: 'shipping_orders', id }, ...operations);
      const [{ qty, picked }] = await linesOf(id);
      return [statuses, qty, picked, await getQuantities(tenant)];
    };
    expect(await race('SHP-1', false)).toEqual([[200, 404], 3, 0, [10]]);
    expect(await race('SHP-2', true)).toEqual([[200, 422], 10, 4, [6]]);
  });

  it('[A-SHP-32] 修正画面に、登録済みの内容をすべて表示する', async () => {
    const partner = {
      code: 'CUS-1', name: '得意先A', postal_code: '530-0001', address: '大阪府', tel: '06-0000-0000',
    };
    const customer = await addPartner(tenant, partner);
    const inactive = await addItem(tenant, { code: 'OLD', name: '販売終了', is_active: false });
    const item = await find('items', itemId);
    const content = {
      orderNumber: 'SHP-NEW', pickingMethod: 'zone', priority: 8, requiredDate: '2026-06-30',
      shippingCarrier: 'yamato', shipToName: '山田商店', shipToPostal: '100-0001',
      shipToAddress: '東京都', shipToTel: '03-0000-0000', note: '割れ物',
    };
    const { body: { id } } = await call(create, {
      body: {
        ...content, customerId: customer.id,
        lines: [{ itemId: inactive.id, orderedQty: 5 }, { itemId, orderedQty: 3 }],
      },
    });
    expect(await getEditableShippingOrder(id, tenant.warehouseId)).toEqual({
      ...content, id, status: 'pending',
      customer: { id: customer.id, ...partner },
      lines: [
        { item: { id: inactive.id, code: 'OLD', name: '販売終了' }, orderedQty: 5 },
        { item: { id: itemId, code: item.code, name: item.name }, orderedQty: 3 },
      ],
    });
    expect(await getEditableShippingOrder(id, other.warehouseId)).toBeNull();
    expect(await getEditableShippingOrder('abc', tenant.warehouseId)).toBeNull();
  });
});
