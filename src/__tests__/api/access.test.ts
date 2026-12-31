import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { SessionUser, UserRole } from '@/types';
import { loginAs } from './helpers/auth';
import {
  addItem, addReceiving, addShipping, addStock, createTenant, type Tenant,
} from './helpers/data';
import { call, type Handler } from './helpers/request';

interface Api {
  name: string;
  role: UserRole; // 必要なロール。viewer はログインしていれば使える
  isWarehouseRequired: boolean; // 担当倉庫がなければ403にするか
}

const api = (name: string, role: UserRole, isWarehouseRequired: boolean): Api => (
  { name, role, isWarehouseRequired }
);

// ログインしていない人が使うAPI
const PUBLIC_APIS = ['POST /api/signup'];

const APIS: Api[] = [
  api('PUT /api/account/password', 'viewer', false),
  api('GET /api/admin/clients', 'admin', false),
  api('PUT /api/admin/clients/[id]', 'admin', false),
  api('GET /api/alerts', 'viewer', true),
  api('GET /api/billing', 'manager', true),
  api('GET /api/reports/daily', 'manager', true),
  api('GET /api/reports/inventory', 'manager', true),
  api('GET /api/reports/operations', 'manager', true),
  api('GET /api/inventory', 'viewer', false),
  api('GET /api/inventory/availability', 'operator', true),
  api('GET /api/inventory/detail', 'viewer', true),
  api('GET /api/inventory/lots', 'viewer', true),
  api('POST /api/inventory/move', 'operator', true),
  api('GET /api/items', 'viewer', false),
  api('POST /api/items', 'manager', false),
  api('POST /api/items/import', 'manager', false),
  api('PUT /api/items/[id]', 'manager', false),
  api('GET /api/kpi', 'viewer', true),
  api('POST /api/locations', 'manager', true),
  api('PUT /api/locations/[id]', 'manager', true),
  api('GET /api/partners', 'viewer', false),
  api('POST /api/partners', 'manager', false),
  api('PUT /api/partners/[id]', 'manager', false),
  api('GET /api/receiving', 'viewer', false),
  api('POST /api/receiving', 'operator', true),
  api('POST /api/receiving/import', 'operator', true),
  api('GET /api/receiving/[id]', 'viewer', false),
  api('PUT /api/receiving/[id]', 'operator', true),
  api('POST /api/receiving/[id]/complete', 'operator', true),
  api('POST /api/receiving/[id]/inspect', 'operator', true),
  api('GET /api/shipping', 'viewer', false),
  api('POST /api/shipping', 'operator', true),
  api('GET /api/shipping/[id]', 'viewer', false),
  api('PUT /api/shipping/[id]', 'operator', true),
  api('GET /api/shipping/[id]/delivery-note', 'viewer', true),
  api('GET /api/shipping/[id]/picking', 'operator', true),
  api('GET /api/shipping/[id]/picking-list', 'operator', true),
  api('POST /api/shipping/[id]/picking', 'operator', true),
  api('POST /api/shipping/[id]/ship', 'operator', true),
  api('POST /api/stocktakes', 'operator', true),
  api('POST /api/stocktakes/[id]/cancel', 'manager', true),
  api('POST /api/stocktakes/[id]/complete', 'manager', true),
  api('POST /api/stocktakes/[id]/count', 'operator', true),
  api('POST /api/users', 'admin', false),
  api('PUT /api/users/[id]', 'admin', false),
  api('POST /api/warehouses', 'admin', false),
  api('PUT /api/warehouses/[id]', 'admin', false),
];

const LOWER_ROLE: Partial<Record<UserRole, UserRole>> = {
  admin: 'manager', manager: 'operator', operator: 'viewer',
};

const titled = (apis: Api[]) => apis.map((a) => [a.name, a] as const);

async function callApi({ name }: Api, user: SessionUser | null) {
  const [method, url] = name.split(' ');
  const handlers = await import(`@/app${url}/route`);
  loginAs(user);
  const body = method === 'GET' ? undefined : {};
  return call(handlers[method] as Handler, { id: randomUUID(), body });
}

let tenant: Tenant;
beforeAll(async () => {
  // クライアント管理のAPIも確認の対象にするため、運営会社として作る
  tenant = await createTenant({ is_platform_owner: true });
});

it.each(titled(APIS))('[A-ACL-01] ログインしていなければ拒否する: %s', async (_name, target) => {
  expect((await callApi(target, null)).status).toBe(401);
});

it.each(titled(APIS.filter((a) => a.role !== 'viewer')))(
  '[A-ACL-02] 権限が1つ足りないと拒否する: %s',
  async (_name, target) => {
    expect((await callApi(target, tenant[LOWER_ROLE[target.role]!])).status).toBe(403);
  },
);

it.each(titled(APIS))('[A-ACL-03] 必要な権限があれば拒否しない: %s', async (_name, target) => {
  expect([401, 403]).not.toContain((await callApi(target, tenant[target.role])).status);
});

it.each(titled(APIS.filter((a) => a.isWarehouseRequired)))(
  '[A-ACL-04] 担当倉庫がなければ拒否する: %s',
  async (_name, target) => {
    const user = { ...tenant[target.role], warehouseId: null };
    expect((await callApi(target, user)).status).toBe(403);
  },
);

it.each(titled(APIS.filter((a) => (
  ['GET /api/receiving', 'GET /api/shipping', 'GET /api/inventory'].includes(a.name)
))))('[A-ACL-05] 担当倉庫がなければ、一覧は空になる: %s', async (_name, target) => {
  const item = await addItem(tenant);
  await addStock(tenant, item.id, 1);
  await addReceiving(tenant, [{ item_id: item.id, ordered_qty: 1 }]);
  await addShipping(tenant, [{ item_id: item.id, ordered_qty: 1 }]);

  expect((await callApi(target, tenant.viewer)).body.total).toBeGreaterThan(0);
  const res = await callApi(target, { ...tenant.viewer, warehouseId: null });
  expect(res.status).toBe(200);
  expect(res.body).toMatchObject({ data: [], total: 0 });
});

// api/ の下のAPIと、その処理を書いたファイルの内容。ログインそのもの（A-AUT）は含めない
function readApis() {
  const root = path.join(process.cwd(), 'src/app');
  return readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.startsWith('api/') && file.endsWith('/route.ts'))
    .filter((file) => !file.startsWith('api/auth/'))
    .flatMap((file) => {
      const source = readFileSync(path.join(root, file), 'utf8');
      const methods = [...source.matchAll(/export async function (GET|POST|PUT|PATCH|DELETE)/g)];
      return methods.map(([, method]) => ({ name: `${method} /${path.dirname(file)}`, method, source }));
    });
}

it('[A-ACL-06] すべてのAPIを、上の確認の対象にしている', () => {
  const names = readApis().map((a) => a.name);
  expect(names.sort()).toEqual([...APIS.map((a) => a.name), ...PUBLIC_APIS].sort());
});

it('[A-ACL-08] APIのエラーの文章は、すべて日本語にする', async () => {
  const JAPANESE = /[ぁ-んァ-ヶ一-龠]/;
  for (const target of APIS) {
    expect((await callApi(target, null)).body).toEqual({ error: expect.stringMatching(JAPANESE) });
  }

  const files = ['src/app/api', 'src/lib'].flatMap((dir) => (
    readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.ts'))
      .map((file) => readFileSync(path.join(dir, file), 'utf8'))
  ));
  const messages = files.flatMap((source) => (
    [...source.matchAll(/(?:apiError\(|BusinessError\(|error: )\s*(['"`])(.*?)\1/g)].map((m) => m[2])
  ));
  expect(messages.length).toBeGreaterThan(50);
  expect(messages.filter((message) => !JAPANESE.test(message))).toEqual([]);
});

it('[A-ACL-07] データを変えるすべてのAPIが、監査ログを記録する', () => {
  const unrecorded = readApis()
    .filter((a) => a.method !== 'GET' && !/await recordAudits?\(/.test(a.source))
    .map((a) => a.name);
  expect(unrecorded).toEqual([]);
});
