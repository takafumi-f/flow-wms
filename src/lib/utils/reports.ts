import { toCsv } from '@/lib/utils/csv';

export const INVENTORY_PAGE_SIZE = 100;
export const MAX_PDF_ITEMS = 2000;
export const MAX_OPERATION_DAYS = 92;
export const DEFAULT_OPERATION_DAYS = 30;

const EXPIRY_WARNING_DAYS = 30;

// ============================================================
// 入出荷日報
// ============================================================

export interface DailyOrder {
  orderNumber: string;
  partnerName: string | null;
  itemCount: number;
  quantity: number;
}

export interface DailySection {
  itemCount: number;
  quantity: number;
  orders: DailyOrder[];
}

export interface DailyReport {
  date: string;
  receiving: DailySection;
  shipping: DailySection;
}

export function toDailyCsv({ date, receiving, shipping }: DailyReport): string {
  const toRows = (label: string, section: DailySection) => section.orders.map((o) => (
    [date, label, o.orderNumber, o.partnerName, o.itemCount, o.quantity]
  ));
  return toCsv([
    ['日付', '区分', '番号', '取引先', '品目数', '数量'],
    ...toRows('入荷', receiving),
    ...toRows('出荷', shipping),
  ]);
}

// ============================================================
// 在庫レポート
// ============================================================

export interface InventoryStock {
  code: string;
  name: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  reorderPoint: number | null;
  availableQty: number | null; // 有効在庫と期限は、今日のレポートだけにある
  daysToExpiry: number | null; // 最も近い賞味期限までの日数
}

export interface InventoryReportItem extends Pick<
  InventoryStock, 'code' | 'name' | 'unit' | 'quantity' | 'unitPrice' | 'availableQty'
> {
  amount: number;
  warnings: string[];
}

export interface InventoryReport {
  date: string;
  summary: {
    itemCount: number;
    quantity: number;
    amount: number;
    lowStockItemCount: number;
    expiringItemCount: number | null;
  };
  items: InventoryReportItem[];
}

const isLowStock = (s: InventoryStock) => s.reorderPoint !== null && s.quantity <= s.reorderPoint;
const isExpiring = (s: InventoryStock) => s.daysToExpiry !== null && s.daysToExpiry <= EXPIRY_WARNING_DAYS;

export function buildInventoryReport(date: string, isToday: boolean, stocks: InventoryStock[]): InventoryReport {
  const items = stocks.map((s) => ({
    code: s.code, name: s.name, unit: s.unit, quantity: s.quantity, availableQty: s.availableQty,
    unitPrice: s.unitPrice,
    amount: s.quantity * s.unitPrice,
    warnings: [
      ...(isLowStock(s) ? ['発注点以下'] : []),
      ...(isExpiring(s) ? [s.daysToExpiry! < 0 ? '期限切れ' : `期限${EXPIRY_WARNING_DAYS}日以内`] : []),
    ],
  }));
  return {
    date,
    summary: {
      itemCount: items.filter((i) => i.quantity > 0).length,
      quantity: items.reduce((sum, i) => sum + i.quantity, 0),
      amount: items.reduce((sum, i) => sum + i.amount, 0),
      lowStockItemCount: stocks.filter(isLowStock).length,
      expiringItemCount: isToday ? stocks.filter(isExpiring).length : null,
    },
    items,
  };
}

export function toInventoryCsv({ date, items }: InventoryReport): string {
  return toCsv([
    ['日付', '商品コード', '商品名', '在庫数', '有効在庫', '単位', '単価(円)', '在庫金額(円)', '注意'],
    ...items.map((i) => (
      [date, i.code, i.name, i.quantity, i.availableQty, i.unit, i.unitPrice, i.amount, i.warnings.join('・')]
    )),
  ]);
}

// ============================================================
// 作業実績レポート
// ============================================================

export interface WorkerResult {
  name: string;
  receivingCount: number;
  receivingQty: number;
  pickingCount: number;
  pickingQty: number;
  picksPerHour: number | null; // ピッキングをしていなければ null
  workingDays: number;
}

export interface DailyWork {
  date: string;
  receivingCount: number;
  pickingCount: number;
}

export interface OperationsReport {
  dateFrom: string;
  dateTo: string;
  workers: WorkerResult[];
  days: DailyWork[];
}

export function sumWorkers(workers: WorkerResult[]) {
  const sum = (key: 'receivingCount' | 'receivingQty' | 'pickingCount' | 'pickingQty') => (
    workers.reduce((total, w) => total + w[key], 0)
  );
  return {
    receivingCount: sum('receivingCount'),
    receivingQty: sum('receivingQty'),
    pickingCount: sum('pickingCount'),
    pickingQty: sum('pickingQty'),
  };
}

export function toOperationsCsv({ dateFrom, dateTo, workers, days }: OperationsReport): string {
  return toCsv([
    ['期間', `${dateFrom}〜${dateTo}`],
    [],
    ['作業者', '入荷検品 件数', '入荷検品 数量', 'ピッキング 件数', 'ピッキング 数量', '1時間あたりピッキング件数', '作業日数'],
    ...workers.map((w) => [
      w.name, w.receivingCount, w.receivingQty, w.pickingCount, w.pickingQty, w.picksPerHour, w.workingDays,
    ]),
    [],
    ['日付', '入荷検品 件数', 'ピッキング 件数'],
    ...days.map((d) => [d.date, d.receivingCount, d.pickingCount]),
  ]);
}
