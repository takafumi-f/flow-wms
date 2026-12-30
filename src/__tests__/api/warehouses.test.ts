import { POST as create } from '@/app/api/warehouses/route';
import { PUT as update } from '@/app/api/warehouses/[id]/route';
import { PUT as updateUser } from '@/app/api/users/[id]/route';
import sql from '@/lib/db';
import { loginAs } from './helpers/auth';
import {
  addItem, addLocation, addReceiving, addShipping, addStock, addWarehouse, createTenant, find, type Tenant,
} from './helpers/data';
import { call, callAtOnce } from './helpers/request';

let tenant: Tenant;

async function useTenant(overrides = {}) {
  tenant = await createTenant({ max_warehouses: 3, ...overrides });
  loginAs(tenant.admin);
}
beforeEach(() => useTenant());

const register = (overrides = {}) => call(create, {
  body: { code: 'NEW', name: '大阪倉庫', ...overrides },
});
const save = (id: string, overrides = {}) => call(update, {
  id, body: { name: '変更後', isActive: true, ...overrides },
});
const countActive = async () => {
  const [row] = await sql`
    SELECT COUNT(*)::int AS cnt FROM warehouses WHERE tenant_id = ${tenant.id} AND is_active
  `;
  return row.cnt;
};

it('[A-WHS-01] 倉庫を登録し、コードの重複を拒否する', async () => {
  const { status, body } = await register({ address: '大阪市', tel: '06-0000-0000' });
  expect(status).toBe(201);
  expect(body).toMatchObject({
    tenant_id: tenant.id, code: 'NEW', name: '大阪倉庫', address: '大阪市', tel: '06-0000-0000', is_active: true,
  });
  expect((await register()).status).toBe(409);
  await useTenant();
  expect((await register()).status).toBe(201); // 別の会社とは重複してよい
});

it('[A-WHS-02] 倉庫の入力の誤りを拒否する', async () => {
  expect((await register({ code: ' ' })).status).toBe(400);
  expect((await register({ name: '' })).status).toBe(400);
  expect((await save(tenant.warehouseId, { tel: '0'.repeat(21) })).status).toBe(400);
});

it('[A-WHS-03] 契約の倉庫数を超えて、登録と有効化ができない', async () => {
  await useTenant({ max_warehouses: 2 });
  const inactive = await addWarehouse(tenant.id, { is_active: false }); // 無効な倉庫は数えない
  expect((await register()).status).toBe(201);
  expect((await register({ code: 'NEW-2' })).status).toBe(422);
  expect((await save(inactive.id)).status).toBe(422);
  expect((await save(tenant.warehouseId)).status).toBe(200); // 有効なままの更新はできる
  expect(await countActive()).toBe(2);

  await useTenant({ max_warehouses: 1, plan: 'enterprise' });
  expect((await register()).status).toBe(201);
});

it('[A-WHS-04] 同時に登録しても、契約の倉庫数を超えない', async () => {
  await useTenant({ max_warehouses: 2 });
  expect(await callAtOnce(
    { table: 'tenants', id: tenant.id }, () => register({ code: 'N-1' }), () => register({ code: 'N-2' }),
  )).toEqual([201, 422]);
  expect(await countActive()).toBe(2);
});

it('[A-WHS-05] 倉庫を更新し、コードは変えない', async () => {
  const { id, code } = await addWarehouse(tenant.id, { address: '旧住所' });
  const { status, body } = await save(id, { code: 'CHANGED', tel: '03', isActive: false });
  expect(status).toBe(200);
  expect(body).toMatchObject({ code, name: '変更後', address: null, tel: '03', is_active: false });
});

it('[A-WHS-06] 担当者・在庫・未完了の入出荷がある倉庫は無効にできない', async () => {
  expect((await save(tenant.warehouseId, { isActive: false })).status).toBe(422); // 担当者がいる

  const { id: warehouseId } = await addWarehouse(tenant.id);
  const target = { ...tenant, warehouseId };
  const { id: itemId } = await addItem(tenant);
  const line = [{ item_id: itemId, ordered_qty: 1 }];
  const location = await addLocation(target);
  const stock = await addStock(target, itemId, 1, { location_id: location.id });
  const receiving = await addReceiving(target, line);
  const shipping = await addShipping(target, line);
  const deactivate = async () => (await save(warehouseId, { isActive: false })).status;

  expect(await deactivate()).toBe(422);
  await sql`UPDATE inventory SET quantity = 0 WHERE id = ${stock.id}`;
  expect(await deactivate()).toBe(422);
  await sql`UPDATE receiving_orders SET status = 'completed' WHERE id = ${receiving.id}`;
  expect(await deactivate()).toBe(422);
  await sql`UPDATE shipping_orders SET status = 'cancelled' WHERE id = ${shipping.id}`;
  expect(await deactivate()).toBe(200);
});

it('[A-WHS-07] 担当者の変更と同時に無効にしても、無効な倉庫の担当者が残らない', async () => {
  const { id } = await addWarehouse(tenant.id);
  const assign = () => call(updateUser, {
    id: tenant.viewer.id, body: { name: '閲覧', role: 'viewer', warehouseId: id, isActive: true },
  });
  expect(await callAtOnce(
    { table: 'tenants', id: tenant.id }, assign, () => save(id, { isActive: false }),
  )).toEqual([200, 422]);
  expect((await find('warehouses', id)).is_active).toBe(true);
});

it('[A-WHS-08] 別の会社の倉庫と、形式の違うIDは更新できない', async () => {
  const other = await createTenant();
  expect((await save(other.warehouseId)).status).toBe(404);
  expect((await save('abc')).status).toBe(404);
  expect((await find('warehouses', other.warehouseId)).name).toBe('テスト倉庫');
});
