import { GET as listItems, POST as createItem } from '@/app/api/items/route';
import { PUT as updateItem } from '@/app/api/items/[id]/route';
import { POST as createLocation } from '@/app/api/locations/route';
import { PUT as updateLocation } from '@/app/api/locations/[id]/route';
import { GET as listPartners, POST as createPartner } from '@/app/api/partners/route';
import { PUT as updatePartner } from '@/app/api/partners/[id]/route';
import { POST as inspect } from '@/app/api/receiving/[id]/inspect/route';
import sql from '@/lib/db';
import { loginAs } from './helpers/auth';
import {
  addItem, addLocation, addPartner, addReceiving, addShipping, addStock, createTenant, find,
  type Tenant,
} from './helpers/data';
import { call, callAtOnce } from './helpers/request';

let tenant: Tenant;
let other: Tenant;

beforeEach(async () => {
  [tenant, other] = [await createTenant(), await createTenant()];
  loginAs(tenant.manager);
});

const codes = (body: { data: { code: string }[] }) => body.data.map((r) => r.code);

describe('商品', () => {
  const update = { name: '変更後', unit: '箱', isActive: true };

  it('[A-ITM-01] 商品を、自分の会社の商品として登録する', async () => {
    const full = await call(createItem, {
      body: {
        code: 'FULL', name: '商品A', nameKana: 'ショウヒンエー', category: '食品', unit: '箱',
        weightG: 500, barcode: '4901234567894', lotManaged: true, expiryManaged: true,
        reorderPoint: 10, reorderQty: 50, unitPrice: 1200,
      },
    });
    expect(full.status).toBe(201);
    expect(full.body).toMatchObject({
      tenant_id: tenant.id, code: 'FULL', name: '商品A', name_kana: 'ショウヒンエー',
      category: '食品', unit: '箱', weight_g: 500, barcode: '4901234567894', lot_managed: true,
      expiry_managed: true, reorder_point: 10, reorder_qty: 50, unit_price: 1200, is_active: true,
    });
    const minimum = await call(createItem, { body: { code: 'MIN', name: '商品B' } });
    expect(minimum.status).toBe(201);
    expect(minimum.body).toMatchObject({
      unit: '個', unit_price: 0, lot_managed: false, expiry_managed: false, reorder_point: null,
    });
  });

  it('[A-ITM-02] 商品コードの重複を拒否する', async () => {
    await addItem(tenant, { code: 'USED' });
    await addItem(other, { code: 'OTHER' });
    expect((await call(createItem, { body: { code: 'USED', name: '商品' } })).status).toBe(409);
    expect((await call(createItem, { body: { code: 'OTHER', name: '商品' } })).status).toBe(201);
  });

  it('[A-ITM-03] 商品の入力の誤りを拒否する', async () => {
    const invalid = [{ code: 'X' }, { code: 'X', name: '商品', unitPrice: -1 }];
    for (const body of invalid) expect((await call(createItem, { body })).status).toBe(400);
    const { id } = await addItem(tenant, { is_active: false });
    expect((await call(updateItem, { id, body: { ...update, unitPrice: -1 } })).status).toBe(400);
    expect(codes((await call(listItems)).body)).toEqual([]);
  });

  it('[A-ITM-04] 一覧は、自分の会社の有効な商品だけを返す', async () => {
    await addItem(tenant, { code: 'ACTIVE' });
    await addItem(tenant, { code: 'INACTIVE', is_active: false });
    await addItem(other);
    expect(codes((await call(listItems)).body)).toEqual(['ACTIVE']);
  });

  it('[A-ITM-05] 一覧を、検索語とカテゴリで絞り込み、ページに分ける', async () => {
    await addItem(tenant, { code: 'TEA-2', name: '紅茶', category: '飲料' });
    await addItem(tenant, { code: 'TEA-1', name: '緑茶', category: '飲料' });
    await addItem(tenant, { code: 'CUP-1', name: '茶碗', category: '食器' });
    const search = async (query: Record<string, string>) => (await call(listItems, { query })).body;
    expect(codes(await search({ q: 'tea' }))).toEqual(['TEA-1', 'TEA-2']);
    expect(codes(await search({ q: '紅' }))).toEqual(['TEA-2']);
    expect(codes(await search({ q: '茶', category: '食器' }))).toEqual(['CUP-1']);
    const page = await search({ category: '飲料', page: '2', limit: '1' });
    expect(codes(page)).toEqual(['TEA-2']);
    expect(page).toMatchObject({ total: 2, totalPages: 2 });
  });

  it('[A-ITM-10] 商品と取引先の検索で、コードか名前が完全に一致するものを先頭にする', async () => {
    for (const [add, handler] of [[addItem, listItems], [addPartner, listPartners]] as const) {
      await add(tenant, { code: 'A10', name: 'りんごジュース' });
      await add(tenant, { code: 'B1', name: 'みかん' });
      await add(tenant, { code: 'B10', name: 'りんご' });
      const search = async (q: string) => codes((await call(handler, { query: { q, limit: '2' } })).body);
      expect(await search('b1')).toEqual(['B1', 'B10']);
      expect(await search('りんご')).toEqual(['B10', 'A10']);
      expect(await search('10')).toEqual(['A10', 'B10']);
    }
  });

  it('[A-ITM-09] 商品と取引先の一覧で、条件の誤りを拒否する', async () => {
    for (const query of [{ page: '0' }, { limit: '101' }] as Record<string, string>[]) {
      expect((await call(listItems, { query })).status).toBe(400);
      expect((await call(listPartners, { query })).status).toBe(400);
    }
  });

  it('[A-ITM-06] 商品を更新し、コードは変えない', async () => {
    const { id } = await addItem(tenant, { code: 'KEEP' });
    const res = await call(updateItem, {
      id, body: { ...update, code: 'CHANGED', reorderPoint: 5, unitPrice: 300, lotManaged: true },
    });
    expect(res.status).toBe(200);
    expect(await find('items', id)).toMatchObject({
      code: 'KEEP', name: '変更後', unit: '箱', reorder_point: 5, unit_price: 300, lot_managed: true,
    });
  });

  it('[A-ITM-07] 在庫がある商品は無効にできない', async () => {
    const { id } = await addItem(tenant);
    const stock = await addStock(tenant, id, 5);
    const disable = () => call(updateItem, { id, body: { ...update, isActive: false } });
    expect((await disable()).status).toBe(422);
    expect((await find('items', id)).is_active).toBe(true);
    await sql`UPDATE inventory SET quantity = 0 WHERE id = ${stock.id}`;
    expect((await disable()).status).toBe(200);
    expect((await find('items', id)).is_active).toBe(false);
  });

  it('[A-ITM-08] 別の会社の商品と、形式の違うIDは更新できない', async () => {
    const { id, name } = await addItem(other);
    expect((await call(updateItem, { id, body: update })).status).toBe(404);
    expect((await find('items', id)).name).toBe(name);
    expect((await call(updateItem, { id: 'abc', body: update })).status).toBe(404);
  });
});

describe('取引先', () => {
  const update = { name: '変更後', type: 'both', isActive: true };

  it('[A-PTN-01] 取引先を登録し、コードの重複を拒否する', async () => {
    const body = {
      code: 'P-1', name: '仕入先A', type: 'supplier', postalCode: '100-0001', address: '東京都',
      tel: '03-0000-0000', email: 'a@example.com', contactName: '担当者',
    };
    const res = await call(createPartner, { body });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      tenant_id: tenant.id, code: 'P-1', name: '仕入先A', type: 'supplier', postal_code: '100-0001',
      address: '東京都', tel: '03-0000-0000', email: 'a@example.com', contact_name: '担当者',
    });
    expect((await call(createPartner, { body })).status).toBe(409);
  });

  it('[A-PTN-02] 取引先の入力の誤りを拒否する', async () => {
    const valid = { code: 'P-1', name: '取引先', type: 'both' };
    const invalid = [{ ...valid, type: 'unknown' }, { ...valid, email: 'not-an-email' }];
    for (const body of invalid) expect((await call(createPartner, { body })).status).toBe(400);
    const { id } = await addPartner(tenant, { is_active: false });
    expect((await call(updatePartner, { id, body: { ...update, type: 'unknown' } })).status).toBe(400);
    expect(codes((await call(listPartners)).body)).toEqual([]);
  });

  it('[A-PTN-03] 一覧の種別の絞り込みに、両方の取引先も含める', async () => {
    await addPartner(tenant, { code: 'S', type: 'supplier' });
    await addPartner(tenant, { code: 'C', type: 'customer' });
    await addPartner(tenant, { code: 'B', type: 'both' });
    await addPartner(tenant, { code: 'OFF', type: 'supplier', is_active: false });
    await addPartner(other, { code: 'X', type: 'supplier' });
    const { body } = await call(listPartners, { query: { type: 'supplier' } });
    expect(codes(body)).toEqual(['B', 'S']);
  });

  it('[A-PTN-04] 取引先を更新し、コードは変えない', async () => {
    const { id } = await addPartner(tenant, { code: 'KEEP', type: 'supplier' });
    const res = await call(updatePartner, { id, body: { ...update, code: 'CHANGED', tel: '090' } });
    expect(res.status).toBe(200);
    expect(await find('partners', id))
      .toMatchObject({ code: 'KEEP', name: '変更後', type: 'both', tel: '090' });
  });

  it('[A-PTN-05] 未完了の入荷予定・出荷指示がある取引先は無効にできない', async () => {
    const disable = (id: string) => call(updatePartner, { id, body: { ...update, isActive: false } });

    const supplier = await addPartner(tenant);
    await addReceiving(tenant, [], { supplier_id: supplier.id });
    expect((await disable(supplier.id)).status).toBe(422);

    const customer = await addPartner(tenant);
    await addShipping(tenant, [], { customer_id: customer.id });
    expect((await disable(customer.id)).status).toBe(422);
    expect((await find('partners', customer.id)).is_active).toBe(true);

    const closed = await addPartner(tenant);
    await addReceiving(tenant, [], { supplier_id: closed.id, status: 'completed' });
    await addShipping(tenant, [], { customer_id: closed.id, status: 'shipped' });
    expect((await disable(closed.id)).status).toBe(200);
    expect((await find('partners', closed.id)).is_active).toBe(false);
  });

  it('[A-PTN-06] 別の会社の取引先と、形式の違うIDは更新できない', async () => {
    const { id, name } = await addPartner(other);
    expect((await call(updatePartner, { id, body: update })).status).toBe(404);
    expect((await find('partners', id)).name).toBe(name);
    expect((await call(updatePartner, { id: 'abc', body: update })).status).toBe(404);
  });

  it('[A-PTN-07] 一覧に、配送先に入れる名前・郵便番号・住所・電話番号を含める', async () => {
    const customer = { name: '得意先A', postal_code: '530-0001', address: '大阪府', tel: '06-0000-0000' };
    await addPartner(tenant, { code: 'A', type: 'customer', ...customer });
    await addPartner(tenant, { code: 'B', type: 'customer', name: '得意先B' });
    const { body } = await call(listPartners, { query: { type: 'customer' } });
    expect(body.data).toMatchObject([
      { code: 'A', ...customer },
      { code: 'B', name: '得意先B', postal_code: null, address: null, tel: null },
    ]);
  });
});

describe('棚', () => {
  const update = { zone: 'B', locationType: 'bulk', isActive: true };

  it('[A-LCT-01] 棚を登録し、コードの重複を拒否する', async () => {
    const body = {
      code: 'A-01-02-3', zone: 'A', aisle: '01', bay: '02', level: '3',
      locationType: 'picking', capacityWeightG: 5000,
    };
    const res = await call(createLocation, { body });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      warehouse_id: tenant.warehouseId, code: 'A-01-02-3', zone: 'A', aisle: '01', bay: '02',
      level: '3', location_type: 'picking', capacity_weight_g: 5000, is_active: true,
    });
    expect((await call(createLocation, { body })).status).toBe(409);
  });

  it('[A-LCT-02] 棚の入力の誤りを拒否する', async () => {
    const valid = { code: 'A-01', zone: 'A', locationType: 'picking' };
    const invalid = [{ ...valid, code: '棚1' }, { ...valid, locationType: 'unknown' }];
    for (const body of invalid) expect((await call(createLocation, { body })).status).toBe(400);
    const { status, body } = await call(createLocation, { body: valid });
    expect(status).toBe(201);
    const wrongUpdate = { ...update, locationType: 'unknown' };
    expect((await call(updateLocation, { id: body.id, body: wrongUpdate })).status).toBe(400);
  });

  it('[A-LCT-03] 棚を更新し、コードは変えない', async () => {
    const { id } = await addLocation(tenant, 'KEEP');
    const res = await call(updateLocation, { id, body: { ...update, code: 'CHANGED' } });
    expect(res.status).toBe(200);
    expect(await find('locations', id))
      .toMatchObject({ code: 'KEEP', zone: 'B', location_type: 'bulk' });
  });

  it('[A-LCT-04] 在庫がある棚は無効にできない', async () => {
    const { id } = await addLocation(tenant);
    const stock = await addStock(tenant, (await addItem(tenant)).id, 5, { location_id: id });
    const disable = () => call(updateLocation, { id, body: { ...update, isActive: false } });
    expect((await disable()).status).toBe(422);
    expect((await find('locations', id)).is_active).toBe(true);
    await sql`UPDATE inventory SET quantity = 0 WHERE id = ${stock.id}`;
    expect((await disable()).status).toBe(200);
    expect((await find('locations', id)).is_active).toBe(false);
  });

  it('[A-LCT-06] 格納と同時に棚を無効にしても、無効な棚に在庫が残らない', async () => {
    const itemId = (await addItem(tenant)).id;
    const order = await addReceiving(tenant, [{ item_id: itemId, ordered_qty: 10 }]);
    const race = async (isStoreFirst: boolean) => {
      const { id, code } = await addLocation(tenant);
      const store = () => call(inspect, {
        id: order.id, body: { lineId: order.lineIds[0], scannedQty: 1, locationCode: code },
      });
      const disable = () => call(updateLocation, { id, body: { ...update, isActive: false } });
      return callAtOnce({ table: 'locations', id }, ...(isStoreFirst ? [store, disable] : [disable, store]));
    };
    expect(await race(true)).toEqual([200, 422]);
    expect(await race(false)).toEqual([200, 422]);
  });

  it('[A-LCT-05] 別の会社の棚と、形式の違うIDは更新できない', async () => {
    const { id } = await addLocation(other, 'A-01');
    expect((await call(updateLocation, { id, body: update })).status).toBe(404);
    expect((await find('locations', id)).zone).toBe('A');
    expect((await call(updateLocation, { id: 'abc', body: update })).status).toBe(404);
  });
});
