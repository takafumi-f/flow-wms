import { GET } from '@/app/api/admin/clients/route';
import { loginAs } from './helpers/auth';
import { addUser, addWarehouse, createTenant } from './helpers/data';
import { call } from './helpers/request';

it('[A-CLI-01] 会社ごとに、有効なユーザーと倉庫の数を返す', async () => {
  const tenant = await createTenant({
    name: '集計する会社', plan: 'growth', is_platform_owner: true,
  });
  await addWarehouse(tenant.id);
  await addWarehouse(tenant.id, { is_active: false });
  await addUser(tenant.id, tenant.warehouseId, { is_active: false });
  loginAs(tenant.admin);

  const { status, body } = await call(GET);
  expect(status).toBe(200);
  const row = body.find((r: { id: string }) => r.id === tenant.id);
  expect(row).toMatchObject({ name: '集計する会社', plan: 'growth' });
  expect([Number(row.user_count), Number(row.warehouse_count)]).toEqual([4, 2]);
});

it('[A-CLI-02] 運営会社ではない会社の管理者には、契約会社の情報を返さない', async () => {
  loginAs((await createTenant()).admin);
  const { status, body } = await call(GET);
  expect(status).toBe(403);
  expect(body).not.toBeInstanceOf(Array);
});

it('[A-CLI-03] 運営会社でも、管理者でなければ契約会社の情報を返さない', async () => {
  loginAs((await createTenant({ is_platform_owner: true })).manager);
  expect((await call(GET)).status).toBe(403);
});
