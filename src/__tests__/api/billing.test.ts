import { GET } from '@/app/api/billing/route';
import { loginAs } from './helpers/auth';
import {
  addItem, addLocation, addReceiving, addShipping, addStock, createTenant, insert, type Tenant,
} from './helpers/data';
import { call, callRaw, freezeTime } from './helpers/request';

const MAY = { year: '2026', month: '5' };

let tenant: Tenant;
let itemId: string;

beforeEach(async () => {
  tenant = await createTenant();
  itemId = (await addItem(tenant)).id;
  loginAs(tenant.manager);
  freezeTime('2026-06-24T03:00:00Z');
});

const getBilling = async (query: Record<string, string> = {}) => (await call(GET, { query })).body;
const addHistory = (locationId: string, quantity: number, createdAt: string) => (
  insert('inventory_transactions', {
    warehouse_id: tenant.warehouseId, item_id: itemId, location_id: locationId,
    transaction_type: quantity > 0 ? 'receive' : 'ship', quantity, created_at: createdAt,
  })
);

it('[A-BIL-01] 保管料を、在庫のある棚の延べ日数で数える', async () => {
  const { id } = await addLocation(tenant);
  await addStock(tenant, itemId, 0, { location_id: id });
  await addHistory(id, 10, '2026-05-10T08:00:00+09:00'); // UTCではまだ5/9
  await addHistory(id, -10, '2026-05-20T15:00:00+09:00');
  expect(await getBilling(MAY)).toMatchObject({
    year: 2026, month: 5, isPartial: false, storageLocationDays: 10, storageFee: 100, total: 100,
  });
});

it('[A-BIL-02] 月の区切りを、日本時間で判定する', async () => {
  const line = { item_id: itemId, ordered_qty: 1 };
  for (const at of ['2026-04-30T23:59:59+09:00', '2026-05-01T00:00:00+09:00']) {
    await addReceiving(tenant, [line], { status: 'completed', received_at: at });
    await addShipping(tenant, [line], { status: 'shipped', shipped_at: at });
  }
  for (const month of ['4', '5']) {
    expect(await getBilling({ ...MAY, month })).toMatchObject({ inboundLines: 1, outboundLines: 1 });
  }
});

it('[A-BIL-03] 入荷完了・出荷確定した明細だけを数える', async () => {
  const line = { item_id: itemId, ordered_qty: 1 };
  const at = '2026-05-10T09:00:00+09:00';
  await addReceiving(tenant, [line, line], { status: 'completed', received_at: at });
  await addReceiving(tenant, [line], { status: 'in_progress', received_at: at });
  await addShipping(tenant, [line, line], { status: 'shipped', shipped_at: at });
  await addShipping(tenant, [line], { status: 'packed', shipped_at: at });
  expect(await getBilling(MAY)).toMatchObject({
    inboundLines: 2, inboundFee: 100, outboundLines: 2, outboundFee: 160, total: 260,
  });
});

it('[A-BIL-04] 当月は、本日までを集計中として返す', async () => {
  const { id } = await addLocation(tenant);
  await addStock(tenant, itemId, 5, { location_id: id });
  await addHistory(id, 5, '2026-06-22T09:00:00+09:00');
  expect(await getBilling()).toMatchObject({
    year: 2026, month: 6, isPartial: true, storageLocationDays: 3,
  });
});

it('[A-BIL-05] CSVで出力する', async () => {
  await addReceiving(tenant, [{ item_id: itemId, ordered_qty: 1 }], {
    status: 'completed', received_at: '2026-05-10T09:00:00+09:00',
  });
  const res = await callRaw(GET, { query: { ...MAY, format: 'csv' } });
  expect(res.status).toBe(200);
  expect(res.headers.get('Content-Type')).toMatch('text/csv');
  expect(res.headers.get('Content-Disposition')).toBe("attachment; filename*=UTF-8''billing-2026-05.csv");
  // text() はBOMを取り除くため、バイト列で確認する
  const csv = Buffer.from(await res.arrayBuffer()).toString('utf8');
  expect(csv.startsWith('\uFEFF項目,')).toBe(true);
  expect(csv).toContain('入庫料,1,明細,50,50\r\n');
  expect(csv).toContain('合計（税抜）,,,,50\r\n');
});

it('[A-BIL-06] 未来の月と不正な年月を拒否する', async () => {
  const invalid: Record<string, string>[] = [
    { year: '2026', month: '7' }, { year: '2026', month: '13' }, { year: 'abc', month: '5' },
  ];
  for (const query of invalid) expect((await call(GET, { query })).status).toBe(400);
});

it('[A-BIL-07] 別の倉庫の実績を含めない', async () => {
  const other = await createTenant();
  const line = { item_id: itemId, ordered_qty: 1 };
  const at = '2026-05-10T09:00:00+09:00';
  await addStock(other, itemId, 10);
  await addReceiving(other, [line], { status: 'completed', received_at: at });
  await addShipping(other, [line], { status: 'shipped', shipped_at: at });
  expect(await getBilling(MAY)).toMatchObject({
    storageLocationDays: 0, inboundLines: 0, outboundLines: 0, total: 0,
  });
});
