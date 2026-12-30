import bcrypt from 'bcryptjs';
import { PUT } from '@/app/api/account/password/route';
import { loginAs } from './helpers/auth';
import { addUser, createTenant, find } from './helpers/data';
import { call } from './helpers/request';

const CURRENT = 'current-1!';
const NEXT = 'changed-2!';
let id: string;

beforeEach(async () => {
  const tenant = await createTenant();
  const user = await addUser(tenant.id, tenant.warehouseId, {
    role: 'viewer', password_hash: await bcrypt.hash(CURRENT, 4),
  });
  id = user.id;
  loginAs(user);
});

const change = (currentPassword = CURRENT, newPassword = NEXT) => (
  call(PUT, { body: { currentPassword, newPassword } })
);
const matches = async (password: string) => (
  bcrypt.compare(password, (await find('users', id)).password_hash)
);

it('[A-PWD-01] 自分のパスワードを変え、それまでのログインを無効にする', async () => {
  expect((await change()).status).toBe(200);
  expect(await matches(NEXT)).toBe(true);
  expect(await matches(CURRENT)).toBe(false);
  expect(await find('users', id)).toMatchObject({ session_version: 1, failed_login_count: 0 });
});

it('[A-PWD-02] 現在のパスワードを間違えると、変更しない', async () => {
  expect((await change('wrong-1!')).status).toBe(422);
  expect(await matches(CURRENT)).toBe(true);
  expect((await find('users', id)).session_version).toBe(0);
});

it('[A-PWD-03] 5回続けて間違えると、正しいパスワードでも変更できない', async () => {
  for (let i = 0; i < 5; i++) expect((await change('wrong-1!')).status).toBe(422);
  expect((await change()).status).toBe(429);
  expect(await matches(CURRENT)).toBe(true);
});

it('[A-PWD-04] 弱いパスワードと、現在と同じパスワードは使えない', async () => {
  expect((await change(CURRENT, 'abcd1234')).status).toBe(400);
  expect((await change(CURRENT, CURRENT)).status).toBe(422);
  expect((await find('users', id)).session_version).toBe(0);
});
