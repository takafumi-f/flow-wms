import { randomUUID } from 'node:crypto';
import sql from '@/lib/db';
import { GET as list, POST as create } from '@/app/api/receiving/route';
import { GET as detail, PUT as update } from '@/app/api/receiving/[id]/route';
import { POST as inspect } from '@/app/api/receiving/[id]/inspect/route';
import { getEditableReceivingOrder } from '@/lib/orders';
import { loginAs } from './helpers/auth';
import {
  addItem, addLocation, addPartner, addReceiving, countOrders, createTenant, find, getQuantities,
  type Tenant,
} from './helpers/data';
import { call, callAtOnce, muteErrorLog } from './helpers/request';

let tenant: Tenant;
let other: Tenant;
let itemId: string;

beforeEach(async () => {
  [tenant, other] = [await createTenant(), await createTenant()];
  itemId = (await addItem(tenant)).id;
  loginAs(tenant.operator);
});

const newOrder = (overrides = {}) => ({
  orderNumber: 'RCV-NEW', lines: [{ itemId, orderedQty: 10 }], ...overrides,
});
const orderNumbers = (body: { data: { order_number: string }[] }) => (
  body.data.map((o) => o.order_number)
);

describe('入荷予定の登録', () => {
  it('[A-RCV-01] 入荷予定と明細を登録する', async () => {
    const supplier = await addPartner(tenant);
    const res = await call(create, {
      body: newOrder({
        supplierId: supplier.id, expectedDate: '2026-06-30', note: '午前着',
        lines: [
          { itemId, orderedQty: 10, lotNumber: 'L1', expiryDate: '2027-01-31' },
          { itemId, orderedQty: 5 },
        ],
      }),
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      status: 'pending', warehouse_id: tenant.warehouseId, order_number: 'RCV-NEW',
      supplier_id: supplier.id, note: '午前着', created_by: tenant.operator.id,
    });

    const { body } = await call(detail, { id: res.body.id });
    expect(body.expected_date).toMatch('2026-06-30');
    expect(body.lines).toHaveLength(2);
    expect(body.lines).toContainEqual(expect.objectContaining({
      ordered_qty: 10, received_qty: 0, lot_number: 'L1',
      expiry_date: expect.stringContaining('2027-01-31'),
    }));
    expect(body.lines).toContainEqual(expect.objectContaining({ ordered_qty: 5, lot_number: null }));
  });

  it('[A-RCV-02] 入力に誤りがあれば登録しない', async () => {
    const invalid = [
      newOrder({ lines: [] }),
      newOrder({ lines: [{ itemId, orderedQty: 0 }] }),
      newOrder({ orderNumber: '' }),
    ];
    for (const body of invalid) expect((await call(create, { body })).status).toBe(400);
    expect(await countOrders('receiving_orders', tenant)).toBe(0);
  });

  it('[A-RCV-03] 同じ倉庫で伝票番号が重複したら登録しない', async () => {
    expect((await call(create, { body: newOrder() })).status).toBe(201);
    expect((await call(create, { body: newOrder() })).status).toBe(409);
    expect(await countOrders('receiving_orders', tenant)).toBe(1);
  });

  it('[A-RCV-04] 別の倉庫なら同じ伝票番号を使える', async () => {
    await addReceiving(other, [], { order_number: 'RCV-NEW' });
    expect((await call(create, { body: newOrder() })).status).toBe(201);
  });

  it('[A-RCV-05] 明細の1つでも登録に失敗したら、全体を取り消す', async () => {
    muteErrorLog();
    // 2件目は、DBに保存できる上限を超える数量
    const lines = [{ itemId, orderedQty: 1 }, { itemId, orderedQty: 2_147_483_648 }];
    const res = await call(create, { body: newOrder({ lines }) });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(await countOrders('receiving_orders', tenant)).toBe(0);
  });

  it('[A-RCV-15] 存在しない日付は受け付けない', async () => {
    const invalid = [
      newOrder({ expectedDate: '2026-02-31' }),
      newOrder({ lines: [{ itemId, orderedQty: 1, expiryDate: '2026-02-31' }] }),
    ];
    for (const body of invalid) expect((await call(create, { body })).status).toBe(400);
    expect(await countOrders('receiving_orders', tenant)).toBe(0);
    for (const key of ['dateFrom', 'dateTo']) {
      expect((await call(list, { query: { [key]: '2026-02-31' } })).status).toBe(400);
    }
    expect((await call(create, { body: newOrder({ expectedDate: '2028-02-29' }) })).status).toBe(201);
  });

  it('[A-RCV-16] 別の会社の商品・取引先は登録できない', async () => {
    const foreignItem = { itemId: (await addItem(other)).id, orderedQty: 1 };
    const invalid = [
      newOrder({ lines: [foreignItem] }),
      newOrder({ lines: [{ itemId, orderedQty: 1 }, foreignItem] }),
      newOrder({ lines: [{ itemId: randomUUID(), orderedQty: 1 }] }),
      newOrder({ supplierId: (await addPartner(other)).id }),
    ];
    for (const body of invalid) expect((await call(create, { body })).status).toBe(422);
    expect(await countOrders('receiving_orders', tenant)).toBe(0);
  });
});

describe('入荷予定の一覧', () => {
  it('[A-RCV-06] 一覧は、担当倉庫の分だけを新しい順に返す', async () => {
    const supplier = await addPartner(tenant, { name: '仕入先A' });
    await addReceiving(tenant, [], {
      order_number: 'OLD', created_at: '2026-06-01T00:00:00Z', supplier_id: supplier.id,
    });
    await addReceiving(tenant, [], { order_number: 'NEW', created_at: '2026-06-02T00:00:00Z' });
    await addReceiving(other, []);

    const { status, body } = await call(list);
    expect(status).toBe(200);
    expect(orderNumbers(body)).toEqual(['NEW', 'OLD']);
    expect(body.data[1].supplier_name).toBe('仕入先A');
    expect(body.total).toBe(2);
  });

  it('[A-RCV-07] 一覧を、状態と入荷予定日で絞り込む', async () => {
    await addReceiving(tenant, [], { order_number: 'P-0630', expected_date: '2026-06-30' });
    await addReceiving(tenant, [], { order_number: 'P-0701', expected_date: '2026-07-01' });
    await addReceiving(tenant, [], {
      order_number: 'C-0702', expected_date: '2026-07-02', status: 'completed',
    });

    const search = async (query: Record<string, string>) => (
      orderNumbers((await call(list, { query })).body).sort()
    );
    expect(await search({ status: 'completed' })).toEqual(['C-0702']);
    expect(await search({ dateFrom: '2026-07-01' })).toEqual(['C-0702', 'P-0701']);
    expect(await search({ dateTo: '2026-07-01' })).toEqual(['P-0630', 'P-0701']);
    expect(await search({ status: 'pending', dateFrom: '2026-07-01' })).toEqual(['P-0701']);
  });

  it('[A-RCV-08] 一覧を、ページごとに分けて返す', async () => {
    for (const day of ['01', '02', '03']) {
      await addReceiving(tenant, [], { order_number: day, created_at: `2026-06-${day}T00:00:00Z` });
    }
    const { body } = await call(list, { query: { page: '2', limit: '2' } });
    expect(orderNumbers(body)).toEqual(['01']);
    expect(body).toMatchObject({ total: 3, page: 2, limit: 2, totalPages: 2 });
  });

  it('[A-RCV-09] 一覧の条件に誤りがあれば拒否する', async () => {
    const invalid: Record<string, string>[] = [{ status: 'unknown' }, { page: '0' }, { limit: '101' }];
    for (const query of invalid) expect((await call(list, { query })).status).toBe(400);
  });
});

describe('入荷予定の詳細と更新', () => {
  const statusOf = async (id: string) => (await find('receiving_orders', id)).status;

  it('[A-RCV-10] 詳細は、明細を登録順に、商品名を含めて返す', async () => {
    const item = await addItem(tenant, { code: 'ITM-B', name: '商品B' });
    const { id } = await addReceiving(tenant, [
      { item_id: item.id, ordered_qty: 5, created_at: '2026-06-02T00:00:00Z' },
      { item_id: itemId, ordered_qty: 10, created_at: '2026-06-01T00:00:00Z' },
    ]);
    const { status, body } = await call(detail, { id });
    expect(status).toBe(200);
    expect(body.lines).toHaveLength(2);
    expect(body.lines[1]).toMatchObject({ item_code: 'ITM-B', item_name: '商品B', ordered_qty: 5 });
  });

  it('[A-RCV-11] 別の会社の入荷予定は、見ることも変えることもできない', async () => {
    const { id } = await addReceiving(other, []);
    expect((await call(detail, { id })).status).toBe(404);
    expect((await call(update, { id, body: { status: 'cancelled' } })).status).toBe(404);
    expect(await statusOf(id)).toBe('pending');
  });

  it('[A-RCV-12] 備考の変更とキャンセルができる', async () => {
    const { id } = await addReceiving(tenant, []);
    expect((await call(update, { id, body: { note: '延期' } })).body)
      .toMatchObject({ note: '延期', status: 'pending' });
    const res = await call(update, { id, body: { status: 'cancelled' } });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ note: '延期', status: 'cancelled' });
  });

  it('[A-RCV-18] 更新する内容がなければ拒否する', async () => {
    const { id } = await addReceiving(tenant, []);
    expect((await call(update, { id })).status).toBe(400);
  });

  it('[A-RCV-13] 更新のAPIでは、キャンセル以外の状態に変更できない', async () => {
    const { id } = await addReceiving(tenant, []);
    for (const status of ['pending', 'in_progress', 'completed']) {
      expect((await call(update, { id, body: { status } })).status).toBe(400);
    }
    expect(await statusOf(id)).toBe('pending');
  });

  it('[A-RCV-14] 入荷完了・キャンセル済みの入荷予定は、更新できない', async () => {
    for (const status of ['completed', 'cancelled']) {
      const { id } = await addReceiving(tenant, [], { status });
      for (const body of [{ status: 'cancelled' }, { note: '変更' }]) {
        expect((await call(update, { id, body })).status).toBe(422);
      }
      expect(await find('receiving_orders', id)).toMatchObject({ status, note: null });
    }
  });

  it('[A-RCV-20] 1点でも検品した入荷予定は、キャンセルできない', async () => {
    const { id } = await addReceiving(tenant, [
      { item_id: itemId, ordered_qty: 10 }, { item_id: itemId, ordered_qty: 5, received_qty: 1 },
    ], { status: 'in_progress' });
    expect((await call(update, { id, body: { status: 'cancelled' } })).status).toBe(422);
    expect(await statusOf(id)).toBe('in_progress');
    expect((await call(update, { id, body: { note: '残りは明日' } })).body)
      .toMatchObject({ status: 'in_progress', note: '残りは明日' });
  });

  it('[A-RCV-19] 検品と同時にキャンセルしても、先に処理した方だけを受け付ける', async () => {
    await addLocation(tenant, 'A-01');
    const race = async (isInspectFirst: boolean) => {
      const { id, lineIds: [lineId] } = await addReceiving(tenant, [
        { item_id: itemId, ordered_qty: 10 },
      ]);
      const operations = [
        () => call(inspect, { id, body: { lineId, scannedQty: 4, locationCode: 'A-01' } }),
        () => call(update, { id, body: { status: 'cancelled' } }),
      ];
      if (!isInspectFirst) operations.reverse();
      const statuses = await callAtOnce({ table: 'receiving_orders', id }, ...operations);
      return [statuses, await statusOf(id), await getQuantities(tenant)];
    };
    expect(await race(false)).toEqual([[200, 409], 'cancelled', []]);
    expect(await race(true)).toEqual([[200, 422], 'in_progress', [4]]);
  });

  it('[A-RCV-17] 形式の違うIDは、見つからないものとして扱う', async () => {
    expect((await call(detail, { id: 'abc' })).status).toBe(404);
    expect((await call(update, { id: 'abc', body: { note: 'x' } })).status).toBe(404);
  });
});

describe('入荷予定の修正', () => {
  // 明細を、画面に表示する順に返す
  const linesOf = async (id: string) => [...await sql`
    SELECT item_id AS "itemId", ordered_qty AS qty, received_qty AS received, lot_number AS lot,
           to_char(expiry_date, 'YYYY-MM-DD') AS expiry
    FROM receiving_order_lines WHERE receiving_order_id = ${id} ORDER BY created_at
  `];
  const dateOf = async (id: string) => (
    await sql`SELECT to_char(expected_date, 'YYYY-MM-DD') AS day FROM receiving_orders WHERE id = ${id}`
  )[0].day;

  it('[A-RCV-21] 検品を始める前なら、内容と明細を修正できる', async () => {
    const [before, after] = [await addPartner(tenant), await addPartner(tenant)];
    const added = await addItem(tenant);
    const { id } = await addReceiving(tenant, [
      { item_id: itemId, ordered_qty: 10, lot_number: 'L1' }, { item_id: itemId, ordered_qty: 5 },
    ], { supplier_id: before.id, expected_date: '2026-06-30', note: '午前着' });
    const untouched = await addReceiving(tenant, [{ item_id: itemId, ordered_qty: 7 }]);

    const res = await call(update, {
      id,
      body: {
        orderNumber: 'RCV-FIXED', supplierId: after.id, expectedDate: '2026-07-01', note: '午後着',
        lines: [
          { itemId, orderedQty: 12, lotNumber: 'L2', expiryDate: '2027-01-31' },
          { itemId: added.id, orderedQty: 3 },
        ],
      },
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id, order_number: 'RCV-FIXED', supplier_id: after.id, note: '午後着', status: 'pending',
    });
    expect(await dateOf(id)).toBe('2026-07-01');
    expect(await linesOf(id)).toEqual([
      { itemId, qty: 12, received: 0, lot: 'L2', expiry: '2027-01-31' },
      { itemId: added.id, qty: 3, received: 0, lot: null, expiry: null },
    ]);
    expect(await linesOf(untouched.id)).toHaveLength(1);
  });

  it('[A-RCV-22] 修正で省略した項目は残し、空を指定した項目は消す', async () => {
    const supplier = await addPartner(tenant);
    const { id } = await addReceiving(tenant, [{ item_id: itemId, ordered_qty: 10 }], {
      supplier_id: supplier.id, expected_date: '2026-06-30', note: '午前着',
    });
    expect((await call(update, { id, body: newOrder() })).status).toBe(200);
    expect(await find('receiving_orders', id)).toMatchObject({ supplier_id: supplier.id, note: '午前着' });
    expect(await dateOf(id)).toBe('2026-06-30');

    const body = newOrder({ supplierId: null, expectedDate: null, note: null });
    expect((await call(update, { id, body })).status).toBe(200);
    expect(await find('receiving_orders', id))
      .toMatchObject({ supplier_id: null, expected_date: null, note: null });
  });

  it('[A-RCV-23] 検品を始めた後と、完了・キャンセル済みの入荷予定は、内容を修正できない', async () => {
    for (const status of ['in_progress', 'completed', 'cancelled']) {
      const { id } = await addReceiving(tenant, [
        { item_id: itemId, ordered_qty: 5, received_qty: 1 },
      ], { status, order_number: status });
      expect((await call(update, { id, body: newOrder() })).status).toBe(422);
      expect(await find('receiving_orders', id)).toMatchObject({ status, order_number: status });
      expect(await linesOf(id)).toMatchObject([{ qty: 5, received: 1 }]);
    }
  });

  it('[A-RCV-24] 修正の内容に誤りがあれば、元の内容のまま残す', async () => {
    muteErrorLog();
    await addReceiving(tenant, [], { order_number: 'RCV-USED' });
    const { id } = await addReceiving(tenant, [{ item_id: itemId, ordered_qty: 5 }], {
      order_number: 'RCV-OLD',
    });
    const cases: [number, unknown][] = [
      [400, newOrder({ lines: [] })],
      [400, { orderNumber: 'RCV-NEW' }],
      [400, { lines: [{ itemId, orderedQty: 1 }] }],
      [400, newOrder({ lines: [{ itemId, orderedQty: 0 }] })],
      [400, newOrder({ status: 'cancelled' })],
      [409, newOrder({ orderNumber: 'RCV-USED' })],
      [422, newOrder({ lines: [{ itemId: (await addItem(other)).id, orderedQty: 1 }] })],
      [422, newOrder({ supplierId: (await addPartner(other)).id })],
      // 2件目は、DBに保存できる上限を超える数量
      [500, newOrder({ lines: [{ itemId, orderedQty: 1 }, { itemId, orderedQty: 2_147_483_648 }] })],
    ];
    for (const [status, body] of cases) {
      expect([(await call(update, { id, body })).status, body]).toEqual([status, body]);
    }
    expect(await find('receiving_orders', id)).toMatchObject({ order_number: 'RCV-OLD', status: 'pending' });
    expect(await linesOf(id)).toMatchObject([{ qty: 5 }]);
  });

  it('[A-RCV-25] 検品と同時に修正しても、先に処理した方だけを受け付ける', async () => {
    await addLocation(tenant, 'A-01');
    const race = async (orderNumber: string, isInspectFirst: boolean) => {
      const { id, lineIds: [lineId] } = await addReceiving(tenant, [
        { item_id: itemId, ordered_qty: 10 },
      ]);
      const operations = [
        () => call(inspect, { id, body: { lineId, scannedQty: 4, locationCode: 'A-01' } }),
        () => call(update, {
          id, body: newOrder({ orderNumber, lines: [{ itemId, orderedQty: 3 }] }),
        }),
      ];
      if (!isInspectFirst) operations.reverse();
      const statuses = await callAtOnce({ table: 'receiving_orders', id }, ...operations);
      const [{ qty, received }] = await linesOf(id);
      return [statuses, qty, received, await getQuantities(tenant)];
    };
    expect(await race('RCV-1', false)).toEqual([[200, 404], 3, 0, []]);
    expect(await race('RCV-2', true)).toEqual([[200, 422], 10, 4, [4]]);
  });

  it('[A-RCV-26] 登録した明細を、入力した順に返す', async () => {
    const lines = [5, 3, 9, 1, 7].map((orderedQty) => ({ itemId, orderedQty }));
    const { body: { id } } = await call(create, { body: newOrder({ lines }) });
    const { body } = await call(detail, { id });
    expect(body.lines.map((l: { ordered_qty: number }) => l.ordered_qty)).toEqual([5, 3, 9, 1, 7]);
  });

  it('[A-RCV-27] 修正画面に、登録済みの内容をすべて表示する', async () => {
    const supplier = await addPartner(tenant, { code: 'SUP-1', name: '仕入先A' });
    const inactive = await addItem(tenant, { code: 'OLD', name: '販売終了', is_active: false });
    const item = await find('items', itemId);
    const content = {
      orderNumber: 'RCV-NEW', expectedDate: '2026-06-30', note: '午前着',
    };
    const { body: { id } } = await call(create, {
      body: {
        ...content, supplierId: supplier.id,
        lines: [
          { itemId: inactive.id, orderedQty: 5, lotNumber: 'L1', expiryDate: '2027-01-31' },
          { itemId, orderedQty: 3 },
        ],
      },
    });
    expect(await getEditableReceivingOrder(id, tenant.warehouseId)).toEqual({
      ...content, id, status: 'pending',
      supplier: { id: supplier.id, code: 'SUP-1', name: '仕入先A' },
      lines: [
        {
          item: { id: inactive.id, code: 'OLD', name: '販売終了' },
          orderedQty: 5, lotNumber: 'L1', expiryDate: '2027-01-31',
        },
        { item: { id: itemId, code: item.code, name: item.name }, orderedQty: 3, lotNumber: null, expiryDate: null },
      ],
    });
    expect(await getEditableReceivingOrder(id, other.warehouseId)).toBeNull();
    expect(await getEditableReceivingOrder('abc', tenant.warehouseId)).toBeNull();
  });
});
