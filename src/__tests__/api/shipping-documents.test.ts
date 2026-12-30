import { GET as deliveryNote } from '@/app/api/shipping/[id]/delivery-note/route';
import { POST as pick } from '@/app/api/shipping/[id]/picking/route';
import { GET as pickingList } from '@/app/api/shipping/[id]/picking-list/route';
import sql from '@/lib/db';
import { getDeliveryNote, getPickingList } from '@/lib/shipping-documents';
import { loginAs } from './helpers/auth';
import {
  addItem, addLocation, addPartner, addShipping, addStock, createTenant, type Tenant,
} from './helpers/data';
import { call, callRaw, freezeTime, type Handler } from './helpers/request';

let tenant: Tenant;
let itemId: string;

beforeEach(async () => {
  tenant = await createTenant();
  itemId = (await addItem(tenant, { code: 'I-1', name: '商品1' })).id;
  loginAs(tenant.operator);
});

const stockAt = async (code: string, quantity: number, overrides = {}) => (
  addStock(tenant, itemId, quantity, { location_id: (await addLocation(tenant, code)).id, ...overrides })
);
const statusOf = async (handler: Handler, id: string) => (await callRaw(handler, { id })).status;

it('[A-DOC-01] 出荷の状態に合わせて、印刷できる帳票を分ける', async () => {
  const cases = { pending: [200, 422], picking: [200, 422], packed: [422, 200], shipped: [422, 200], cancelled: [422, 422] };
  for (const [status, expected] of Object.entries(cases)) {
    const { id } = await addShipping(tenant, [{ item_id: itemId, ordered_qty: 1 }], { status });
    expect([await statusOf(pickingList, id), await statusOf(deliveryNote, id)]).toEqual(expected);
  }
});

it('[A-DOC-02] 番号をファイル名にした、PDFを返す', async () => {
  const { id } = await addShipping(tenant, [], { order_number: '注文/1"\n2' });
  const res = await callRaw(pickingList, { id });
  expect(res.headers.get('content-type')).toBe('application/pdf');
  expect(res.headers.get('content-disposition'))
    .toBe(`inline; filename*=UTF-8''${encodeURIComponent('ピッキングリスト_注文/1"\n2.pdf')}`);
  const body = Buffer.from(await res.arrayBuffer()).toString('latin1');
  expect(body.startsWith('%PDF-')).toBe(true);
  expect(body.trimEnd().endsWith('%%EOF')).toBe(true);
});

it('[A-DOC-03] 別の倉庫の出荷指示と、形式の違うIDは印刷できない', async () => {
  const other = await createTenant();
  const { id } = await addShipping(other, [], { status: 'shipped' });
  for (const target of [id, 'abc']) {
    expect(await statusOf(pickingList, target)).toBe(404);
    expect(await statusOf(deliveryNote, target)).toBe(404);
  }
});

it('[A-DOC-04] ピッキングリストは、残りの数を、期限の近い在庫から選んで棚の順に並べる', async () => {
  freezeTime('2026-06-30T15:00:00Z'); // 日本時間の7月1日
  await stockAt('D-01', 50, { expiry_date: '2026-06-30' }); // 期限切れ
  await stockAt('C-01', 4, { expiry_date: '2026-07-01', lot_number: 'L-C' });
  await stockAt('B-01', 10, { expiry_date: '2026-08-01', reserved_qty: 7 });
  await stockAt('A-01', 10, { expiry_date: '2026-09-01' });
  const other = await createTenant();
  await addStock(other, itemId, 99, { expiry_date: '2026-07-01' });
  const { id } = await addShipping(tenant, [{ item_id: itemId, ordered_qty: 12, picked_qty: 3 }], { status: 'picking' });

  const { rows } = await getPickingList(id, tenant.warehouseId);
  expect(rows.map((r) => [r.locationCode, r.quantity, r.lotNumber, r.expiryDate])).toEqual([
    ['A-01', 2, null, '2026-09-01'], ['B-01', 3, null, '2026-08-01'], ['C-01', 4, 'L-C', '2026-07-01'],
  ]);
  expect(rows[0]).toMatchObject({ itemCode: 'I-1', itemName: '商品1', unit: '個' });
});

it('[A-DOC-05] 納品書は、実際にピッキングした数を、ロットと期限ごとに載せる', async () => {
  const lots = [
    await stockAt('A-01', 3, { lot_number: 'L-2', expiry_date: '2099-02-01' }),
    await stockAt('B-01', 9, { lot_number: 'L-1', expiry_date: '2099-01-01' }),
    await stockAt('C-01', 9, { lot_number: 'L-1', expiry_date: '2099-01-01' }),
  ];
  const { id, lineIds } = await addShipping(tenant, [{ item_id: itemId, ordered_qty: 8 }]);
  for (const [stock, pickedQty] of [[lots[0], 3], [lots[1], 1], [lots[2], 4]] as const) {
    expect((await call(pick, { id, body: { lineId: lineIds[0], pickedQty, inventoryId: stock.id } })).status).toBe(200);
  }
  const { rows } = await getDeliveryNote(id, tenant.warehouseId);
  expect(rows.map((r) => [r.lotNumber, r.expiryDate, r.quantity])).toEqual([
    ['L-1', '2099-01-01', 5], ['L-2', '2099-02-01', 3],
  ]);
});

it('[A-DOC-06] 在庫履歴がない出荷の納品書には、明細の数だけを載せる', async () => {
  const { id } = await addShipping(tenant, [
    { item_id: itemId, ordered_qty: 5, picked_qty: 5 }, { item_id: itemId, ordered_qty: 2, picked_qty: 2 },
  ], { status: 'shipped' });
  const { rows } = await getDeliveryNote(id, tenant.warehouseId);
  expect(rows).toEqual([
    { itemCode: 'I-1', itemName: '商品1', unit: '個', lotNumber: null, expiryDate: null, quantity: 7 },
  ]);
});

it('[A-DOC-07] 納品日は日本時間の出荷日とし、届け先がなければ顧客の名前にする', async () => {
  const customer = await addPartner(tenant, { name: '顧客A' });
  const shipped = await addShipping(tenant, [], {
    status: 'shipped', shipped_at: '2026-06-30T15:00:00Z', customer_id: customer.id, ship_to_name: '',
  });
  const note = await getDeliveryNote(shipped.id, tenant.warehouseId);
  expect(note).toMatchObject({
    deliveryDate: '2026-07-01', recipient: '顧客A', sender: { company: 'テスト会社', warehouse: 'テスト倉庫' },
  });

  freezeTime('2026-08-01T00:00:00Z');
  const packed = await addShipping(tenant, [], { status: 'packed', customer_id: customer.id, ship_to_name: '届け先B' });
  expect(await getDeliveryNote(packed.id, tenant.warehouseId))
    .toMatchObject({ deliveryDate: '2026-08-01', recipient: '届け先B' });
});

it('[A-DOC-08] 明細が多く複数ページになっても、5秒以内に作れる', async () => {
  const items = await sql`
    INSERT INTO items (tenant_id, code, name)
    SELECT ${tenant.id}, 'M-' || n, '名前の長い商品を複数の行に折り返して印刷する ' || n FROM generate_series(1, 200) n
    RETURNING id
  `;
  const { id } = await addShipping(tenant, items.map((i) => ({ item_id: i.id, ordered_qty: 1, picked_qty: 1 })), { status: 'packed' });
  const startedAt = performance.now();
  const body = Buffer.from(await (await callRaw(deliveryNote, { id })).arrayBuffer()).toString('latin1');
  expect(performance.now() - startedAt).toBeLessThan(5000);
  expect(body.match(/\/Type \/Page\b/g)!.length).toBeGreaterThan(5);
});
