import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { PUT as changePassword } from '@/app/api/account/password/route';
import { POST as move } from '@/app/api/inventory/move/route';
import { POST as createItem } from '@/app/api/items/route';
import { PUT as updateItem } from '@/app/api/items/[id]/route';
import { POST as createLocation } from '@/app/api/locations/route';
import { PUT as updateLocation } from '@/app/api/locations/[id]/route';
import { POST as createPartner } from '@/app/api/partners/route';
import { PUT as updatePartner } from '@/app/api/partners/[id]/route';
import { POST as createReceiving } from '@/app/api/receiving/route';
import { PUT as updateReceiving } from '@/app/api/receiving/[id]/route';
import { POST as completeReceiving } from '@/app/api/receiving/[id]/complete/route';
import { POST as inspect } from '@/app/api/receiving/[id]/inspect/route';
import { POST as createShipping } from '@/app/api/shipping/route';
import { PUT as updateShipping } from '@/app/api/shipping/[id]/route';
import { POST as pick } from '@/app/api/shipping/[id]/picking/route';
import { POST as ship } from '@/app/api/shipping/[id]/ship/route';
import { POST as signup } from '@/app/api/signup/route';
import { POST as createStocktake } from '@/app/api/stocktakes/route';
import { POST as cancelStocktake } from '@/app/api/stocktakes/[id]/cancel/route';
import { POST as completeStocktake } from '@/app/api/stocktakes/[id]/complete/route';
import { POST as countStocktake } from '@/app/api/stocktakes/[id]/count/route';
import { POST as createUser } from '@/app/api/users/route';
import { PUT as updateUser } from '@/app/api/users/[id]/route';
import { AUDIT_PAGE_SIZE, searchAuditLogs } from '@/lib/audit';
import sql from '@/lib/db';
import { AuditLogQuerySchema } from '@/lib/schemas';
import { loginAs } from './helpers/auth';
import {
  addItem, addLocation, addPartner, addReceiving, addShipping, addStock, addUser, addWarehouse,
  createTenant, find, getAuditLogs, insert, type Tenant,
} from './helpers/data';
import { call, muteErrorLog, type Handler } from './helpers/request';

const PASSWORD = 'new-pass-1';
let tenant: Tenant;

beforeEach(async () => {
  tenant = await createTenant();
  loginAs(tenant.admin);
});

// 操作が成功することを確かめて、応答の本文を返す
async function run(handler: Handler, options: Parameters<typeof call>[1] = {}) {
  const { status, body } = await call(handler, { body: {}, ...options });
  expect([200, 201]).toContain(status);
  return body;
}
const lastLog = async () => (await getAuditLogs(tenant.id)).at(-1)!;
const allLogs = async () => (await getAuditLogs(tenant.id)).map(({ action, label, before, after }) => (
  { action, label, before, after }
));

describe('操作の記録', () => {
  it('[A-AUD-01] だれが・どこから・何をしたかを記録する', async () => {
    const item = await run(createItem, {
      body: { code: 'ITM-1', name: '商品1', unitPrice: 100 },
      headers: { 'x-forwarded-for': '192.0.2.10, 10.0.0.1' },
    });
    expect(await lastLog()).toEqual({
      userId: tenant.admin.id, userName: tenant.admin.name, ip: '192.0.2.10',
      action: 'create', targetType: 'item', targetId: item.id, label: 'ITM-1', before: null,
      after: {
        code: 'ITM-1', name: '商品1', unit: '個', unit_price: 100, is_active: true,
        lot_managed: false, serial_managed: false, expiry_managed: false,
      },
    });
  });

  it('[A-AUD-02] マスタの登録と、更新で変わった項目だけを記録する', async () => {
    const item = await addItem(tenant, { code: 'ITM-1', name: '変更前', unit_price: 100 });
    await run(updateItem, { id: item.id, body: { name: '変更後', unitPrice: 100, isActive: true } });
    const partner = await run(createPartner, { body: { code: 'PTN-1', name: '取引先', type: 'both' } });
    await run(updatePartner, {
      id: partner.id, body: { name: '取引先', type: 'supplier', tel: '03-0000-0000', isActive: false },
    });
    const shelf = { zone: 'A', locationType: 'picking' };
    const location = await run(createLocation, { body: { ...shelf, code: 'A-01' } });
    await run(updateLocation, { id: location.id, body: { ...shelf, isActive: false } });
    expect(await allLogs()).toEqual([
      { action: 'update', label: 'ITM-1', before: { name: '変更前' }, after: { name: '変更後' } },
      {
        action: 'create', label: 'PTN-1', before: null,
        after: { code: 'PTN-1', name: '取引先', type: 'both', is_active: true },
      },
      {
        action: 'update', label: 'PTN-1',
        before: { type: 'both', tel: null, is_active: true },
        after: { type: 'supplier', tel: '03-0000-0000', is_active: false },
      },
      {
        action: 'create', label: 'A-01', before: null,
        after: { code: 'A-01', ...{ zone: 'A', location_type: 'picking' }, is_active: true },
      },
      { action: 'update', label: 'A-01', before: { is_active: true }, after: { is_active: false } },
    ]);
  });

  it('[A-AUD-03] ユーザーの変更を記録し、パスワードの値は残さない', async () => {
    const warehouse = await addWarehouse(tenant.id, { name: '第二倉庫' });
    const email = `${randomUUID()}@example.com`;
    const created = await run(createUser, {
      body: { name: '新しい人', email, password: PASSWORD, role: 'operator', warehouseId: tenant.warehouseId },
    });
    await run(updateUser, {
      id: created.id,
      body: { name: '新しい人', role: 'manager', warehouseId: warehouse.id, isActive: true, password: 'other-pass-2' },
    });
    const current = await addUser(tenant.id, tenant.warehouseId, {
      password_hash: await bcrypt.hash(PASSWORD, 4),
    });
    loginAs(current);
    await run(changePassword, { body: { currentPassword: PASSWORD, newPassword: 'other-pass-2' } });

    const logs = await allLogs();
    expect(logs).toEqual([
      {
        action: 'create', label: email, before: null,
        after: { name: '新しい人', email, role: 'operator', warehouse: 'テスト倉庫', is_active: true },
      },
      {
        action: 'update', label: email,
        before: { role: 'operator', warehouse: 'テスト倉庫' },
        after: { role: 'manager', warehouse: '第二倉庫', password: '再設定' },
      },
      { action: 'password_change', label: null, before: null, after: null },
    ]);
    expect(JSON.stringify(logs)).not.toMatch(/new-pass|other-pass|\$2[aby]\$/);
  });

  it('[A-AUD-04] アカウント作成を、新しい会社の記録として残す', async () => {
    const email = `${randomUUID()}@example.com`;
    await run(signup, {
      body: { companyName: '新会社', warehouseName: '東京倉庫', name: '管理 太郎', email, password: PASSWORD },
    });
    const [user] = await sql`SELECT id, tenant_id FROM users WHERE email = ${email}`;
    expect(await getAuditLogs(user.tenant_id)).toMatchObject([{
      userId: user.id, userName: '管理 太郎', action: 'signup',
      after: { company: '新会社', warehouse: '東京倉庫' },
    }]);
  });

  it('[A-AUD-05] 入荷の登録から完了・キャンセルまでを記録する', async () => {
    const item = await addItem(tenant, { code: 'ITM-1' });
    await addLocation(tenant, 'A-01');
    const register = (orderNumber: string) => run(createReceiving, {
      body: {
        orderNumber, expectedDate: '2026-06-24',
        lines: [{ itemId: item.id, orderedQty: 10 }, { itemId: item.id, orderedQty: 5 }],
      },
    });
    const { id } = await register('RCV-1');
    const [line] = await sql`
      SELECT id FROM receiving_order_lines WHERE receiving_order_id = ${id} AND ordered_qty = 10
    `;
    await run(updateReceiving, { id, body: { note: '午前着' } });
    await run(inspect, { id, body: { lineId: line.id, scannedQty: 10, locationCode: 'A-01' } });
    await run(completeReceiving, { id });
    const { id: cancelled } = await register('RCV-2');
    await run(updateReceiving, { id: cancelled, body: { status: 'cancelled' } });

    const created = { expected_date: '2026-06-24', line_count: 2, total_qty: 15 };
    expect(await allLogs()).toEqual([
      { action: 'create', label: 'RCV-1', before: null, after: created },
      { action: 'update', label: 'RCV-1', before: { note: null }, after: { note: '午前着' } },
      {
        action: 'inspect', label: 'RCV-1', before: null,
        after: { item: 'ITM-1', location: 'A-01', quantity: 10 },
      },
      { action: 'complete', label: 'RCV-1', before: null, after: { shortage_lines: 1 } },
      { action: 'create', label: 'RCV-2', before: null, after: created },
      { action: 'cancel', label: 'RCV-2', before: { status: 'pending' }, after: { status: 'cancelled' } },
    ]);
  });

  it('[A-AUD-06] 出荷の登録から確定・キャンセルまでを記録し、送り先の住所は残さない', async () => {
    const item = await addItem(tenant, { code: 'ITM-1' });
    const stock = await addStock(tenant, item.id, 10, {
      location_id: (await addLocation(tenant, 'A-01')).id, lot_number: 'LOT-1',
    });
    const register = (orderNumber: string) => run(createShipping, {
      body: { orderNumber, shipToAddress: '東京都', lines: [{ itemId: item.id, orderedQty: 3 }] },
    });
    const { id } = await register('SHP-1');
    const [line] = await sql`SELECT id FROM shipping_order_lines WHERE shipping_order_id = ${id}`;
    await run(pick, { id, body: { lineId: line.id, pickedQty: 3, inventoryId: stock.id } });
    await run(ship, {
      id, body: { shippingCarrier: 'yamato', lines: [{ lineId: line.id, inspectedQty: 3 }] },
    });
    await run(updateShipping, { id, body: { trackingNumber: 'T-1' } });
    const { id: cancelled } = await register('SHP-2');
    await run(updateShipping, { id: cancelled, body: { status: 'cancelled' } });

    const created = { required_date: null, line_count: 1, total_qty: 3 };
    const logs = await allLogs();
    expect(logs).toEqual([
      { action: 'create', label: 'SHP-1', before: null, after: created },
      {
        action: 'pick', label: 'SHP-1', before: null,
        after: { item: 'ITM-1', location: 'A-01', quantity: 3, lot_number: 'LOT-1' },
      },
      {
        action: 'ship', label: 'SHP-1',
        before: { status: 'packed', shipping_carrier: null },
        after: { status: 'shipped', shipping_carrier: 'yamato' },
      },
      { action: 'update', label: 'SHP-1', before: { tracking_number: null }, after: { tracking_number: 'T-1' } },
      { action: 'create', label: 'SHP-2', before: null, after: created },
      { action: 'cancel', label: 'SHP-2', before: { status: 'pending' }, after: { status: 'cancelled' } },
    ]);
  });

  it('[A-AUD-15] 入荷予定・出荷指示の修正は、変わった項目と明細の前後を記録し、配送先の値は残さない', async () => {
    const [a, b] = [await addItem(tenant, { code: 'ITM-1' }), await addItem(tenant, { code: 'ITM-2' })];
    const partner = await addPartner(tenant, { name: '取引先A' });
    const { id: receivingId } = await addReceiving(tenant, [
      { item_id: a.id, ordered_qty: 10, lot_number: 'L1', expiry_date: '2027-01-31' },
    ], { order_number: 'RCV-1', expected_date: '2026-06-24', note: '午前着' });
    await run(updateReceiving, {
      id: receivingId,
      body: {
        orderNumber: 'RCV-2', supplierId: partner.id, expectedDate: '2026-06-25', note: '午前着',
        lines: [{ itemId: a.id, orderedQty: 8 }, { itemId: b.id, orderedQty: 5 }],
      },
    });
    const { id: shippingId } = await addShipping(tenant, [{ item_id: a.id, ordered_qty: 3 }], {
      order_number: 'SHP-1', ship_to_address: '東京都',
    });
    const lines = [{ itemId: a.id, orderedQty: 3 }];
    await run(updateShipping, {
      id: shippingId,
      body: { orderNumber: 'SHP-1', customerId: partner.id, priority: 9, shipToAddress: '大阪府', lines },
    });
    await run(updateShipping, { id: shippingId, body: { orderNumber: 'SHP-1', priority: 1, lines } });

    const logs = await allLogs();
    expect(logs).toEqual([
      {
        action: 'update', label: 'RCV-2',
        before: {
          order_number: 'RCV-1', supplier: null, expected_date: '2026-06-24',
          lines: 'ITM-1 × 10（ロット L1）（期限 2027-01-31）',
        },
        after: {
          order_number: 'RCV-2', supplier: '取引先A', expected_date: '2026-06-25',
          lines: 'ITM-1 × 8、ITM-2 × 5',
        },
      },
      {
        action: 'update', label: 'SHP-1',
        before: { customer: null, priority: 5 },
        after: { customer: '取引先A', priority: 9, ship_to: '変更' },
      },
      { action: 'update', label: 'SHP-1', before: { priority: 9 }, after: { priority: 1 } },
    ]);
    expect(JSON.stringify(logs)).not.toMatch(/東京都|大阪府/);
  });

  it('[A-AUD-07] 在庫移動と棚卸を記録する', async () => {
    const item = await addItem(tenant, { code: 'ITM-1' });
    const stock = await addStock(tenant, item.id, 10, {
      location_id: (await addLocation(tenant, 'A-01')).id,
    });
    await addLocation(tenant, 'B-01');
    await run(move, { body: { inventoryId: stock.id, toLocationCode: 'B-01', quantity: 10, note: '整理' } });
    const start = () => run(createStocktake, { body: { zone: null, targetDate: '2026-06-24' } });
    const { id } = await start();
    const [line] = await sql`SELECT id FROM stocktake_lines WHERE stocktake_id = ${id}`;
    await run(countStocktake, { id, body: { lineId: line.id, countedQty: 8 } });
    await run(countStocktake, { id, body: { lineId: line.id, countedQty: 9 } });
    await run(completeStocktake, { id });
    await run(cancelStocktake, { id: (await start()).id });

    const label = '全棚卸 2026-06-24';
    const created = { action: 'create', label, before: null, after: { target_date: '2026-06-24', line_count: 1 } };
    const counted = { item: 'ITM-1', location: 'B-01', system_qty: 10 };
    expect(await allLogs()).toEqual([
      {
        action: 'move', label: 'ITM-1', before: null,
        after: { from_location: 'A-01', to_location: 'B-01', quantity: 10, note: '整理' },
      },
      created,
      { action: 'count', label, before: null, after: { ...counted, counted_qty: 8 } },
      { action: 'count', label, before: { counted_qty: 8 }, after: { ...counted, counted_qty: 9 } },
      { action: 'complete', label, before: null, after: { adjusted_lines: 1 } },
      created,
      { action: 'cancel', label, before: null, after: null },
    ]);
  });

  it('[A-AUD-08] 受け付けなかった操作は記録しない', async () => {
    const item = await addItem(tenant, { code: 'ITM-1' });
    await addStock(tenant, item.id, 1);
    expect((await call(createItem, { body: { code: 'ITM-1', name: '重複' } })).status).toBe(409);
    expect((await call(updateItem, {
      id: item.id, body: { name: '在庫あり', isActive: false },
    })).status).toBe(422);
    const { id } = await addShipping(tenant, [], { status: 'shipped' });
    expect((await call(updateShipping, { id, body: { status: 'cancelled' } })).status).toBe(422);
    expect(await allLogs()).toEqual([]);
  });

  it('[A-AUD-09] 記録できなければ、操作も取り消す', async () => {
    muteErrorLog();
    const { id } = await addReceiving(tenant, []);
    loginAs({ ...tenant.admin, name: 'あ'.repeat(256) }); // 名前の列に入らない長さ
    expect((await call(updateReceiving, { id, body: { status: 'cancelled' } })).status).toBe(500);
    expect((await find('receiving_orders', id)).status).toBe('pending');
  });
});

it('[A-AUD-10] 監査ログは、変更も削除もできない', async () => {
  await addLog();
  await expect(sql`UPDATE audit_logs SET user_name = '別人'`).rejects.toThrow('変更・削除できません');
  await expect(sql`DELETE FROM audit_logs`).rejects.toThrow('変更・削除できません');
  await expect(sql`TRUNCATE audit_logs`).rejects.toThrow('変更・削除できません');
  expect(await allLogs()).toHaveLength(1);
});

function addLog(overrides = {}) {
  return insert('audit_logs', {
    tenant_id: tenant.id, user_id: tenant.admin.id, user_name: '管理者', action: 'login', ...overrides,
  });
}

describe('操作履歴の検索', () => {
  const search = (query = {}) => searchAuditLogs(tenant.id, AuditLogQuerySchema.parse({
    dateFrom: '2026-06-01', dateTo: '2026-06-30', ...query,
  }));
  const addAt = (label: string, createdAt: string, overrides = {}) => (
    addLog({ target_label: label, created_at: createdAt, ...overrides })
  );
  const labels = async (query = {}) => (await search(query)).logs.map((l) => l.targetLabel);

  it('[A-AUD-11] 日本時間の日付で期間を絞り、新しい順に返す', async () => {
    await addAt('5月末', '2026-05-31T14:59:59Z');
    await addAt('6月初め', '2026-05-31T15:00:00Z');
    await addAt('6月末', '2026-06-30T14:59:59Z');
    await addAt('7月初め', '2026-06-30T15:00:00Z');
    expect(await labels()).toEqual(['6月末', '6月初め']);
    expect((await search()).total).toBe(2);
  });

  it('[A-AUD-12] 別の会社の記録を含めない', async () => {
    const other = await createTenant();
    await addAt('別会社', '2026-06-10T00:00:00Z', { tenant_id: other.id });
    expect(await search()).toEqual({ logs: [], total: 0 });
    expect(await labels({ userId: other.admin.id })).toEqual([]);
  });

  it('[A-AUD-13] 利用者・対象・操作・番号で絞り込む', async () => {
    const at = '2026-06-10T00:00:00Z';
    await addAt('SHP-1', at, { user_id: tenant.operator.id, action: 'pick', target_type: 'shipping_order' });
    await addAt('SHP_2', at, { action: 'cancel', target_type: 'shipping_order' });
    await addAt('ITM-1', at, { action: 'update', target_type: 'item' });
    expect(await labels({ userId: tenant.operator.id })).toEqual(['SHP-1']);
    expect(await labels({ targetType: 'shipping_order' })).toEqual(['SHP_2', 'SHP-1']);
    expect(await labels({ action: 'update' })).toEqual(['ITM-1']);
    expect(await labels({ q: 'p_' })).toEqual(['SHP_2']);
  });

  it('[A-AUD-14] 50件ずつ返し、全体の件数も返す', async () => {
    for (let i = 1; i <= AUDIT_PAGE_SIZE + 1; i++) await addAt(`${i}`, '2026-06-10T00:00:00Z');
    const first = await search();
    expect(first.logs).toHaveLength(50);
    expect(first.logs[0].targetLabel).toBe('51');
    expect(await labels({ page: 2 })).toEqual(['1']);
    expect(first.total).toBe(51);
  });
});
