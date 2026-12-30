import { GET } from '@/app/api/kpi/route';
import { loginAs } from './helpers/auth';
import {
  addItem, addReceiving, addShipping, addStock, addWarehouse, createTenant, type Tenant,
} from './helpers/data';
import { call, freezeTime } from './helpers/request';

let tenant: Tenant;

beforeEach(async () => {
  tenant = await createTenant();
  loginAs(tenant.viewer);
  freezeTime('2026-06-24T00:30:00Z'); // 6/24 9:30（日本時間）
});

const getKpi = async () => (await call(GET)).body;

it('[A-KPI-01] 今日の入荷・出荷を、日本時間の日付で数える', async () => {
  freezeTime('2026-06-23T23:30:00Z'); // 6/24 8:30（日本時間）。UTCではまだ6/23
  for (const at of ['2026-06-23T23:59:59+09:00', '2026-06-24T00:00:00+09:00', '2026-06-24T08:00:00+09:00']) {
    await addReceiving(tenant, [], { status: 'completed', received_at: at });
    await addShipping(tenant, [], { status: 'shipped', shipped_at: at });
  }
  // 日時が入っていても、完了・出荷済みでなければ数えない
  await addReceiving(tenant, [], { status: 'cancelled', received_at: '2026-06-24T08:00:00+09:00' });
  await addShipping(tenant, [], { status: 'cancelled', shipped_at: '2026-06-24T08:00:00+09:00' });
  const kpi = await getKpi();
  expect(kpi).toMatchObject({ todayReceiving: 2, todayShipping: 2 });
  expect(kpi.shippingLast7Days[6]).toEqual({ date: '2026-06-24', count: 2 });
});

it('[A-KPI-02] 入荷処理中と出荷待ちの件数を数える', async () => {
  for (const status of ['pending', 'in_progress', 'completed', 'cancelled']) {
    await addReceiving(tenant, [], { status });
  }
  for (const status of ['pending', 'picking', 'packed', 'shipped', 'cancelled']) {
    await addShipping(tenant, [], { status });
  }
  expect(await getKpi()).toMatchObject({ pendingReceiving: 2, pendingShipping: 3 });
});

it('[A-KPI-03] 発注点以下の商品を数え、不足の大きい順に返す', async () => {
  const same = await addItem(tenant, { reorder_point: 10 });
  await addStock(tenant, same.id, 6, { reserved_qty: 1 });
  await addStock(tenant, same.id, 4);
  await addStock(tenant, (await addItem(tenant, { reorder_point: 9 })).id, 10);
  await addStock(tenant, (await addItem(tenant)).id, 0);
  const shorter = await addItem(tenant, { reorder_point: 100 });
  await addStock(tenant, shorter.id, 20);

  const kpi = await getKpi();
  expect(kpi).toMatchObject({ lowStockItems: 2, totalSkus: 4 });
  expect(kpi.lowStockAlerts).toEqual([
    expect.objectContaining({ item_code: shorter.code, totalQty: 20 }),
    expect.objectContaining({ item_code: same.code, totalQty: 10, availableQty: 9 }),
  ]);
});

it('[A-KPI-04] 直近7日間の出荷件数を、日ごとに返す', async () => {
  for (const date of ['2026-06-24', '2026-06-24', '2026-06-18', '2026-06-17']) {
    await addShipping(tenant, [], { status: 'shipped', shipped_at: `${date}T00:00:00+09:00` });
  }
  expect((await getKpi()).shippingLast7Days).toEqual([
    { date: '2026-06-18', count: 1 },
    { date: '2026-06-19', count: 0 },
    { date: '2026-06-20', count: 0 },
    { date: '2026-06-21', count: 0 },
    { date: '2026-06-22', count: 0 },
    { date: '2026-06-23', count: 0 },
    { date: '2026-06-24', count: 2 },
  ]);
});

it('[A-KPI-05] 最近の出荷指示を、新しい順に5件返す', async () => {
  for (const day of [3, 1, 6, 2, 5, 4]) {
    await addShipping(tenant, [], { order_number: `D${day}`, created_at: `2026-06-0${day}T00:00:00Z` });
  }
  const { recentShippingOrders } = await getKpi();
  expect(recentShippingOrders.map((o: { order_number: string }) => o.order_number))
    .toEqual(['D6', 'D5', 'D4', 'D3', 'D2']);
});

it('[A-KPI-06] 別の倉庫の件数を含めない', async () => {
  const other = await createTenant();
  const today = '2026-06-24T00:00:00+09:00';
  await addReceiving(other, [], { status: 'completed', received_at: today });
  await addReceiving(other, []);
  await addShipping(other, [], { status: 'shipped', shipped_at: today });
  await addShipping(other, []);
  await addStock(other, (await addItem(other, { reorder_point: 10 })).id, 1);
  const secondWarehouse = { ...tenant, warehouseId: (await addWarehouse(tenant.id)).id };
  await addStock(secondWarehouse, (await addItem(tenant, { reorder_point: 10 })).id, 1);

  const kpi = await getKpi();
  expect(kpi).toMatchObject({
    todayReceiving: 0, todayShipping: 0, pendingReceiving: 0, pendingShipping: 0,
    lowStockItems: 0, totalSkus: 0, recentShippingOrders: [], lowStockAlerts: [],
  });
  expect(kpi.shippingLast7Days.every((d: { count: number }) => d.count === 0)).toBe(true);
});
