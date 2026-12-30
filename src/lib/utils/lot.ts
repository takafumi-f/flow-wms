import { getTokyoDate } from './date';

export type LotStatus = 'valid' | 'expiring_soon' | 'expired';

const LOT_SERIAL_PATTERN = /^[A-Za-z0-9\-_.]+$/;

export function validateLotNumber(lot: string): boolean {
  return lot.length > 0 && lot.length <= 100 && LOT_SERIAL_PATTERN.test(lot);
}

export function validateSerialNumber(serial: string): boolean {
  return serial.length > 0 && serial.length <= 100 && LOT_SERIAL_PATTERN.test(serial);
}

// 期限（DATE型）はUTCの0時として読み込まれるため、日本時間の今日も同じ形にそろえて比べる
function tokyoToday(): Date {
  return new Date(getTokyoDate());
}

export function daysUntilExpiry(expiryDate: Date, referenceDate: Date = tokyoToday()): number {
  const ms = expiryDate.getTime() - referenceDate.getTime();
  return Math.ceil(ms / (1000 * 60 * 60 * 24));
}

export function classifyLotStatus(
  expiryDate: Date | null,
  warnDays = 30,
  referenceDate: Date = tokyoToday(),
): LotStatus {
  if (!expiryDate) return 'valid';
  const days = daysUntilExpiry(expiryDate, referenceDate);
  if (days < 0) return 'expired';
  if (days <= warnDays) return 'expiring_soon';
  return 'valid';
}

export function isLotExpired(expiryDate: Date, referenceDate: Date = tokyoToday()): boolean {
  return daysUntilExpiry(expiryDate, referenceDate) < 0;
}
