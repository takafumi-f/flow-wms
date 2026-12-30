import { POST as importItems } from '@/app/api/items/import/route';
import { POST as importReceiving } from '@/app/api/receiving/import/route';
import sql from '@/lib/db';
import { MAX_IMPORT_BYTES } from '@/lib/utils/csv-import';
import { loginAs } from './helpers/auth';
import {
  addItem, addPartner, addReceiving, countOrders, createTenant, getAuditLogs, type Tenant,
} from './helpers/data';
import { call, type Handler } from './helpers/request';

let tenant: Tenant;
beforeEach(async () => {
  tenant = await createTenant();
  loginAs(tenant.manager);
});

const send = (handler: Handler, ...lines: string[]) => call(handler, { file: lines.join('\r\n') });
const getItems = async (t = tenant) => [...await sql`
  SELECT code, name, unit, unit_price, lot_managed FROM items WHERE tenant_id = ${t.id} ORDER BY code
`];

describe('商品の一括取込', () => {
  it('[A-IMP-01] 商品をまとめて登録し、1件ずつ監査ログに残す', async () => {
    const res = await send(importItems, '商品コード,商品名,単価(円),ロット管理', 'I-1,ねじ,"1,200",はい', 'I-2,くぎ,,');
    expect(res).toEqual({ status: 201, body: { count: 2 } });
    expect(await getItems()).toEqual([
      { code: 'I-1', name: 'ねじ', unit: '個', unit_price: 1200, lot_managed: true },
      { code: 'I-2', name: 'くぎ', unit: '個', unit_price: 0, lot_managed: false },
    ]);
    expect(await getAuditLogs(tenant.id)).toMatchObject([
      { action: 'import', targetType: 'item', label: 'I-1', userId: tenant.manager.id, after: { name: 'ねじ' } },
      { action: 'import', targetType: 'item', label: 'I-2' },
    ]);
  });

  it('[A-IMP-02] 登録済みのコードは上書きせず、1件も登録しない', async () => {
    await addItem(tenant, { code: 'I-1', name: '元の名前' });
    const { status, body } = await send(importItems, '商品コード,商品名', 'I-2,くぎ', 'I-1,変更', 'I-3,');
    expect(status).toBe(422);
    expect(body.details).toEqual({
      total: 2,
      errors: [
        { line: 3, message: '商品コード「I-1」はすでに登録されています' },
        { line: 4, message: '「商品名」を入力してください' },
      ],
    });
    expect((await getItems()).map((i) => i.name)).toEqual(['元の名前']);
    expect(await getAuditLogs(tenant.id)).toEqual([]);
  });

  it('[A-IMP-03] 別の会社と同じコードは登録できる', async () => {
    const other = await createTenant();
    await addItem(other, { code: 'I-1', name: '別会社' });
    expect((await send(importItems, '商品コード,商品名', 'I-1,自社')).status).toBe(201);
    expect((await getItems()).map((i) => i.name)).toEqual(['自社']);
    expect((await getItems(other)).map((i) => i.name)).toEqual(['別会社']);
  });

  it('[A-IMP-04] 誤りが多くても、返すのは50件までとし、全体の数を伝える', async () => {
    const { body } = await send(importItems, '商品コード,商品名', ...Array.from({ length: 60 }, (_, i) => `I-${i},`));
    expect(body.details.total).toBe(60);
    expect(body.details.errors).toHaveLength(50);
  });

  it('[A-IMP-05] CSVとして読めないファイルと、大きすぎるファイルを拒否する', async () => {
    expect((await send(importItems, '商品コード,値段', 'I-1,1')).status).toBe(400);
    expect((await call(importItems, { file: Uint8Array.from([0x50, 0x4b, 0x00]) })).status).toBe(400);
    expect((await call(importItems, { file: 'x'.repeat(MAX_IMPORT_BYTES + 1) })).status).toBe(413);
    expect(await getItems()).toEqual([]);
  });

  it('[A-IMP-06] 上限の2,000行を、一度に登録できる', async () => {
    const rows = Array.from({ length: 2000 }, (_, i) => `I-${i},商品${i}`);
    expect((await send(importItems, '商品コード,商品名', ...rows)).body).toEqual({ count: 2000 });
    expect(await getItems()).toHaveLength(2000);
  });
});

describe('入荷予定の一括取込', () => {
  const HEADER = '入荷番号,仕入先コード,入荷予定日,備考,商品コード,数量,ロット番号,賞味期限';
  beforeEach(async () => {
    await addItem(tenant, { code: 'I-1' });
    await addPartner(tenant, { code: 'S-1', type: 'supplier' });
    loginAs(tenant.operator);
  });

  it('[A-IMP-07] 担当倉庫の入荷予定として、明細とともに登録する', async () => {
    const res = await send(importReceiving, HEADER, 'R-1,S-1,2026/6/4,急ぎ,I-1,10,L-1,2027-01-31', 'R-1,,,,I-1,5,,', 'R-2,,,,I-1,1,,');
    expect(res).toEqual({ status: 201, body: { count: 2 } });
    const rows = await sql`
      SELECT ro.order_number, ro.status, ro.warehouse_id, ro.created_by, ro.note, p.code AS supplier,
             to_char(ro.expected_date, 'YYYY-MM-DD') AS date, rol.ordered_qty, rol.received_qty,
             rol.lot_number, to_char(rol.expiry_date, 'YYYY-MM-DD') AS expiry
      FROM receiving_orders ro
      JOIN receiving_order_lines rol ON rol.receiving_order_id = ro.id
      LEFT JOIN partners p ON p.id = ro.supplier_id
      WHERE ro.warehouse_id = ${tenant.warehouseId}
      ORDER BY ro.order_number, rol.ordered_qty DESC
    `;
    const common = { status: 'pending', warehouse_id: tenant.warehouseId, created_by: tenant.operator.id, received_qty: 0 };
    const first = { ...common, order_number: 'R-1', note: '急ぎ', supplier: 'S-1', date: '2026-06-04' };
    expect([...rows]).toEqual([
      { ...first, ordered_qty: 10, lot_number: 'L-1', expiry: '2027-01-31' },
      { ...first, ordered_qty: 5, lot_number: null, expiry: null },
      { ...common, order_number: 'R-2', note: null, supplier: null, date: null, ordered_qty: 1, lot_number: null, expiry: null },
    ]);
    expect(await getAuditLogs(tenant.id)).toMatchObject([
      { action: 'import', label: 'R-1', after: { line_count: 2, total_qty: 15 } },
      { action: 'import', label: 'R-2', after: { line_count: 1, total_qty: 1 } },
    ]);
  });

  it('[A-IMP-08] 使えない商品・仕入先と、登録済みの番号を拒否し、1件も登録しない', async () => {
    const other = await createTenant();
    await addItem(other, { code: 'OTHER' });
    await addItem(tenant, { code: 'OLD', is_active: false });
    await addPartner(tenant, { code: 'C-1', type: 'customer' });
    await addReceiving(tenant, [], { order_number: 'R-9' });
    const { status, body } = await send(
      importReceiving, HEADER, 'R-1,,,,I-1,1,,', 'R-2,C-1,,,OTHER,1,,', 'R-3,,,,OLD,1,,', 'R-9,,,,I-1,1,,',
    );
    expect(status).toBe(422);
    expect(body.details.errors).toEqual([
      { line: 3, message: '仕入先コード「C-1」の有効な仕入先がありません' },
      { line: 3, message: '商品コード「OTHER」の有効な商品がありません' },
      { line: 4, message: '商品コード「OLD」の有効な商品がありません' },
      { line: 5, message: '入荷番号「R-9」はすでに登録されています' },
    ]);
    expect(await countOrders('receiving_orders', tenant)).toBe(1);
  });

  it('[A-IMP-09] 同じファイルを同時に取り込んでも、二重に登録しない', async () => {
    const run = () => send(importReceiving, HEADER, 'R-1,,,,I-1,1,,');
    const statuses = (await Promise.all([run(), run()])).map((r) => r.status);
    expect(statuses.sort()).toEqual([201, expect.any(Number)]);
    expect([409, 422]).toContain(statuses.sort()[1]);
    expect(await countOrders('receiving_orders', tenant)).toBe(1);
  });
});
