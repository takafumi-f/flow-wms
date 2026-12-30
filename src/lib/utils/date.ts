// 日本時間の日付（YYYY-MM-DD）
export function getTokyoDate(date: Date = new Date()): string {
  return date.toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' });
}

// 日時を日本時間の日付で表示する（例: 2026/1/10）
export function formatTokyoDate(date: Date): string {
  return date.toLocaleDateString('ja-JP', { timeZone: 'Asia/Tokyo' });
}

// 日時を日本時間の日付と時刻で表示する（例: 2026/1/10 8:30:00）
export function formatTokyoDateTime(date: Date): string {
  return date.toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' });
}
