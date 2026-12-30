import { GET } from '@/app/api/admin/clients/route';
import { PUT } from '@/app/api/admin/clients/[id]/route';
import { loginAs } from './helpers/auth';
import { addUser, addWarehouse, createTenant, find, getAuditLogs, type Tenant } from './helpers/data';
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

describe('プランと上限の設定', () => {
  let platform: Tenant;
  let client: Tenant;

  beforeEach(async () => {
    platform = await createTenant({ is_platform_owner: true, name: '運営会社' });
    client = await createTenant({ name: '契約会社A' });
    loginAs(platform.admin);
  });

  const LIMITS = { maxOrdersPerMonth: 500, maxUsers: 5, maxWarehouses: 2 };
  const save = (overrides = {}, id = client.id) => call(PUT, {
    id, body: { plan: 'growth', isActive: true, ...LIMITS, ...overrides },
  });

  it('[A-CLI-04] プランと上限を変更し、運営会社の操作履歴に残す', async () => {
    const { status, body } = await save();
    expect(status).toBe(200);
    expect(body).toMatchObject({ plan: 'growth', max_orders_per_month: 500, max_users: 5, max_warehouses: 2 });
    expect(await find('tenants', client.id)).toMatchObject({ plan: 'growth', max_orders_per_month: 500 });
    expect(await getAuditLogs(client.id)).toEqual([]);
    expect((await getAuditLogs(platform.id)).at(-1)).toMatchObject({
      action: 'update', targetType: 'tenant', targetId: client.id, label: '契約会社A',
      before: { plan: 'starter', max_users: 10 }, after: { plan: 'growth', max_users: 5 },
    });
  });

  it('[A-CLI-05] エンタープライズは上限を受け取らず、ほかのプランでは必須にする', async () => {
    expect((await call(PUT, { id: client.id, body: { plan: 'enterprise', isActive: true } })).status).toBe(200);
    expect((await find('tenants', client.id)).max_users).toBe(10);
    const { status, body } = await save({ maxUsers: undefined });
    expect(status).toBe(400);
    expect(body.details.fieldErrors.maxUsers).toEqual(['1以上の整数を入力してください']);
  });

  it('[A-CLI-06] 誤った上限とプランは受け付けない', async () => {
    const invalid = [{ maxOrdersPerMonth: 0 }, { maxUsers: 1.5 }, { maxWarehouses: 10_000_001 }, { plan: 'gold' }];
    for (const body of invalid) expect((await save(body)).status).toBe(400);
    expect((await find('tenants', client.id)).plan).toBe('starter');
  });

  it('[A-CLI-07] 契約会社は無効にできるが、運営会社は無効にできない', async () => {
    expect((await save({ isActive: false })).status).toBe(200);
    expect((await find('tenants', client.id)).is_active).toBe(false);
    expect((await save({ isActive: false }, platform.id)).status).toBe(422);
    expect((await save({}, platform.id)).status).toBe(200);
  });

  it('[A-CLI-08] 契約会社の管理者は、自分の会社の上限を変えられない', async () => {
    loginAs(client.admin);
    expect((await save()).status).toBe(403);
    loginAs(platform.manager);
    expect((await save()).status).toBe(403);
    expect((await find('tenants', client.id)).plan).toBe('starter');
  });

  it('[A-CLI-09] 登録されていない会社と、形式の違うIDは更新できない', async () => {
    for (const id of ['00000000-0000-0000-0000-00000000ffff', 'abc']) expect((await save({}, id)).status).toBe(404);
  });
});
