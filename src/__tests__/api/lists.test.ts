import { listInventorySummary, listReceivingOrders, listShippingOrders } from '@/lib/lists';
import type { ShippingSort } from '@/lib/utils/list';
import {
  addItem, addLocation, addReceiving, addShipping, addStock, createTenant, type Tenant,
} from './helpers/data';

let tenant: Tenant;
let other: Tenant;
beforeEach(async () => {
  tenant = await createTenant();
  other = await createTenant();
});

const numbers = ({ rows }: { rows: { order_number?: string }[] }) => rows.map((r) => r.order_number);
const times = <T>(count: number, make: (i: number) => Promise<T>) => (
  Promise.all(Array.from({ length: count }, (_, i) => make(i)))
);

describe('出荷指示一覧', () => {
  const list = (sort: ShippingSort['sort'], order: ShippingSort['order'], page = 1) => (
    listShippingOrders(tenant.warehouseId, { sort, order }, page)
  );

  it('[A-LST-01] 優先度と出荷期日で並べ替え、期日のないものは末尾に置く', async () => {
    const add = (order_number: string, priority: number, required_date: string | null) => (
      addShipping(tenant, [], { order_number, priority, required_date })
    );
    await add('HIGH-LATE', 9, '2026-12-20');
    await add('HIGH-NONE', 9, null);
    await add('HIGH-SOON', 9, '2026-12-10');
    await add('LOW-FIRST', 1, '2026-12-01');
    await add('LOW-SAME', 1, '2026-12-20');
    await addShipping(other, []);

    expect(numbers(await list('priority', 'desc')))
      .toEqual(['HIGH-SOON', 'HIGH-LATE', 'HIGH-NONE', 'LOW-FIRST', 'LOW-SAME']);
    expect(numbers(await list('priority', 'asc')))
      .toEqual(['LOW-FIRST', 'LOW-SAME', 'HIGH-SOON', 'HIGH-LATE', 'HIGH-NONE']);
    expect(numbers(await list('requiredDate', 'asc')))
      .toEqual(['LOW-FIRST', 'HIGH-SOON', 'HIGH-LATE', 'LOW-SAME', 'HIGH-NONE']);
    expect(numbers(await list('requiredDate', 'desc')))
      .toEqual(['HIGH-LATE', 'LOW-SAME', 'HIGH-SOON', 'LOW-FIRST', 'HIGH-NONE']);
  });

  it('[A-LST-02] 並び順の値がすべて同じでも、50件ずつ抜けも重複もなく表示する', async () => {
    const created_at = '2026-12-01T00:00:00Z';
    await times(101, () => addShipping(tenant, [], { status: 'shipped', created_at }));
    const pages = await times(3, (i) => list('priority', 'desc', i + 1));
    expect(pages.map((p) => p.rows.length)).toEqual([50, 50, 1]);
    expect(pages[1]).toMatchObject({ total: 101, paging: { page: 2, lastPage: 3, first: 51, last: 100 } });
    expect(new Set(pages.flatMap(numbers)).size).toBe(101);
  });
});

it('[A-LST-03] 入荷予定一覧は、登録の新しい順に50件ずつ表示する', async () => {
  await times(51, (i) => addReceiving(tenant, [], {
    order_number: `R-${i}`, created_at: new Date(Date.UTC(2026, 11, 1, 0, i)),
  }));
  await addReceiving(other, []);

  const first = await listReceivingOrders(tenant.warehouseId, 1);
  expect(first).toMatchObject({ total: 51, paging: { lastPage: 2 } });
  expect(numbers(first)).toEqual(Array.from({ length: 50 }, (_, i) => `R-${50 - i}`));
  expect(numbers(await listReceivingOrders(tenant.warehouseId, 2))).toEqual(['R-0']);
});

it('[A-LST-04] 在庫照会は、商品ごとに合計し、商品コード順に100件ずつ表示する', async () => {
  const location = await addLocation(tenant);
  const items = await times(101, (i) => (
    addItem(tenant, { code: `C-${String(i).padStart(3, '0')}` })
  ));
  await times(101, (i) => addStock(tenant, items[i].id, 1, { location_id: location.id }));
  await addStock(tenant, items[100].id, 5, { reserved_qty: 2 });
  await addStock(other, (await addItem(other)).id, 1);

  const first = await listInventorySummary(tenant.warehouseId, 1);
  expect(first).toMatchObject({ total: 101, paging: { lastPage: 2 } });
  expect(first.rows.map((r) => r.item_code)).toEqual(items.slice(0, 100).map((i) => i.code));

  const { rows } = await listInventorySummary(tenant.warehouseId, 2);
  expect(rows).toHaveLength(1);
  expect(rows[0].item_code).toBe('C-100');
  expect([rows[0].total_qty, rows[0].reserved_qty, rows[0].available_qty, rows[0].location_count].map(Number))
    .toEqual([6, 2, 4, 2]);
});
