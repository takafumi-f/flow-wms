// 入荷検品ユーティリティ

export interface ReceivingLine {
  id: string;
  itemCode: string;
  barcode: string | null;
  orderedQty: number;
  receivedQty: number;
}

export function getRemainingQty(line: Pick<ReceivingLine, 'orderedQty' | 'receivedQty'>): number {
  return Math.max(0, line.orderedQty - line.receivedQty);
}

export type FindLineResult<T> =
  | { ok: true; line: T }
  | { ok: false; reason: 'NOT_IN_ORDER' | 'COMPLETED' };

// スキャンした商品の明細を探す。同じ商品が複数の明細にある場合は、未完了の明細から順に選ぶ
export function findLineByCode<T extends ReceivingLine>(
  lines: T[],
  code: string,
): FindLineResult<T> {
  const matched = lines.filter((l) => l.barcode === code || l.itemCode === code);
  if (matched.length === 0) return { ok: false, reason: 'NOT_IN_ORDER' };

  const line = matched.find((l) => getRemainingQty(l) > 0);
  return line ? { ok: true, line } : { ok: false, reason: 'COMPLETED' };
}

export interface InspectionRule {
  lotManaged: boolean;
  expiryManaged: boolean;
  remainingQty: number;
}

export interface InspectionInput {
  quantity: number;
  lotNumber: string | null;
  expiryDate: string | null;
}

// 登録できない理由を返す。登録できる場合は null
export function getInspectionError(rule: InspectionRule, input: InspectionInput): string | null {
  if (!Number.isInteger(input.quantity) || input.quantity < 1) {
    return '数量は1以上の整数で入力してください';
  }
  if (input.quantity > rule.remainingQty) {
    return `数量が残数（${rule.remainingQty}）を超えています`;
  }
  if (rule.lotManaged && !input.lotNumber) return 'ロット番号を入力してください';
  if (rule.expiryManaged && !input.expiryDate) return '賞味期限を入力してください';
  return null;
}
