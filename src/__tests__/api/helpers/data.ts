import { randomUUID } from 'node:crypto';
import type { Row as DbRow } from 'postgres';
import sql from '@/lib/db';
import type { SessionUser, UserRole } from '@/types';

type Row = Record<string, unknown>;

export interface Tenant {
  id: string;
  warehouseId: string;
  admin: SessionUser;
  manager: SessionUser;
  operator: SessionUser;
  viewer: SessionUser;
}

// ほかのテストと重ならない番号
let sequence = 0;
const next = () => String(++sequence).padStart(4, '0');

export async function insert(table: string, row: Row): Promise<DbRow> {
  const [created] = await sql`INSERT INTO ${sql(table)} ${sql(row as DbRow)} RETURNING *`;
  return created;
}

// 会社・倉庫・4つのロールのユーザーを作る。テストごとに作り、ほかのテストの影響を受けないようにする
export async function createTenant(overrides: Row = {}): Promise<Tenant> {
  const tenant = await insert('tenants', {
    name: 'テスト会社', plan: 'starter', max_users: 10, ...overrides,
  });
  const warehouse = await addWarehouse(tenant.id);
  const user = async (role: UserRole) => ({
    ...await addUser(tenant.id, warehouse.id, { role }),
    isPlatformOwner: tenant.is_platform_owner as boolean,
  });
  return {
    id: tenant.id,
    warehouseId: warehouse.id,
    admin: await user('admin'),
    manager: await user('manager'),
    operator: await user('operator'),
    viewer: await user('viewer'),
  };
}

export function addWarehouse(tenantId: string, overrides: Row = {}) {
  return insert('warehouses', {
    tenant_id: tenantId, code: `WH-${next()}`, name: 'テスト倉庫', ...overrides,
  });
}

export async function addUser(
  tenantId: string,
  warehouseId: string,
  overrides: Row = {},
): Promise<SessionUser> {
  const row = await insert('users', {
    tenant_id: tenantId, warehouse_id: warehouseId, email: `${randomUUID()}@example.com`,
    password_hash: '-', name: `利用者${next()}`, role: 'operator', ...overrides,
  });
  return {
    id: row.id, tenantId, warehouseId, name: row.name, email: row.email, role: row.role,
    isPlatformOwner: false,
  };
}

export function addItem(t: Tenant, overrides: Row = {}) {
  const code = `ITM-${next()}`;
  return insert('items', { tenant_id: t.id, code, name: `商品${code}`, ...overrides });
}

export function addPartner(t: Tenant, overrides: Row = {}) {
  const code = `PTN-${next()}`;
  return insert('partners', { tenant_id: t.id, code, name: `取引先${code}`, ...overrides });
}

// ゾーンは棚コードの先頭の文字とする
export function addLocation(t: Tenant, code = `A-${next()}`, overrides: Row = {}) {
  return insert('locations', { warehouse_id: t.warehouseId, code, zone: code[0], ...overrides });
}

// 在庫を作る。棚を指定しなければ新しい棚に置く
export async function addStock(t: Tenant, itemId: string, quantity: number, overrides: Row = {}) {
  return insert('inventory', {
    warehouse_id: t.warehouseId,
    location_id: overrides.location_id ?? (await addLocation(t)).id,
    item_id: itemId,
    quantity,
    ...overrides,
  });
}

export async function addReceiving(t: Tenant, lines: Row[], overrides: Row = {}) {
  const order = await insert('receiving_orders', {
    warehouse_id: t.warehouseId, order_number: `RCV-${next()}`, ...overrides,
  });
  const lineIds: string[] = [];
  for (const line of lines) {
    lineIds.push((await insert('receiving_order_lines', { receiving_order_id: order.id, ...line })).id);
  }
  return { id: order.id as string, lineIds };
}

export async function addShipping(t: Tenant, lines: Row[], overrides: Row = {}) {
  const order = await insert('shipping_orders', {
    warehouse_id: t.warehouseId, order_number: `SHP-${next()}`, ...overrides,
  });
  const lineIds: string[] = [];
  for (const line of lines) {
    lineIds.push((await insert('shipping_order_lines', { shipping_order_id: order.id, ...line })).id);
  }
  return { id: order.id as string, lineIds };
}

export async function find(table: string, id: string): Promise<DbRow> {
  const [row] = await sql`SELECT * FROM ${sql(table)} WHERE id = ${id}`;
  return row;
}

export async function countOrders(table: 'receiving_orders' | 'shipping_orders', t: Tenant) {
  const [row] = await sql`
    SELECT COUNT(*)::int AS cnt FROM ${sql(table)} WHERE warehouse_id = ${t.warehouseId}
  `;
  return row.cnt as number;
}

// 会社の監査ログを、記録した順に返す
export async function getAuditLogs(tenantId: string) {
  return [...await sql`
    SELECT user_id AS "userId", user_name AS "userName", host(ip_address) AS ip, action,
           target_type AS "targetType", target_id AS "targetId", target_label AS label,
           before_data AS before, after_data AS after
    FROM audit_logs WHERE tenant_id = ${tenantId} ORDER BY id
  `];
}

// 倉庫の在庫を、棚・ロット・期限の順に返す
export async function getStock(t: Tenant) {
  return [...await sql`
    SELECT l.code AS location, inv.item_id AS "itemId", inv.quantity, inv.lot_number AS lot,
           inv.serial_number AS serial, to_char(inv.expiry_date, 'YYYY-MM-DD') AS expiry,
           inv.received_at AS "receivedAt"
    FROM inventory inv JOIN locations l ON l.id = inv.location_id
    WHERE inv.warehouse_id = ${t.warehouseId}
    ORDER BY l.code, inv.lot_number NULLS FIRST, inv.expiry_date NULLS FIRST, inv.quantity
  `];
}

export async function getQuantities(t: Tenant): Promise<number[]> {
  return (await getStock(t)).map((s) => s.quantity);
}

// 在庫履歴を、種類と数量の順に返す
export async function getHistory(t: Tenant) {
  return [...await sql`
    SELECT tr.transaction_type AS type, tr.quantity, l.code AS location, tr.lot_number AS lot,
           tr.reference_id AS "referenceId", tr.user_id AS "userId"
    FROM inventory_transactions tr JOIN locations l ON l.id = tr.location_id
    WHERE tr.warehouse_id = ${t.warehouseId}
    ORDER BY tr.transaction_type, tr.quantity
  `];
}
