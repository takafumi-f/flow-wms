import bcrypt from 'bcryptjs';
import { POST as create } from '@/app/api/users/route';
import { PUT as update } from '@/app/api/users/[id]/route';
import sql from '@/lib/db';
import { loginAs } from './helpers/auth';
import { addUser, addWarehouse, createTenant, find, type Tenant } from './helpers/data';
import { call, callAtOnce } from './helpers/request';

const PASSWORD = 'new-pass-1';
const ACTIVE_USERS = 4; // createTenant が作るユーザーの数

let tenant: Tenant;

async function useTenant(overrides = {}) {
  tenant = await createTenant(overrides);
  loginAs(tenant.admin);
}
beforeEach(() => useTenant());

const uniqueEmail = () => `${Math.random().toString(36).slice(2)}@example.com`;
const register = (overrides = {}) => call(create, {
  body: {
    name: '新しい人', email: uniqueEmail(), password: PASSWORD, role: 'operator',
    warehouseId: tenant.warehouseId, ...overrides,
  },
});
const save = (id: string, overrides = {}) => call(update, {
  id,
  body: {
    name: '変更後', role: 'operator', warehouseId: tenant.warehouseId, isActive: true, ...overrides,
  },
});
const hasPassword = async (id: string, password: string) => (
  bcrypt.compare(password, (await find('users', id)).password_hash)
);
const countActive = async () => {
  const [row] = await sql`
    SELECT COUNT(*)::int AS cnt FROM users WHERE tenant_id = ${tenant.id} AND is_active
  `;
  return row.cnt;
};

describe('ユーザーの登録', () => {
  it('[A-USR-01] ユーザーを登録し、パスワードを暗号化して保存する', async () => {
    const email = uniqueEmail();
    const { status, body } = await register({ email });
    expect(status).toBe(201);
    expect(body).toEqual({
      id: expect.any(String), email, name: '新しい人', role: 'operator',
      warehouse_id: tenant.warehouseId, is_active: true,
    });
    const saved = await find('users', body.id);
    expect(saved.tenant_id).toBe(tenant.id);
    expect(saved.password_hash).not.toContain(PASSWORD);
    expect(await hasPassword(body.id, PASSWORD)).toBe(true);
  });

  it('[A-USR-02] メールアドレスの重複を拒否する', async () => {
    const other = await createTenant();
    expect((await register({ email: tenant.viewer.email.toUpperCase() })).status).toBe(409);
    expect((await register({ email: other.viewer.email })).status).toBe(409);
    expect(await countActive()).toBe(ACTIVE_USERS);
  });

  it('[A-USR-03] 契約の人数を超えて登録できない', async () => {
    await useTenant({ max_users: ACTIVE_USERS });
    expect((await register()).status).toBe(422);
    expect(await countActive()).toBe(ACTIVE_USERS);
    await useTenant({ max_users: ACTIVE_USERS, plan: 'enterprise' });
    expect((await register()).status).toBe(201);
    // 無効なユーザーは人数に数えない
    await useTenant({ max_users: ACTIVE_USERS + 1 });
    await addUser(tenant.id, tenant.warehouseId, { is_active: false });
    expect((await register()).status).toBe(201);
  });

  it('[A-USR-04] 同時に登録しても、契約の人数を超えない', async () => {
    await useTenant({ max_users: ACTIVE_USERS + 1 });
    const target = { table: 'tenants', id: tenant.id };
    expect(await callAtOnce(target, register, register)).toEqual([201, 422]);
    expect(await countActive()).toBe(ACTIVE_USERS + 1);
  });

  it('[A-USR-05] 別の会社の倉庫と、無効な倉庫を担当にできない', async () => {
    const inactive = await addWarehouse(tenant.id, { is_active: false });
    for (const warehouseId of [(await createTenant()).warehouseId, inactive.id]) {
      expect((await register({ warehouseId })).status).toBe(422);
      expect((await save(tenant.operator.id, { warehouseId })).status).toBe(422);
    }
    expect((await find('users', tenant.operator.id)).warehouse_id).toBe(tenant.warehouseId);
  });

  it('[A-USR-06] ユーザーの入力の誤りを拒否する', async () => {
    expect((await register({ password: 'weak' })).status).toBe(400);
    expect((await register({ role: 'unknown' })).status).toBe(400);
    expect((await save(tenant.viewer.id, { password: 'weak' })).status).toBe(400);
    expect(await countActive()).toBe(ACTIVE_USERS);
  });
});

describe('ユーザーの更新', () => {
  const addWithPassword = async (password: string) => (
    addUser(tenant.id, tenant.warehouseId, { password_hash: await bcrypt.hash(password, 4) })
  );

  it('[A-USR-07] パスワードを省略した更新では、パスワードを変えない', async () => {
    const { id } = await addWithPassword('old-pass-1');
    const { status, body } = await save(id, { role: 'viewer' });
    expect(status).toBe(200);
    expect(body).toMatchObject({ name: '変更後', role: 'viewer' });
    expect(body).not.toHaveProperty('password_hash');
    expect(await hasPassword(id, 'old-pass-1')).toBe(true);
  });

  it('[A-USR-08] パスワードを指定した更新では、パスワードを変える', async () => {
    const { id } = await addWithPassword('old-pass-1');
    expect((await save(id, { password: PASSWORD })).status).toBe(200);
    expect(await hasPassword(id, PASSWORD)).toBe(true);
    expect(await hasPassword(id, 'old-pass-1')).toBe(false);
  });

  it('[A-USR-09] 自分自身のロール変更と無効化はできない', async () => {
    const { id } = tenant.admin;
    expect((await save(id, { role: 'manager' })).status).toBe(422);
    expect((await save(id, { role: 'admin', isActive: false })).status).toBe(422);
    expect(await find('users', id)).toMatchObject({ role: 'admin', is_active: true });
    expect((await save(id, { role: 'admin' })).status).toBe(200);
  });

  it('[A-USR-10] 契約の人数に達していれば、無効なユーザーを有効に戻せない', async () => {
    await useTenant({ max_users: ACTIVE_USERS });
    const { id } = await addUser(tenant.id, tenant.warehouseId, { is_active: false });
    expect((await save(id)).status).toBe(422);
    expect((await find('users', id)).is_active).toBe(false);
    expect((await save(tenant.viewer.id)).status).toBe(200); // 有効な人の変更はできる
  });

  it('[A-USR-11] 別の会社のユーザーは更新できない', async () => {
    const { viewer } = await createTenant();
    expect((await save(viewer.id)).status).toBe(404);
    expect((await find('users', viewer.id)).name).toBe(viewer.name);
    expect((await save('abc')).status).toBe(404);
  });

  it('[A-USR-12] ログイン中に無効化・権限変更された管理者の操作を拒否する', async () => {
    for (const change of [{ is_active: false }, { is_active: true, role: 'manager' }]) {
      await sql`UPDATE users SET ${sql(change)} WHERE id = ${tenant.admin.id}`;
      expect((await register()).status).toBe(403);
      expect((await save(tenant.viewer.id)).status).toBe(403);
    }
    expect((await find('users', tenant.viewer.id)).name).toBe(tenant.viewer.name);
  });

  it('[A-USR-13] パスワードを再設定すると、ログイン失敗のロックを解除し、それまでのログインを無効にする', async () => {
    const { id } = await addUser(tenant.id, tenant.warehouseId, {
      failed_login_count: 5, locked_until: new Date(Date.now() + 60_000),
    });
    await save(id);
    expect(await find('users', id)).toMatchObject({
      locked_until: expect.any(Date), session_version: 0,
    });
    await save(id, { password: PASSWORD });
    expect(await find('users', id)).toMatchObject({
      failed_login_count: 0, locked_until: null, session_version: 1,
    });
  });
});
