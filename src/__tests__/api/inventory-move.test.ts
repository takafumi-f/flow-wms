import { POST as move } from '@/app/api/inventory/move/route';
import { POST as inspect } from '@/app/api/receiving/[id]/inspect/route';
import { loginAs } from './helpers/auth';
import {
  addItem, addLocation, addReceiving, addStock, createTenant, getHistory, getQuantities, getStock,
  type Tenant,
} from './helpers/data';
import { call, callAtOnce } from './helpers/request';

let tenant: Tenant;
let itemId: string;
let fromId: string;

beforeEach(async () => {
  tenant = await createTenant();
  itemId = (await addItem(tenant)).id;
  fromId = (await addLocation(tenant, 'A-01')).id;
  await addLocation(tenant, 'B-01');
  loginAs(tenant.operator);
});

const addSource = (quantity = 10, overrides = {}) => (
  addStock(tenant, itemId, quantity, { location_id: fromId, ...overrides })
);
const moveStock = (inventoryId: string, quantity: number, toLocationCode = 'B-01') => (
  call(move, { body: { inventoryId, quantity, toLocationCode } })
);

it('[A-MOV-01] 一部を移動し、履歴を2件残す', async () => {
  const source = await addSource();
  expect((await moveStock(source.id, 4)).status).toBe(200);
  expect(await getStock(tenant)).toEqual([
    expect.objectContaining({ location: 'A-01', quantity: 6 }),
    expect.objectContaining({ location: 'B-01', quantity: 4, itemId }),
  ]);
  expect(await getHistory(tenant)).toEqual([
    expect.objectContaining({ type: 'move', quantity: -4, location: 'A-01', userId: tenant.operator.id }),
    expect.objectContaining({ type: 'move', quantity: 4, location: 'B-01', userId: tenant.operator.id }),
  ]);
});

it('[A-MOV-02] 全数を移動したら、移動元の在庫を削除する', async () => {
  const source = await addSource();
  expect((await moveStock(source.id, 10)).status).toBe(200);
  expect(await getStock(tenant)).toEqual([
    expect.objectContaining({ location: 'B-01', quantity: 10 }),
  ]);
});

it('[A-MOV-03] ロット・シリアル番号・期限・入荷日を引き継ぐ', async () => {
  const source = await addSource(10, {
    lot_number: 'L1', serial_number: 'S1', expiry_date: '2027-01-31',
    received_at: '2026-01-10T01:02:03Z',
  });
  await moveStock(source.id, 4);
  const [, moved] = await getStock(tenant);
  expect(moved).toEqual({
    location: 'B-01', itemId, quantity: 4, lot: 'L1', serial: 'S1', expiry: '2027-01-31',
    receivedAt: new Date('2026-01-10T01:02:03Z'),
  });
});

it('[A-MOV-04] 移動先に同じ在庫があれば合算し、古い入荷日を残す', async () => {
  const same = { lot_number: 'L1', expiry_date: '2027-01-31' };
  const source = await addSource(10, { ...same, received_at: '2026-01-10T00:00:00Z' });
  await addStock(tenant, itemId, 5, {
    ...same, received_at: '2026-02-10T00:00:00Z',
    location_id: (await addLocation(tenant, 'C-01')).id,
  });
  await moveStock(source.id, 10, 'C-01');
  expect(await getStock(tenant)).toEqual([expect.objectContaining({
    location: 'C-01', quantity: 15, receivedAt: new Date('2026-01-10T00:00:00Z'),
  })]);
});

it('[A-MOV-05] 引当分は移動できない', async () => {
  const source = await addSource(10, { reserved_qty: 7 });
  expect((await moveStock(source.id, 4)).status).toBe(422);
  expect(await getQuantities(tenant)).toEqual([10]);
  expect((await moveStock(source.id, 3)).status).toBe(200);
});

it('[A-MOV-06] 同じ棚には移動できない', async () => {
  const source = await addSource();
  expect((await moveStock(source.id, 4, 'A-01')).status).toBe(400);
  expect(await getQuantities(tenant)).toEqual([10]);
  expect(await getHistory(tenant)).toEqual([]);
});

it('[A-MOV-07] 存在しない棚と無効な棚には移動できない', async () => {
  await addLocation(tenant, 'OFF-1', { is_active: false });
  const source = await addSource();
  for (const code of ['NONE', 'OFF-1']) {
    expect((await moveStock(source.id, 4, code)).status).toBe(422);
  }
  expect(await getQuantities(tenant)).toEqual([10]);
});

it('[A-MOV-08] 別の会社の在庫は移動できない', async () => {
  const other = await createTenant();
  const source = await addStock(other, (await addItem(other)).id, 10);
  expect((await moveStock(source.id, 4)).status).toBe(404);
  expect(await getQuantities(other)).toEqual([10]);
  expect(await getQuantities(tenant)).toEqual([]);
});

it('[A-MOV-09] 入力の形式に誤りがあれば拒否する', async () => {
  const source = await addSource();
  expect((await moveStock(source.id, 0)).status).toBe(400);
  expect((await moveStock(source.id, 1.5)).status).toBe(400);
  expect((await moveStock(source.id, 1, ' ')).status).toBe(400);
  expect(await getQuantities(tenant)).toEqual([10]);
});

it('[A-MOV-10] 同時に移動しても、在庫の合計は変わらない', async () => {
  await addLocation(tenant, 'C-01');
  const source = await addSource();
  const statuses = await callAtOnce(
    { table: 'inventory', id: source.id },
    () => moveStock(source.id, 7, 'B-01'),
    () => moveStock(source.id, 7, 'C-01'),
  );
  expect(statuses).toEqual([200, 422]);
  expect(await getQuantities(tenant)).toEqual([3, 7]);
});

it('[A-MOV-11] 移動で空になる棚へ同時に格納しても、在庫が失われない', async () => {
  const source = await addSource();
  const order = await addReceiving(tenant, [{ item_id: itemId, ordered_qty: 5 }]);
  const statuses = await callAtOnce(
    { table: 'inventory', id: source.id },
    () => moveStock(source.id, 10),
    () => call(inspect, {
      id: order.id, body: { lineId: order.lineIds[0], scannedQty: 5, locationCode: 'A-01' },
    }),
  );
  expect(statuses).toEqual([200, 200]);
  expect((await getStock(tenant)).map((s) => [s.location, s.quantity]))
    .toEqual([['A-01', 5], ['B-01', 10]]);
});

it('[A-MOV-12] 2つの棚の在庫を互いに移動して待ち合いになったら、片方だけを受け付ける', async () => {
  const source = await addSource();
  const opposite = await addStock(tenant, itemId, 20, {
    location_id: (await addLocation(tenant, 'C-01')).id,
  });
  const statuses = await callAtOnce(
    { table: 'inventory', id: source.id },
    () => moveStock(source.id, 1, 'C-01'),
    () => moveStock(opposite.id, 1, 'A-01'),
  );
  expect(statuses.sort()).toEqual([200, 409]);
  const quantities = await getQuantities(tenant);
  expect(quantities[0] + quantities[1]).toBe(30);
});
