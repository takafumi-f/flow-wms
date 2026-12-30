import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { POST } from '@/app/api/signup/route';
import sql from '@/lib/db';
import { createTenant } from './helpers/data';
import { call } from './helpers/request';

const PASSWORD = 'new-pass-1';
let email: string;
let companyName: string;

beforeEach(() => {
  email = `${randomUUID()}@example.com`;
  companyName = `会社${randomUUID()}`;
});
afterEach(() => {
  delete process.env.SIGNUP_ENABLED;
});

const signup = (overrides = {}) => call(POST, {
  body: { companyName, warehouseName: '東京倉庫', name: '管理 太郎', email, password: PASSWORD, ...overrides },
});
const findCompany = () => sql`
  SELECT t.plan, t.max_orders_per_month, t.max_users, t.max_warehouses, t.is_platform_owner,
         w.code, w.name AS warehouse, w.tenant_id = t.id AS is_own_warehouse,
         u.name, u.email, u.role, u.password_hash
  FROM tenants t
  LEFT JOIN users u ON u.tenant_id = t.id
  LEFT JOIN warehouses w ON w.id = u.warehouse_id
  WHERE t.name = ${companyName}
`;

it('[A-SGN-01] 会社・倉庫・最初の管理者を、フリープランで登録する', async () => {
  const { status, body } = await signup();
  expect(status).toBe(201);
  expect(body).toEqual({ success: true });
  const [{ password_hash: hash, ...saved }, ...others] = await findCompany();
  expect(saved).toEqual({
    plan: 'free', max_orders_per_month: 100, max_users: 2, max_warehouses: 1,
    is_platform_owner: false, code: 'WH001', warehouse: '東京倉庫', is_own_warehouse: true,
    name: '管理 太郎', email, role: 'admin',
  });
  expect(others).toHaveLength(0);
  expect(await bcrypt.compare(PASSWORD, hash)).toBe(true);
});

it('[A-SGN-02] 登録済みのメールアドレスは使えず、会社も登録しない', async () => {
  const { admin } = await createTenant();
  expect((await signup({ email: admin.email.toUpperCase() })).status).toBe(409);
  expect(await findCompany()).toHaveLength(0);
});

it('[A-SGN-03] 同じメールアドレスで同時に登録しても、1社だけ登録する', async () => {
  const statuses = (await Promise.all([signup(), signup()])).map((r) => r.status);
  expect(statuses.sort()).toEqual([201, 409]);
  expect(await findCompany()).toHaveLength(1);
});

it('[A-SGN-04] 入力の誤りを拒否する', async () => {
  for (const wrong of [
    { companyName: ' ' }, { warehouseName: '' }, { name: '' }, { email: 'abc' }, { password: 'abcd1234' },
  ]) {
    expect((await signup(wrong)).status).toBe(400);
  }
  expect(await findCompany()).toHaveLength(0);
});

it('[A-SGN-05] 権限や運営会社かどうかを、入力で変えられない', async () => {
  await signup({ role: 'viewer', plan: 'enterprise', isPlatformOwner: true, is_platform_owner: true });
  expect((await findCompany())[0]).toMatchObject({
    role: 'admin', plan: 'free', is_platform_owner: false,
  });
});

it('[A-SGN-06] 受け付けない設定なら、登録できない', async () => {
  process.env.SIGNUP_ENABLED = 'false';
  expect((await signup()).status).toBe(404);
  expect(await findCompany()).toHaveLength(0);
});
