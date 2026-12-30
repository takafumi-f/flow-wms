import { POST as move } from '@/app/api/inventory/move/route';
import { POST as create } from '@/app/api/stocktakes/route';
import { POST as cancel } from '@/app/api/stocktakes/[id]/cancel/route';
import { POST as complete } from '@/app/api/stocktakes/[id]/complete/route';
import { POST as count } from '@/app/api/stocktakes/[id]/count/route';
import sql from '@/lib/db';
import { getStocktake, getStocktakes } from '@/lib/stocktake';
import { loginAs } from './helpers/auth';
import {
  addItem, addLocation, addStock, createTenant, getHistory, getQuantities, getStock, type Tenant,
} from './helpers/data';
import { call, callAtOnce } from './helpers/request';

let tenant: Tenant;
let itemId: string;
let locationId: string;

beforeEach(async () => {
  tenant = await createTenant();
  itemId = (await addItem(tenant)).id;
  locationId = (await addLocation(tenant, 'A-01')).id;
  loginAs(tenant.manager);
});

const addHere = (quantity: number, overrides = {}) => (
  addStock(tenant, itemId, quantity, { location_id: locationId, ...overrides })
);
const start = (zone: string | null = null) => (
  call(create, { body: { zone, targetDate: '2026-06-24' } })
);
// 棚卸を開始し、明細を棚コード順に返す
async function startAndGetLines(owner = tenant) {
  const { id } = (await start()).body;
  const { lines } = (await getStocktake(id, owner.warehouseId))!;
  return { id: id as string, lineIds: lines.map((l) => l.id) };
}
const record = (id: string, lineId: string, countedQty: number) => (
  call(count, { id, body: { lineId, countedQty } })
);
const finish = (id: string) => call(complete, { id, body: {} });
const abort = (id: string) => call(cancel, { id, body: {} });
const statusOf = async (id: string) => (await getStocktake(id, tenant.warehouseId))?.status;

describe('棚卸の開始', () => {
  it('[A-STK-01] 対象ゾーンの在庫を、棚・商品・ロットごとに明細にする', async () => {
    await addHere(5, { lot_number: 'L1', expiry_date: '2027-01-31' });
    await addHere(3, { lot_number: 'L1', expiry_date: '2027-02-28' });
    await addHere(2, { lot_number: 'L2' });
    await addHere(0, { lot_number: 'L3' });
    await addStock(tenant, itemId, 9, { location_id: (await addLocation(tenant, 'B-01')).id });

    const { status, body } = await start('A');
    expect(status).toBe(201);
    expect(body.lineCount).toBe(2);
    expect(await getStocktake(body.id, tenant.warehouseId)).toMatchObject({
      status: 'in_progress', targetDate: '2026-06-24',
      lines: [
        { locationCode: 'A-01', lotNumber: 'L1', systemQty: 8, countedQty: null },
        { locationCode: 'A-01', lotNumber: 'L2', systemQty: 2, countedQty: null },
      ],
    });
  });

  it('[A-STK-02] ゾーンを指定しなければ、倉庫全体を対象にする', async () => {
    const other = await createTenant();
    await addStock(other, (await addItem(other)).id, 9);
    await addHere(5);
    await addStock(tenant, itemId, 3, { location_id: (await addLocation(tenant, 'B-01')).id });
    const { body } = await start(null);
    const { lines } = (await getStocktake(body.id, tenant.warehouseId))!;
    expect(lines.map((l) => [l.locationCode, l.systemQty])).toEqual([['A-01', 5], ['B-01', 3]]);
  });

  it('[A-STK-03] 同じ棚を含む棚卸が実施中なら開始できない', async () => {
    await addHere(5);
    await addStock(tenant, itemId, 3, { location_id: (await addLocation(tenant, 'B-01')).id });
    expect((await start('A')).status).toBe(201);
    expect((await start('A')).status).toBe(409);
    expect((await start(null)).status).toBe(409);
    expect((await start('B')).status).toBe(201);
  });

  it('[A-STK-19] 終わった棚卸と同じ棚なら、新しく開始できる', async () => {
    await addHere(5);
    const { id } = await startAndGetLines();
    await abort(id);
    expect((await start()).status).toBe(201);
  });

  it('[A-STK-20] 同時に開始しても、同じ棚の棚卸は1つだけになる', async () => {
    await addHere(5);
    const warehouse = { table: 'warehouses', id: tenant.warehouseId };
    expect(await callAtOnce(warehouse, () => start('A'), () => start(null))).toEqual([201, 409]);
    expect(await getStocktakes(tenant.warehouseId)).toHaveLength(1);
  });

  it('[A-STK-04] 対象の在庫がなければ開始できない', async () => {
    await addHere(5);
    expect((await start('Z')).status).toBe(422);
    expect(await getStocktakes(tenant.warehouseId)).toEqual([]);
  });

  it('[A-STK-05] 棚卸の作成で、入力の誤りを拒否する', async () => {
    await addHere(5);
    const invalid = [{ zone: null, targetDate: '2026-02-31' }, { zone: ' ', targetDate: '2026-06-24' }];
    for (const body of invalid) expect((await call(create, { body })).status).toBe(400);
    expect(await getStocktakes(tenant.warehouseId)).toEqual([]);
  });
});

describe('実棚数の記録', () => {
  it('[A-STK-06] 実棚数を記録し、帳簿数をその時点の在庫数にする', async () => {
    // 同じ棚の別の商品・別のロットと、別の棚の同じ商品は、帳簿数に含めない
    await addHere(50, { lot_number: 'L0' });
    const stock = await addHere(10, { lot_number: 'L1' });
    await addStock(tenant, itemId, 50, { lot_number: 'L1' });
    await addStock(tenant, (await addItem(tenant)).id, 50, {
      location_id: locationId, lot_number: 'L1',
    });
    const { id } = await startAndGetLines();
    const { lines } = (await getStocktake(id, tenant.warehouseId))!;
    const target = lines.find((l) => l.systemQty === 10)!;
    await sql`UPDATE inventory SET quantity = 7 WHERE id = ${stock.id}`;
    expect(await record(id, target.id, 6))
      .toEqual({ status: 200, body: { systemQty: 7, countedQty: 6, difference: -1 } });
  });

  it('[A-STK-07] 確定するまで、何度でも記録し直せる', async () => {
    await addHere(10);
    const { id, lineIds } = await startAndGetLines();
    await record(id, lineIds[0], 6);
    expect((await record(id, lineIds[0], 7)).status).toBe(200);
    expect((await getStocktake(id, tenant.warehouseId))!.lines[0].countedQty).toBe(7);
  });

  it('[A-STK-08] 記録できない場合を拒否する', async () => {
    await addHere(10);
    const { id, lineIds: [lineId] } = await startAndGetLines();
    expect((await record(id, lineId, -1)).status).toBe(400);

    loginAs((await createTenant()).manager);
    expect((await record(id, lineId, 5)).status).toBe(404);

    loginAs(tenant.manager);
    await abort(id);
    expect((await record(id, lineId, 5)).status).toBe(409);
    expect((await getStocktake(id, tenant.warehouseId))!.lines[0].countedQty).toBeNull();
  });
});

describe('棚卸の確定', () => {
  const adjustments = async () => (
    (await getHistory(tenant)).filter((h) => h.type === 'adjust').map((h) => h.quantity)
  );

  describe('期限の近い5個と、遠い10個がある場合', () => {
    beforeEach(async () => {
      await addHere(10, { expiry_date: '2027-02-28' });
      await addHere(5, { expiry_date: '2027-01-31' });
    });

    const adjustTo = async (countedQty: number) => {
      const { id, lineIds } = await startAndGetLines();
      await record(id, lineIds[0], countedQty);
      expect(await finish(id)).toEqual({ status: 200, body: { success: true, adjustedLines: 1 } });
      expect(await statusOf(id)).toBe('completed');
      return (await getStock(tenant)).map((s) => [s.expiry, s.quantity]);
    };

    it('[A-STK-09] 不足を、期限の近い在庫から減らし、履歴を残す', async () => {
      expect(await adjustTo(8)).toEqual([['2027-01-31', 0], ['2027-02-28', 8]]);
      expect(await adjustments()).toEqual([-5, -2]);
    });

    it('[A-STK-10] 過剰を、期限の最も遠い在庫に加える', async () => {
      expect(await adjustTo(17)).toEqual([['2027-01-31', 5], ['2027-02-28', 12]]);
      expect(await adjustments()).toEqual([2]);
    });
  });

  it('[A-STK-11] カウント後の入出荷を維持して反映する', async () => {
    const stock = await addHere(10);
    const { id, lineIds } = await startAndGetLines();
    await record(id, lineIds[0], 9);
    await sql`UPDATE inventory SET quantity = quantity - 3 WHERE id = ${stock.id}`;
    expect((await finish(id)).status).toBe(200);
    expect(await getQuantities(tenant)).toEqual([6]);
  });

  it('[A-STK-12] 数えていない明細があれば確定できない', async () => {
    await addHere(10, { lot_number: 'L1' });
    await addHere(10, { lot_number: 'L2' });
    const { id, lineIds } = await startAndGetLines();
    await record(id, lineIds[0], 5);
    expect((await finish(id)).status).toBe(422);
    expect(await getQuantities(tenant)).toEqual([10, 10]);
    expect(await statusOf(id)).toBe('in_progress');
  });

  it('[A-STK-13] 引当分を下回る反映はできず、全体を取り消す', async () => {
    await addHere(10, { lot_number: 'L1' });
    await addHere(10, { lot_number: 'L2', reserved_qty: 9 });
    const { id, lineIds } = await startAndGetLines();
    await record(id, lineIds[0], 8); // 先に処理され、これだけなら反映できる
    await record(id, lineIds[1], 5);
    expect((await finish(id)).status).toBe(422);
    expect(await getQuantities(tenant)).toEqual([10, 10]);
    expect(await adjustments()).toEqual([]);
    expect(await statusOf(id)).toBe('in_progress');
  });

  it('[A-STK-14] カウント後に在庫の行がなくなっていても、過剰分を登録する', async () => {
    await addLocation(tenant, 'B-01');
    const stock = await addHere(10);
    const { id, lineIds } = await startAndGetLines();
    await record(id, lineIds[0], 12);
    await call(move, { body: { inventoryId: stock.id, quantity: 10, toLocationCode: 'B-01' } });
    expect((await finish(id)).status).toBe(200);
    expect(await getStock(tenant)).toEqual([
      expect.objectContaining({ location: 'A-01', quantity: 2 }),
      expect.objectContaining({ location: 'B-01', quantity: 10 }),
    ]);
    expect(await adjustments()).toEqual([2]);
  });

  it('[A-STK-15] 差異がなければ、在庫も履歴も変えずに完了にする', async () => {
    await addHere(10);
    const { id, lineIds } = await startAndGetLines();
    await record(id, lineIds[0], 10);
    expect(await finish(id)).toEqual({ status: 200, body: { success: true, adjustedLines: 0 } });
    expect(await getQuantities(tenant)).toEqual([10]);
    expect(await adjustments()).toEqual([]);
  });

  it('[A-STK-16] 同時に確定しても、反映するのは1回だけ', async () => {
    await addHere(10);
    const { id, lineIds } = await startAndGetLines();
    await record(id, lineIds[0], 8);
    const stocktake = { table: 'stocktakes', id };
    expect(await callAtOnce(stocktake, () => finish(id), () => finish(id))).toEqual([200, 409]);
    expect(await getQuantities(tenant)).toEqual([8]);
  });

  it('[A-STK-21] 確定と同時に行った中止と記録は受け付けない', async () => {
    await addHere(10);
    const { id, lineIds: [lineId] } = await startAndGetLines();
    await record(id, lineId, 8);
    const statuses = await callAtOnce(
      { table: 'stocktakes', id }, () => finish(id), () => abort(id), () => record(id, lineId, 5),
    );
    expect(statuses).toEqual([200, 409, 409]);
    expect(await getStocktake(id, tenant.warehouseId))
      .toMatchObject({ status: 'completed', lines: [{ countedQty: 8 }] });
    expect(await getQuantities(tenant)).toEqual([8]);
  });

  it('[A-STK-22] 確定と同時に在庫が動いても、両方を在庫に反映する', async () => {
    await addLocation(tenant, 'B-01');
    const stock = await addHere(10);
    const { id, lineIds } = await startAndGetLines();
    await record(id, lineIds[0], 9);
    const statuses = await callAtOnce(
      { table: 'inventory', id: stock.id },
      () => call(move, { body: { inventoryId: stock.id, quantity: 3, toLocationCode: 'B-01' } }),
      () => finish(id),
    );
    expect(statuses).toEqual([200, 200]);
    expect(await getQuantities(tenant)).toEqual([6, 3]);
  });

  it('[A-STK-23] 同じ棚にある別の商品の在庫は変えない', async () => {
    await addHere(10);
    const otherItem = await addItem(tenant);
    await addStock(tenant, otherItem.id, 4, { location_id: locationId });
    const { id } = await startAndGetLines();
    const { lines } = (await getStocktake(id, tenant.warehouseId))!;
    for (const line of lines) await record(id, line.id, line.systemQty === 10 ? 7 : 4);
    expect((await finish(id)).status).toBe(200);
    const stock = await getStock(tenant);
    expect(stock.find((s) => s.itemId === itemId)!.quantity).toBe(7);
    expect(stock.find((s) => s.itemId === otherItem.id)!.quantity).toBe(4);
  });
});

describe('棚卸の中止', () => {
  it('[A-STK-17] 在庫を変えずに中止する', async () => {
    await addHere(10);
    const { id, lineIds } = await startAndGetLines();
    await record(id, lineIds[0], 8);
    expect((await abort(id)).status).toBe(200);
    expect(await statusOf(id)).toBe('cancelled');
    expect(await getQuantities(tenant)).toEqual([10]);
  });

  it('[A-STK-18] 実施中でない棚卸と、別の会社の棚卸は、確定も中止もできない', async () => {
    await addHere(10);
    const { id, lineIds } = await startAndGetLines();
    await record(id, lineIds[0], 8);

    loginAs((await createTenant()).manager);
    expect((await finish(id)).status).toBe(404);
    expect((await abort(id)).status).toBe(404);

    loginAs(tenant.manager);
    await abort(id);
    expect((await finish(id)).status).toBe(409);
    expect((await abort(id)).status).toBe(409);
    expect(await getQuantities(tenant)).toEqual([10]);
  });
});
