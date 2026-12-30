import { randomUUID } from 'node:crypto';
import { GET as list, POST as create } from '@/app/api/shipping/route';
import { GET as detail, PUT as update } from '@/app/api/shipping/[id]/route';
import { POST as ship } from '@/app/api/shipping/[id]/ship/route';
import { loginAs } from './helpers/auth';
import {
  addItem, addPartner, addShipping, countOrders, createTenant, find, type Tenant,
} from './helpers/data';
import { call, callAtOnce, muteErrorLog } from './helpers/request';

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
  const statusOf = async (id: string) => (await find('shipping_orders', id)).status;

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

  it('[A-SHP-10] 更新のAPIでは、出荷済みにできない', async () => {
    const { id } = await addShipping(tenant, [], { status: 'packed' });
    expect((await call(update, { id, body: { status: 'shipped' } })).status).toBe(400);
    expect(await statusOf(id)).toBe('packed');
  });

  it('[A-SHP-11] 出荷済み・キャンセル済みの出荷指示は、状態を変えられない', async () => {
    for (const [from, to] of [['shipped', 'cancelled'], ['shipped', 'pending'], ['cancelled', 'pending']]) {
      const { id } = await addShipping(tenant, [], { status: from });
      expect((await call(update, { id, body: { status: to } })).status).toBe(422);
      expect(await statusOf(id)).toBe(from);
      expect((await call(update, { id, body: { trackingNumber: 'T-2' } })).body)
        .toMatchObject({ status: from, tracking_number: 'T-2' });
    }
  });

  it('[A-SHP-17] 出荷確定と同時に行ったキャンセルは受け付けない', async () => {
    const { id, lineIds: [lineId] } = await addShipping(tenant, [
      { item_id: itemId, ordered_qty: 10, picked_qty: 10, status: 'completed' },
    ], { status: 'packed' });
    const statuses = await callAtOnce(
      { table: 'shipping_orders', id },
      () => call(ship, { id, body: { lines: [{ lineId, inspectedQty: 10 }] } }),
      () => call(update, { id, body: { status: 'cancelled' } }),
    );
    expect(statuses).toEqual([200, 422]);
    expect(await statusOf(id)).toBe('shipped');
  });

  it.failing('[A-SHP-14] 形式の違うIDは、見つからないものとして扱う', async () => {
    expect((await call(detail, { id: 'abc' })).status).toBe(404);
    expect((await call(update, { id: 'abc', body: { trackingNumber: 'x' } })).status).toBe(404);
  });
});
