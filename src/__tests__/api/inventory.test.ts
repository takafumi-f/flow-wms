import { GET as list } from '@/app/api/inventory/route';
import { GET as availability } from '@/app/api/inventory/availability/route';
import { GET as search } from '@/app/api/inventory/detail/route';
import { GET as lots } from '@/app/api/inventory/lots/route';
import type { InventoryDetail } from '@/types';
import { loginAs } from './helpers/auth';
import {
  addItem, addLocation, addShipping, addStock, addWarehouse, createTenant, type Tenant,
} from './helpers/data';
import { call, freezeTime } from './helpers/request';

let tenant: Tenant;
let other: Tenant;

beforeEach(async () => {
  [tenant, other] = [await createTenant(), await createTenant()];
  loginAs(tenant.viewer);
});

describe('商品ごとの在庫一覧', () => {
  const codes = async (query: Record<string, string> = {}) => (
    (await call(list, { query })).body.data.map((r: { item_code: string }) => r.item_code)
  );

  it('[A-INV-01] 商品ごとに、在庫数・引当数・有効在庫・棚の数を合計する', async () => {
    const item = await addItem(tenant);
    await addStock(tenant, item.id, 30, { reserved_qty: 5 });
    await addStock(tenant, item.id, 20);
    const { status, body } = await call(list);
    expect(status).toBe(200);
    expect(body.data).toEqual([expect.objectContaining({
      item_code: item.code, totalQty: 50, reservedQty: 5, availableQty: 45, locationCount: 2,
    })]);
  });

  it('[A-INV-02] 担当倉庫の在庫だけを返す', async () => {
    const item = await addItem(tenant);
    await addStock(tenant, item.id, 10);
    const secondWarehouse = { ...tenant, warehouseId: (await addWarehouse(tenant.id)).id };
    await addStock(secondWarehouse, item.id, 100);
    await addStock(other, (await addItem(other)).id, 100);
    const { body } = await call(list);
    expect(body.data).toEqual([expect.objectContaining({ item_code: item.code, totalQty: 10 })]);
  });

  describe('低在庫', () => {
    beforeEach(async () => {
      const reorderPoints = { SAME: 10, ABOVE: 9, NONE: null };
      for (const [code, reorder_point] of Object.entries(reorderPoints)) {
        await addStock(tenant, (await addItem(tenant, { code, reorder_point })).id, 10);
      }
    });

    it('[A-INV-03] 発注点以下の商品に低在庫の印を付け、低在庫だけに絞り込める', async () => {
      const { body } = await call(list);
      expect(body.data.map((r: { item_code: string; isLowStock: boolean }) => [r.item_code, r.isLowStock]))
        .toEqual([['ABOVE', false], ['NONE', false], ['SAME', true]]);
      expect(await codes({ lowStockOnly: 'true' })).toEqual(['SAME']);
    });

    it('[A-INV-07] lowStockOnly=false なら絞り込まない', async () => {
      expect(await codes({ lowStockOnly: 'false' })).toEqual(['ABOVE', 'NONE', 'SAME']);
    });
  });

  it('[A-INV-04] 商品コードと棚コードで絞り込む', async () => {
    const add = async (code: string, location: string) => addStock(
      tenant, (await addItem(tenant, { code })).id, 1,
      { location_id: (await addLocation(tenant, location)).id },
    );
    await add('ABC-1', 'A-01');
    await add('XYZ-1', 'B-01');
    expect(await codes({ itemCode: 'abc' })).toEqual(['ABC-1']);
    expect(await codes({ locationCode: 'B-' })).toEqual(['XYZ-1']);
    expect(await codes({ itemCode: 'abc', locationCode: 'B-' })).toEqual([]);
  });

  it('[A-INV-05] ページごとに分けて返す', async () => {
    for (const code of ['P1', 'P2', 'P3']) {
      await addStock(tenant, (await addItem(tenant, { code })).id, 1);
    }
    const { body } = await call(list, { query: { page: '2', limit: '2' } });
    expect(body.data.map((r: { item_code: string }) => r.item_code)).toEqual(['P3']);
    expect(body).toMatchObject({ total: 3, totalPages: 2 });
  });

  it('[A-INV-06] 条件に誤りがあれば拒否する', async () => {
    const invalid: Record<string, string>[] = [{ page: '0' }, { limit: '101' }, { lowStockOnly: 'x' }];
    for (const query of invalid) {
      expect((await call(list, { query })).status).toBe(400);
    }
  });
});

describe('棚単位の在庫検索', () => {
  const find = async (q: string) => (
    (await call(search, { query: { q } })).body.map((r: { itemCode: string }) => r.itemCode).sort()
  );

  it('[A-IDT-01] 棚コードとバーコードは、完全に一致するものを探す', async () => {
    const item = await addItem(tenant, { code: 'ITM', name: '商品', barcode: '4901234567894' });
    const location = await addLocation(tenant, 'Z-01');
    await addStock(tenant, item.id, 10, {
      location_id: location.id, reserved_qty: 3, lot_number: 'L1', expiry_date: '2027-01-31',
    });
    expect((await call(search, { query: { q: 'Z-01' } })).body).toEqual([expect.objectContaining({
      itemCode: 'ITM', locationCode: 'Z-01', availableQty: 7, lotNumber: 'L1', expiryDate: '2027-01-31',
    })]);
    expect(await find('4901234567894')).toEqual(['ITM']);
    expect(await find('Z-0')).toEqual([]);
    expect(await find('490123456789')).toEqual([]);
  });

  it('[A-IDT-02] 商品コードと商品名は、一部が一致するものを探す', async () => {
    await addStock(tenant, (await addItem(tenant, { code: 'ABC-1', name: 'りんごジュース' })).id, 1);
    await addStock(tenant, (await addItem(tenant, { code: 'XYZ-1', name: 'お茶' })).id, 1);
    expect(await find('bc-')).toEqual(['ABC-1']);
    expect(await find('ジュース')).toEqual(['ABC-1']);
  });

  it('[A-IDT-03] 検索語の記号を、文字そのものとして探す', async () => {
    for (const code of ['A%B', 'A_B', 'AXB']) {
      await addStock(tenant, (await addItem(tenant, { code, name: '商品' })).id, 1);
    }
    expect(await find('%')).toEqual(['A%B']);
    expect(await find('A_B')).toEqual(['A_B']);
  });

  it('[A-IDT-04] 有効在庫のないものと、別の倉庫の在庫を含めない', async () => {
    const item = await addItem(tenant, { code: 'SAME' });
    await addStock(tenant, item.id, 5, { reserved_qty: 5 });
    await addStock(other, (await addItem(other, { code: 'SAME' })).id, 5);
    expect(await find('SAME')).toEqual([]);
    await addStock(tenant, item.id, 5);
    expect(await find('SAME')).toEqual(['SAME']);
  });

  it('[A-IDT-06] 結果を、棚コード、商品コード、期限の順に返す', async () => {
    const [b, a] = [await addItem(tenant, { code: 'X-B' }), await addItem(tenant, { code: 'X-A' })];
    const [shelf2, shelf1] = [await addLocation(tenant, 'S-2'), await addLocation(tenant, 'S-1')];
    await addStock(tenant, a.id, 1, { location_id: shelf2.id });
    await addStock(tenant, b.id, 1, { location_id: shelf1.id });
    await addStock(tenant, a.id, 1, { location_id: shelf1.id });
    await addStock(tenant, a.id, 1, { location_id: shelf1.id, expiry_date: '2027-02-01' });
    await addStock(tenant, a.id, 1, { location_id: shelf1.id, expiry_date: '2027-01-01' });
    const { body } = await call(search, { query: { q: 'X-' } });
    expect(body.map((r: InventoryDetail) => [r.locationCode, r.itemCode, r.expiryDate])).toEqual([
      ['S-1', 'X-A', '2027-01-01'],
      ['S-1', 'X-A', '2027-02-01'],
      ['S-1', 'X-A', null],
      ['S-1', 'X-B', null],
      ['S-2', 'X-A', null],
    ]);
  });

  it('[A-IDT-05] 検索語がなければ拒否する', async () => {
    expect((await call(search)).status).toBe(400);
    expect((await call(search, { query: { q: ' ' } })).status).toBe(400);
  });
});

describe('ロット一覧', () => {
  it('[A-ILT-01] ロットかシリアル番号のある在庫を、期限の近い順に返す', async () => {
    const item = await addItem(tenant);
    await addStock(tenant, item.id, 5, { serial_number: 'S1', expiry_date: '2027-02-01' });
    await addStock(tenant, item.id, 5, { lot_number: 'L1', expiry_date: '2027-01-01', reserved_qty: 2 });
    await addStock(tenant, item.id, 5, { expiry_date: '2026-12-01' });
    await addStock(other, (await addItem(other)).id, 5, { lot_number: 'L9' });

    const { status, body } = await call(lots);
    expect(status).toBe(200);
    expect(body).toEqual([
      expect.objectContaining({ lot_number: 'L1', available_qty: 3, item_code: item.code }),
      expect.objectContaining({ serial_number: 'S1', available_qty: 5 }),
    ]);
  });

  it('[A-ILT-02] 商品で絞り込む', async () => {
    const item = await addItem(tenant);
    await addStock(tenant, item.id, 1, { lot_number: 'L1' });
    await addStock(tenant, (await addItem(tenant)).id, 1, { lot_number: 'L2' });
    const { body } = await call(lots, { query: { itemId: item.id } });
    expect(body.map((r: { lot_number: string }) => r.lot_number)).toEqual(['L1']);
  });
});

describe('出荷できる数', () => {
  beforeEach(() => loginAs(tenant.operator));
  const get = (itemIds: string[], query = {}) => (
    call(availability, { query: { itemIds: itemIds.join(','), ...query } })
  );

  it('[A-AVL-01] 商品ごとに、出荷に使える在庫を合計する', async () => {
    freezeTime('2026-06-24T15:30:00Z'); // 日本時間では 6/25
    const [item, empty] = [await addItem(tenant), await addItem(tenant)];
    await addStock(tenant, item.id, 30, { reserved_qty: 5 });
    await addStock(tenant, item.id, 20, { expiry_date: '2026-06-25' });
    await addStock(tenant, item.id, 100, { expiry_date: '2026-06-24' });
    const second = { ...tenant, warehouseId: (await addWarehouse(tenant.id)).id };
    await addStock(second, item.id, 100);

    const { status, body } = await get([item.id, empty.id]);
    expect(status).toBe(200);
    expect(body).toHaveLength(2);
    expect(body).toContainEqual({ itemId: item.id, stockQty: 45, plannedQty: 0 });
    expect(body).toContainEqual({ itemId: empty.id, stockQty: 0, plannedQty: 0 });
  });

  it('[A-AVL-02] ほかの出荷指示の、まだピッキングしていない数を合計する', async () => {
    const [item, another] = [await addItem(tenant), await addItem(tenant)];
    const add = (t: Tenant, status: string, ordered_qty: number, picked_qty = 0) => (
      addShipping(t, [{ item_id: item.id, ordered_qty, picked_qty }], { status })
    );
    const { id: editing } = await add(tenant, 'pending', 3);
    await addShipping(tenant, [
      { item_id: item.id, ordered_qty: 10 }, { item_id: item.id, ordered_qty: 20 },
      { item_id: another.id, ordered_qty: 500 },
    ]);
    await add(tenant, 'picking', 100, 40);
    await add(tenant, 'shipped', 1000);
    await add(tenant, 'cancelled', 1000);
    await add({ ...tenant, warehouseId: (await addWarehouse(tenant.id)).id }, 'pending', 1000);

    expect((await get([item.id])).body).toEqual([{ itemId: item.id, stockQty: 0, plannedQty: 93 }]);
    expect((await get([item.id], { orderId: editing })).body)
      .toEqual([{ itemId: item.id, stockQty: 0, plannedQty: 90 }]);
  });

  it('[A-AVL-03] 別の会社の商品は返さない', async () => {
    const item = await addItem(other);
    await addStock(other, item.id, 10);
    expect(await get([item.id])).toEqual({ status: 200, body: [] });
  });

  it('[A-AVL-04] 条件に誤りがあれば拒否する', async () => {
    const { id } = await addItem(tenant);
    expect((await call(availability)).status).toBe(400);
    expect((await get([])).status).toBe(400);
    expect((await get([id, 'abc'])).status).toBe(400);
    expect((await get([id], { orderId: 'abc' })).status).toBe(400);
    expect((await get(Array(101).fill(id))).status).toBe(400);
    expect((await get(Array(100).fill(id))).status).toBe(200);
  });
});
