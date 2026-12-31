export interface ItemAvailability {
  itemId: string;
  stockQty: number; // 期限切れを除く在庫
  plannedQty: number; // ほかの出荷指示の、まだピッキングしていない数
}

export interface Shortage extends ItemAvailability {
  neededQty: number;
  availableQty: number;
}

// 出荷できる数を超えている商品を返す。同じ商品の明細が複数あれば合計して比べる
export function getShortages(
  lines: { itemId: string; orderedQty: number }[],
  availabilities: ItemAvailability[],
): Shortage[] {
  return availabilities.flatMap((a) => {
    const neededQty = lines
      .filter((l) => l.itemId === a.itemId)
      .reduce((sum, l) => sum + l.orderedQty, 0);
    const availableQty = Math.max(0, a.stockQty - a.plannedQty);
    return neededQty > availableQty ? [{ ...a, neededQty, availableQty }] : [];
  });
}

const format = (quantity: number) => quantity.toLocaleString('ja-JP');

export function formatShortage(s: Shortage): string {
  return `必要${format(s.neededQty)}、出荷できる数${format(s.availableQty)}`
    + `（在庫${format(s.stockQty)}、ほかの出荷指示の予定${format(s.plannedQty)}）`;
}
