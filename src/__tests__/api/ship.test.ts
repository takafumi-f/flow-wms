import { POST as pick } from '@/app/api/shipping/[id]/picking/route';
import { POST as ship } from '@/app/api/shipping/[id]/ship/route';
import { loginAs } from './helpers/auth';
import {
  addItem, addShipping, addStock, createTenant, find, getHistory, getQuantities, type Tenant,
} from './helpers/data';
import { call, callAtOnce } from './helpers/request';

let tenant: Tenant;
let itemId: string;

beforeEach(async () => {
  tenant = await createTenant();
  itemId = (await addItem(tenant)).id;
  loginAs(tenant.operator);
});

// 明細2件（10個と5個）のピッキングが完了した出荷指示
const addPacked = (overrides = {}, owner = tenant) => addShipping(owner, [
  { item_id: itemId, ordered_qty: 10, picked_qty: 10, status: 'completed' },
  { item_id: itemId, ordered_qty: 5, picked_qty: 5, status: 'completed' },
], { status: 'packed', ...overrides });

const confirm = (order: { id: string; lineIds: string[] }, quantities = [10, 5], overrides = {}) => (
  call(ship, {
    id: order.id,
    body: {
      lines: quantities.map((inspectedQty, i) => ({ lineId: order.lineIds[i], inspectedQty })),
      ...overrides,
    },
  })
);
const statusOf = async (id: string) => (await find('shipping_orders', id)).status;

it('[A-SIP-01] 出荷済みにし、出荷日時・配送業者・追跡番号を記録する', async () => {
  const order = await addPacked();
  const res = await confirm(order, [10, 5], { shippingCarrier: 'sagawa', trackingNumber: 'T-1' });
  expect(res.status).toBe(200);
  const saved = await find('shipping_orders', order.id);
  expect(saved).toMatchObject({
    status: 'shipped', shipping_carrier: 'sagawa', tracking_number: 'T-1',
  });
  expect(saved.shipped_at).toBeInstanceOf(Date);
});

it('[A-SIP-02] 出荷確定では在庫を減らさない', async () => {
  const stock = await addStock(tenant, itemId, 30);
  const order = await addShipping(tenant, [{ item_id: itemId, ordered_qty: 10 }]);
  const picked = await call(pick, {
    id: order.id, body: { lineId: order.lineIds[0], pickedQty: 10, inventoryId: stock.id },
  });
  expect(picked.status).toBe(200);
  expect((await confirm(order, [10])).status).toBe(200);
  expect(await getQuantities(tenant)).toEqual([20]);
  expect(await getHistory(tenant)).toHaveLength(1);
});

it('[A-SIP-03] ピッキングが完了していなければ確定できない', async () => {
  const short = await addShipping(tenant, [
    { item_id: itemId, ordered_qty: 10, picked_qty: 10 },
    { item_id: itemId, ordered_qty: 5, picked_qty: 4 },
  ], { status: 'packed' });
  const picking = await addPacked({ status: 'picking' });
  expect((await confirm(short)).status).toBe(422);
  expect((await confirm(picking)).status).toBe(422);
  expect(await statusOf(short.id)).toBe('packed');
  expect(await statusOf(picking.id)).toBe('picking');
});

it('[A-SIP-04] 検品数が一致しなければ確定できない', async () => {
  const order = await addPacked();
  for (const quantities of [[10, 4], [10, 6], [10]]) {
    expect((await confirm(order, quantities)).status).toBe(422);
  }
  expect(await statusOf(order.id)).toBe('packed');
});

it('[A-SIP-05] 出荷済み・キャンセル済みは確定できない', async () => {
  for (const status of ['shipped', 'cancelled']) {
    const order = await addPacked({ status });
    expect((await confirm(order)).status).toBe(409);
    expect(await statusOf(order.id)).toBe(status);
  }
});

it('[A-SIP-06] 同時に確定しても、成功するのは1回だけ', async () => {
  const order = await addPacked();
  const statuses = await callAtOnce(
    { table: 'shipping_orders', id: order.id }, () => confirm(order), () => confirm(order),
  );
  expect(statuses).toEqual([200, 409]);
});

it('[A-SIP-07] 別の会社の出荷指示は確定できない', async () => {
  const order = await addPacked({}, await createTenant());
  expect((await confirm(order)).status).toBe(404);
  expect(await statusOf(order.id)).toBe('packed');
});

it('[A-SIP-08] 入力の形式に誤りがあれば拒否する', async () => {
  const order = await addPacked();
  expect((await confirm(order, [10, -1])).status).toBe(400);
  expect((await confirm(order, [])).status).toBe(400);
  expect((await confirm(order, [10, 5], { shippingCarrier: 'unknown' })).status).toBe(400);
  expect(await statusOf(order.id)).toBe('packed');
});

it('[A-SIP-09] 形式の違う出荷指示のIDは、見つからないものとして扱う', async () => {
  const order = await addPacked();
  expect((await confirm({ ...order, id: 'abc' })).status).toBe(404);
});
