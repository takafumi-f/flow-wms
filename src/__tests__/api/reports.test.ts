import { GET as daily } from '@/app/api/reports/daily/route';
import { GET as inventory } from '@/app/api/reports/inventory/route';
import { GET as operations } from '@/app/api/reports/operations/route';
import sql from '@/lib/db';
import { loginAs } from './helpers/auth';
import {
  addItem, addLocation, addPartner, addReceiving, addShipping, addStock, createTenant, insert, type Tenant,
} from './helpers/data';
import { call, callRaw, freezeTime } from './helpers/request';

const TODAY = '2026-06-24';

let tenant: Tenant;
let itemId: string;
let locationId: string;

beforeEach(async () => {
  tenant = await createTenant();
  itemId = (await addItem(tenant, { code: 'I-1', name: '商品1', unit_price: 100 })).id;
  locationId = (await addLocation(tenant)).id;
  loginAs(tenant.manager);
  freezeTime(`${TODAY}T03:00:00Z`);
});

const addHistory = (type: string, quantity: number, createdAt: string, overrides = {}) => (
  insert('inventory_transactions', {
    warehouse_id: tenant.warehouseId, item_id: itemId, location_id: locationId,
    transaction_type: type, quantity, created_at: createdAt, ...overrides,
  })
);

describe('入出荷日報', () => {
  it('[A-RPT-01] 日本時間のその日に、完了した入荷と確定した出荷だけを載せる', async () => {
    const receivingLine = { item_id: itemId, ordered_qty: 5, received_qty: 5 };
    const shippingLine = { item_id: itemId, ordered_qty: 3, picked_qty: 3 };
    const times = {
      '前日': '2026-06-22T23:59:59+09:00', '始まり': '2026-06-23T00:00:00+09:00',
      '終わり': '2026-06-23T23:59:59+09:00', '翌日': '2026-06-24T00:00:00+09:00',
    };
    for (const [name, at] of Object.entries(times)) {
      await addReceiving(tenant, [receivingLine], { status: 'completed', received_at: at, order_number: `R-${name}` });
      await addShipping(tenant, [shippingLine], { status: 'shipped', shipped_at: at, order_number: `S-${name}` });
    }
    await addReceiving(tenant, [receivingLine], { status: 'in_progress', received_at: times['始まり'] });
    await addShipping(tenant, [shippingLine], { status: 'packed', shipped_at: times['始まり'] });
    await addReceiving(await createTenant(), [receivingLine], { status: 'completed', received_at: times['始まり'] });

    const { body } = await call(daily, { query: { date: '2026-06-23' } });
    const numbers = (section: { orders: { orderNumber: string }[] }) => section.orders.map((o) => o.orderNumber);
    expect(numbers(body.receiving)).toEqual(['R-始まり', 'R-終わり']);
    expect(numbers(body.shipping)).toEqual(['S-始まり', 'S-終わり']);
  });

  it('[A-RPT-02] 実績の数を合計し、同じ商品は1品目と数える', async () => {
    const other = (await addItem(tenant)).id;
    const supplier = await addPartner(tenant, { name: '仕入先A' });
    const at = { status: 'completed', received_at: `${TODAY}T00:00:00Z` };
    await addReceiving(tenant, [
      { item_id: itemId, ordered_qty: 9, received_qty: 5 }, { item_id: itemId, ordered_qty: 9, received_qty: 2 },
    ], { ...at, order_number: 'R-1', supplier_id: supplier.id });
    await addReceiving(tenant, [
      { item_id: itemId, ordered_qty: 1, received_qty: 1 }, { item_id: other, ordered_qty: 1, received_qty: 1 },
    ], { ...at, order_number: 'R-2' });
    expect((await call(daily)).body).toEqual({
      date: TODAY,
      receiving: {
        itemCount: 2, quantity: 9,
        orders: [
          { orderNumber: 'R-1', partnerName: '仕入先A', itemCount: 1, quantity: 7 },
          { orderNumber: 'R-2', partnerName: null, itemCount: 2, quantity: 2 },
        ],
      },
      shipping: { itemCount: 0, quantity: 0, orders: [] },
    });
  });

  it('[A-RPT-03] 出荷先は届け先の名前、なければ顧客の名前にする', async () => {
    const customer = await addPartner(tenant, { name: '顧客A' });
    for (const [number, name] of [['S-1', '届け先B'], ['S-2', '']]) {
      await addShipping(tenant, [{ item_id: itemId, ordered_qty: 1, picked_qty: 1 }], {
        status: 'shipped', shipped_at: `${TODAY}T00:00:00Z`, order_number: number,
        customer_id: customer.id, ship_to_name: name,
      });
    }
    const { orders } = (await call(daily)).body.shipping;
    expect(orders.map((o: { partnerName: string }) => o.partnerName)).toEqual(['届け先B', '顧客A']);
  });
});

describe('在庫レポート', () => {
  it('[A-RPT-04] 今日は、今の在庫数・有効在庫・期限を商品ごとに載せる', async () => {
    await addStock(tenant, itemId, 10, { reserved_qty: 4, expiry_date: '2026-07-24' });
    await addStock(tenant, itemId, 5, { expiry_date: '2026-12-31' });
    await addStock(tenant, itemId, 0, { expiry_date: '2026-01-01' }); // 使い切った在庫の期限は見ない
    const { body } = await call(inventory);
    expect(body).toEqual({
      date: TODAY,
      summary: { itemCount: 1, quantity: 15, amount: 1500, lowStockItemCount: 0, expiringItemCount: 1 },
      items: [{
        code: 'I-1', name: '商品1', unit: '個', quantity: 15, availableQty: 11, unitPrice: 100, amount: 1500,
        warnings: ['期限30日以内'],
      }],
    });
  });

  it('[A-RPT-05] 過去の日付は、翌日以降の増減を差し引いた在庫数にする', async () => {
    await addStock(tenant, itemId, 12, { expiry_date: '2026-06-25' });
    await addHistory('receive', 20, '2026-06-22T23:59:59+09:00');
    await addHistory('ship', -5, '2026-06-23T00:00:00+09:00');
    await addHistory('adjust', -3, '2026-06-24T09:00:00+09:00');
    const quantityAt = async (date: string) => {
      const { items } = (await call(inventory, { query: { date } })).body;
      return items.map((i: { quantity: number }) => i.quantity);
    };
    expect(await quantityAt('2026-06-24')).toEqual([12]);
    expect(await quantityAt('2026-06-23')).toEqual([15]);
    expect(await quantityAt('2026-06-22')).toEqual([20]);
    expect(await quantityAt('2026-06-21')).toEqual([]);

    const { body } = await call(inventory, { query: { date: '2026-06-23' } });
    expect(body.summary.expiringItemCount).toBeNull();
    expect(body.items[0]).toMatchObject({ availableQty: null, warnings: [] });
  });

  it('[A-RPT-06] 在庫が0の商品は、発注点を設定した有効な商品だけを載せる', async () => {
    await addItem(tenant, { code: 'I-2', reorder_point: 5 });
    await addItem(tenant, { code: 'I-3', reorder_point: 5, is_active: false });
    await addItem(await createTenant(), { code: 'I-4', reorder_point: 5 });
    const { body } = await call(inventory);
    expect(body.items).toMatchObject([{ code: 'I-2', quantity: 0, amount: 0, warnings: ['発注点以下'] }]);
    expect(body.summary).toMatchObject({ itemCount: 0, lowStockItemCount: 1 });
  });

  it('[A-RPT-07] PDFは2,000件まで、CSVは全件を出力する', async () => {
    await sql`
      INSERT INTO items (tenant_id, code, name, reorder_point)
      SELECT ${tenant.id}, 'N-' || n, '商品', 1 FROM generate_series(1, 2001) n
    `;
    expect((await call(inventory, { query: { format: 'pdf' } })).status).toBe(422);
    const csv = await (await callRaw(inventory, { query: { format: 'csv' } })).text();
    expect(csv.trimEnd().split('\r\n')).toHaveLength(2002);
  });
});

describe('作業実績レポート', () => {
  const query = { dateFrom: '2026-06-22', dateTo: '2026-06-24' };

  it('[A-RPT-08] 作業者ごとに、件数・数量・1時間あたりの件数・作業日数を集計する', async () => {
    const by = { user_id: tenant.operator.id };
    await addHistory('receive', 10, '2026-06-22T09:00:00+09:00', by);
    await addHistory('ship', -3, '2026-06-23T09:10:00+09:00', by);
    await addHistory('ship', -2, '2026-06-23T09:50:00+09:00', by);
    await addHistory('ship', -1, '2026-06-23T11:00:00+09:00', by);
    await addHistory('ship', -1, '2026-06-24T00:00:00+09:00', { user_id: tenant.admin.id });
    await addHistory('move', 5, '2026-06-23T09:00:00+09:00', by); // 移動・棚卸・取り消しは数えない
    await addHistory('ship_cancel', 3, '2026-06-23T12:00:00+09:00', by);
    const { body } = await call(operations, { query });
    expect(body.workers).toHaveLength(2);
    expect(body.workers).toEqual(expect.arrayContaining([
      {
        name: tenant.operator.name, receivingCount: 1, receivingQty: 10, pickingCount: 3, pickingQty: 6,
        picksPerHour: 1.5, workingDays: 2,
      },
      expect.objectContaining({ name: tenant.admin.name, receivingCount: 0, pickingCount: 1, picksPerHour: 1 }),
    ]));

    const { body: one } = await call(operations, { query: { ...query, userId: tenant.admin.id } });
    expect(one.workers).toMatchObject([{ name: tenant.admin.name }]);
    expect(one.days.map((d: { pickingCount: number }) => d.pickingCount)).toEqual([0, 0, 1]);
  });

  it('[A-RPT-09] 日別の件数は日本時間で分け、作業のない日も載せる', async () => {
    await addHistory('receive', 1, '2026-06-21T23:59:59+09:00');
    await addHistory('receive', 1, '2026-06-22T00:00:00+09:00');
    await addHistory('ship', -1, '2026-06-24T23:59:59+09:00');
    const other = await createTenant();
    await addHistory('ship', -1, '2026-06-23T09:00:00+09:00', { warehouse_id: other.warehouseId });
    expect((await call(operations, { query })).body.days).toEqual([
      { date: '2026-06-22', receivingCount: 1, pickingCount: 0 },
      { date: '2026-06-23', receivingCount: 0, pickingCount: 0 },
      { date: '2026-06-24', receivingCount: 0, pickingCount: 1 },
    ]);
  });

  it('[A-RPT-10] 期間は最長92日で、省略すると直近30日間にする', async () => {
    const statusOf = async (dateFrom: string) => (
      (await call(operations, { query: { dateFrom, dateTo: TODAY } })).status
    );
    expect(await statusOf('2026-03-25')).toBe(200);
    expect(await statusOf('2026-03-24')).toBe(400);
    expect((await call(operations, { query: { dateFrom: '2026-06-24', dateTo: '2026-06-23' } })).status).toBe(400);
    const { body } = await call(operations);
    expect([body.dateFrom, body.dateTo, body.days.length]).toEqual(['2026-05-26', TODAY, 30]);
  });
});

it('[A-RPT-11] 誤った日付・未来の日付・対応していない形式は受け付けない', async () => {
  for (const handler of [daily, inventory]) {
    const queries: Record<string, string>[] = [
      { date: '2026-02-30' }, { date: '2026-06-25' }, { date: '' }, { format: 'xlsx' },
    ];
    for (const query of queries) {
      expect((await call(handler, { query })).status).toBe(400);
    }
  }
  const queries: Record<string, string>[] = [{ dateTo: '2026-06-25' }, { userId: 'abc' }, { format: 'pdf' }];
  for (const query of queries) {
    expect((await call(operations, { query })).status).toBe(400);
  }
});

it('[A-RPT-12] CSVとPDFは、レポート名と日付をファイル名にする', async () => {
  const cases = [
    [daily, 'csv', `入出荷日報_${TODAY}.csv`], [daily, 'pdf', `入出荷日報_${TODAY}.pdf`],
    [inventory, 'csv', `在庫レポート_${TODAY}.csv`], [inventory, 'pdf', `在庫レポート_${TODAY}.pdf`],
    [operations, 'csv', `作業実績_2026-05-26_${TODAY}.csv`],
  ] as const;
  for (const [handler, format, fileName] of cases) {
    const res = await callRaw(handler, { query: { format } });
    expect(res.headers.get('content-type')).toBe(format === 'pdf' ? 'application/pdf' : 'text/csv; charset=utf-8');
    expect(res.headers.get('content-disposition')).toContain(encodeURIComponent(fileName));
    const head = Buffer.from(await res.arrayBuffer()).subarray(0, 4).toString('latin1');
    expect(head).toMatch(format === 'pdf' ? /^%PDF/ : /^\xEF\xBB\xBF/);
  }
});
