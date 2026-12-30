import { isIP } from 'node:net';

// 操作した端末のIPアドレス。形式が正しくない値は、わからないものとして扱う
export function getClientIp(headers: Headers): string | null {
  const [first] = (headers.get('x-forwarded-for') ?? '').split(',');
  const ip = first.trim().replace(/^::ffff:(?=\d+\.)/i, '');
  return isIP(ip) ? ip : null;
}
