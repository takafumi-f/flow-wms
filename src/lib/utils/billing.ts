export interface BillingInput {
  storageDays: number;
  locationCount: number;
  storageFeePerLocationPerDay: number;
  inboundLines: number;
  outboundLines: number;
  inboundFeePerLine: number;
  outboundFeePerLine: number;
}

export interface BillingResult {
  storageFee: number;
  inboundFee: number;
  outboundFee: number;
  total: number;
}

export function calcStorageFee(
  locationCount: number,
  pricePerDay: number,
  days: number,
): number {
  if (locationCount < 0 || pricePerDay < 0 || days < 0) return 0;
  return Math.ceil(locationCount * pricePerDay * days);
}

export function calcHandlingFee(lines: number, pricePerLine: number): number {
  if (lines < 0 || pricePerLine < 0) return 0;
  return Math.ceil(lines * pricePerLine);
}

export function calcMonthlyBilling(input: BillingInput): BillingResult {
  const storageFee = calcStorageFee(
    input.locationCount,
    input.storageFeePerLocationPerDay,
    input.storageDays,
  );
  const inboundFee = calcHandlingFee(input.inboundLines, input.inboundFeePerLine);
  const outboundFee = calcHandlingFee(input.outboundLines, input.outboundFeePerLine);
  return { storageFee, inboundFee, outboundFee, total: storageFee + inboundFee + outboundFee };
}

export function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

// 全社共通の標準単価（円・税抜）
export const STANDARD_RATES = {
  storagePerLocationDay: 10,
  inboundPerLine: 50,
  outboundPerLine: 80,
} as const;

export interface BillingUsage {
  storageLocationDays: number; // 延べ棚日数（棚・日）
  inboundLines: number;
  outboundLines: number;
}

export interface BillingLine {
  label: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  amount: number;
}

export function buildBillingLines(usage: BillingUsage): { lines: BillingLine[]; total: number } {
  const fees = calcMonthlyBilling({
    // 日ごとの棚数を合計済みのため、日数は1として計算する
    locationCount: usage.storageLocationDays,
    storageDays: 1,
    storageFeePerLocationPerDay: STANDARD_RATES.storagePerLocationDay,
    inboundLines: usage.inboundLines,
    inboundFeePerLine: STANDARD_RATES.inboundPerLine,
    outboundLines: usage.outboundLines,
    outboundFeePerLine: STANDARD_RATES.outboundPerLine,
  });
  return {
    lines: [
      {
        label: '保管料', quantity: usage.storageLocationDays, unit: '棚・日',
        unitPrice: STANDARD_RATES.storagePerLocationDay, amount: fees.storageFee,
      },
      {
        label: '入庫料', quantity: usage.inboundLines, unit: '明細',
        unitPrice: STANDARD_RATES.inboundPerLine, amount: fees.inboundFee,
      },
      {
        label: '出荷料', quantity: usage.outboundLines, unit: '明細',
        unitPrice: STANDARD_RATES.outboundPerLine, amount: fees.outboundFee,
      },
    ],
    total: fees.total,
  };
}

export interface BillingPeriod {
  year: number;
  month: number;
  firstDate: string; // YYYY-MM-DD
  lastDate: string; // 集計する最後の日。当月は本日
  isPartial: boolean; // 当月で、まだ集計の途中か
}

// 対象月の集計期間を求める。未来の月や不正な値は null。today は日本時間の日付（YYYY-MM-DD）
export function getBillingPeriod(year: number, month: number, today: string): BillingPeriod | null {
  if (!Number.isInteger(year) || !Number.isInteger(month)) return null;
  if (year < 2000 || year > 9999 || month < 1 || month > 12) return null;

  const prefix = `${year}-${String(month).padStart(2, '0')}`;
  const currentPrefix = today.slice(0, 7);
  if (prefix > currentPrefix) return null;

  const monthEnd = `${prefix}-${String(daysInMonth(year, month)).padStart(2, '0')}`;
  const isPartial = prefix === currentPrefix && today < monthEnd;
  return {
    year, month,
    firstDate: `${prefix}-01`,
    lastDate: isPartial ? today : monthEnd,
    isPartial,
  };
}

// Excel で文字化けしないように、BOM付き・CRLF区切りで出力する
export function toBillingCsv(lines: BillingLine[], total: number): string {
  const rows = [
    ['項目', '数量', '単位', '単価', '金額'],
    ...lines.map((l) => [l.label, l.quantity, l.unit, l.unitPrice, l.amount]),
    ['合計（税抜）', '', '', '', total],
  ];
  return `\uFEFF${rows.map((r) => r.join(',')).join('\r\n')}\r\n`;
}
