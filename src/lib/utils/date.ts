// 日本時間の日付（YYYY-MM-DD）
export function getTokyoDate(date: Date = new Date()): string {
  return date.toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' });
}
