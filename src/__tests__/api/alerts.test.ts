import { GET } from '@/app/api/alerts/route';
import type { AlertItem } from '@/lib/alerts';
import { loginAs } from './helpers/auth';
import { addItem, addLocation, addStock, createTenant, insert, type Tenant } from './helpers/data';
import { call, freezeTime } from './helpers/request';

let tenant: Tenant;
let itemId: string;

beforeEach(async () => {
  tenant = await createTenant();
  itemId = (await addItem(tenant, { code: 'ITM', name: '商品A' })).id;
  loginAs(tenant.manager);
});

const getAlerts = async (): Promise<AlertItem[]> => (await call(GET)).body;

// 棚卸の結果を作る。日数は実際の今日から数える（棚卸の対象期間は、DBの時計で判定しているため）
async function addStocktake(
  { daysAgo = 1, counted = 90, status = 'completed', code = 'ITM' }:
  { daysAgo?: number; counted?: number; status?: string; code?: string },
) {
  const item = code === 'ITM' ? { id: itemId } : await addItem(tenant, { code });
  const stocktake = await insert('stocktakes', {
    warehouse_id: tenant.warehouseId, name: '棚卸', status, target_date: '2026-06-24',
    completed_at: new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000),
  });
  await insert('stocktake_lines', {
    stocktake_id: stocktake.id, location_id: (await addLocation(tenant)).id,
    item_id: item.id, system_qty: 100, counted_qty: counted,
  });
}

// 1時間に count 件のピッキングをした記録を作る
async function addPicks(count: number, hour: string, type = 'ship') {
  const { id: locationId } = await addLocation(tenant);
  for (let i = 0; i < count; i++) {
    await insert('inventory_transactions', {
      warehouse_id: tenant.warehouseId, item_id: itemId, location_id: locationId,
      transaction_type: type, quantity: -1, user_id: tenant.operator.id,
      created_at: `${hour}:${String(i).padStart(2, '0')}:00+09:00`,
    });
  }
}

it('[A-ALT-01] 過去30日に確定した棚卸の差異を返す', async () => {
  await addStocktake({ daysAgo: 29, code: 'RECENT' });
  await addStocktake({ daysAgo: 31, code: 'OLD' });
  await addStocktake({ status: 'in_progress', code: 'OPEN' });
  await addStocktake({ counted: 96, code: 'SMALL' });
  expect(await getAlerts()).toEqual([{
    type: 'stock_discrepancy', severity: 'warning', target: 'RECENT',
    message: '在庫差異 10.0%（システム: 100, 実数: 90）',
  }]);
});

it('[A-ALT-02] 期限まで30日以内の在庫を、日本時間の日付で返す', async () => {
  freezeTime('2026-06-23T15:30:00Z'); // 6/24 0:30（日本時間）。UTCではまだ6/23
  await addStock(tenant, itemId, 1, { expiry_date: '2026-07-24' });
  await addStock(tenant, itemId, 1, { expiry_date: '2026-06-24' });
  await addStock(tenant, itemId, 1, { expiry_date: '2026-06-23', lot_number: 'L1' });
  await addStock(tenant, itemId, 1, { expiry_date: '2026-07-25' });
  await addStock(tenant, itemId, 0, { expiry_date: '2026-06-23' });
  expect((await getAlerts()).map((a) => [a.severity, a.target, a.message])).toEqual([
    ['critical', 'ITM', '商品A [L1]: 賞味期限 期限切れ'],
    ['warning', 'ITM', '商品A: 賞味期限 あと 0 日'],
    ['warning', 'ITM', '商品A: 賞味期限 あと 30 日'],
  ]);
});

it('[A-ALT-03] 作業効率の低下を、直近7日とその前の30日で比べる', async () => {
  freezeTime('2026-06-24T03:00:00Z');
  await addPicks(6, '2026-06-24T10'); // 直近7日は 6/18〜6/24
  await addPicks(6, '2026-06-18T00');
  await addPicks(12, '2026-06-17T23'); // その前の30日は 5/19〜6/17
  await addPicks(12, '2026-06-01T10');
  await addPicks(12, '2026-05-19T00');
  // 次の2つは対象外。含めると基準が下がる
  await addPicks(1, '2026-05-18T23');
  await addPicks(1, '2026-06-02T10', 'move');
  expect(await getAlerts()).toEqual([{
    type: 'low_efficiency', severity: 'critical', target: tenant.operator.name,
    message: '作業効率 50.0% 低下（現在: 6/h, 基準: 12/h）',
  }]);
});

it('[A-ALT-04] 作業効率は、マネージャー以上だけに返す', async () => {
  freezeTime('2026-06-24T03:00:00Z');
  await addPicks(10, '2026-06-24T10');
  await addPicks(30, '2026-06-01T10');
  const types = async () => (await getAlerts()).map((a) => a.type);
  loginAs(tenant.operator);
  expect(await types()).toEqual([]);
  loginAs(tenant.manager);
  expect(await types()).toEqual(['low_efficiency']);
});

it('[A-ALT-05] 重要度の高い順に並べる', async () => {
  await addStocktake({ counted: 90 });
  await addStocktake({ counted: 70 });
  await addStocktake({ counted: 50 });
  await addStock(tenant, itemId, 1, { expiry_date: '2026-06-30' });
  await addStock(tenant, itemId, 1, { expiry_date: '2026-06-01' });
  freezeTime('2026-06-24T03:00:00Z');
  const alerts = await getAlerts();
  expect(alerts.map((a) => a.severity))
    .toEqual(['critical', 'critical', 'critical', 'warning', 'warning']);
  expect(alerts[0].message).toContain('50.0%'); // 在庫差異は、差の大きい順
  expect(alerts[1].message).toContain('30.0%');
});

it('[A-ALT-06] 別の倉庫のアラートを含めない', async () => {
  const other = await createTenant();
  await addStock(other, (await addItem(other)).id, 1, { expiry_date: '2020-01-01' });
  expect(await getAlerts()).toEqual([]);
  loginAs(other.manager);
  expect(await getAlerts()).toHaveLength(1);
});
