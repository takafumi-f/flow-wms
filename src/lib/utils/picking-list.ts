export interface PickingStock {
  itemId: string;
  locationCode: string;
  lotNumber: string | null;
  expiryDate: string | null;
  availableQty: number;
}

export interface SuggestedPick {
  itemId: string;
  locationCode: string | null; // null は在庫不足
  lotNumber: string | null;
  expiryDate: string | null;
  quantity: number;
}

// 必要な数になるまで、渡された順に在庫を選ぶ。結果は棚を回る順に並べ、在庫が足りない分は末尾に置く
export function suggestPicks(
  needs: { itemId: string; quantity: number }[],
  stocks: PickingStock[],
): SuggestedPick[] {
  const picks: SuggestedPick[] = [];
  const shortages: SuggestedPick[] = [];
  // 同じ商品の明細が複数あっても、同じ在庫を二重に選ばないように合計する
  const totals = new Map<string, number>();
  for (const { itemId, quantity } of needs) {
    totals.set(itemId, (totals.get(itemId) ?? 0) + quantity);
  }

  for (const [itemId, total] of totals) {
    let remaining = total;
    for (const { availableQty, ...stock } of stocks.filter((s) => s.itemId === itemId)) {
      const quantity = Math.min(remaining, availableQty);
      if (quantity <= 0) continue;
      picks.push({ ...stock, quantity });
      remaining -= quantity;
    }
    if (remaining > 0) {
      shortages.push({ itemId, locationCode: null, lotNumber: null, expiryDate: null, quantity: remaining });
    }
  }
  picks.sort((a, b) => (a.locationCode! < b.locationCode! ? -1 : Number(a.locationCode !== b.locationCode)));
  return [...picks, ...shortages];
}
