// 縦軸の最大値。最大値の半分にも目盛りを付けるため、きりのよい偶数にする
export function getAxisMax(value: number): number {
  if (value <= 2) return 2;
  const unit = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 4, 6, 8, 10].find((s) => (s * unit) % 2 === 0 && s * unit >= value)!;
  return step * unit;
}
