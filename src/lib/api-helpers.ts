import { auth } from '@/lib/auth';
import { NextResponse } from 'next/server';
import { hasRole, isPlatformAdmin } from '@/lib/utils/role';
import type { SessionUser, UserRole } from '@/types';

export type WarehouseUser = SessionUser & { warehouseId: string };

export async function requireSession(): Promise<SessionUser | NextResponse> {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  return session.user as SessionUser;
}

// 指定したロール以上のユーザーに限る
export async function requireRole(minRole: UserRole): Promise<SessionUser | NextResponse> {
  const user = await requireSession();
  if (!isSessionUser(user)) return user;
  if (!hasRole(user.role, minRole)) return apiError('この操作を行う権限がありません', 403);
  return user;
}

// 契約会社の情報を扱うAPI用。運営会社の管理者に限る
export async function requirePlatformAdmin(): Promise<SessionUser | NextResponse> {
  const user = await requireSession();
  if (!isSessionUser(user)) return user;
  if (!isPlatformAdmin(user)) return apiError('この操作を行う権限がありません', 403);
  return user;
}

// 倉庫のデータを扱うAPI用。担当倉庫が設定されたユーザーに限る
export async function requireWarehouseRole(
  minRole: UserRole,
): Promise<WarehouseUser | NextResponse> {
  const user = await requireRole(minRole);
  if (!isSessionUser(user)) return user;
  if (!user.warehouseId) return apiError('担当倉庫が設定されていません', 403);
  return { ...user, warehouseId: user.warehouseId };
}

export function isSessionUser(val: unknown): val is SessionUser {
  return typeof val === 'object' && val !== null && 'tenantId' in val;
}

export function apiError(message: string, status = 500, details?: unknown): NextResponse {
  return NextResponse.json({ error: message, details }, { status });
}

// 業務上の理由で処理を中断するためのエラー。トランザクション内で投げるとロールバックされる
export class BusinessError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

// 一意制約の違反（コードの重複など）
export function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: string } | null)?.code === '23505';
}

// 例外をAPIのエラー応答に変換する。想定外のものはログに残し、内容は画面に出さない
export function toErrorResponse(err: unknown, label: string): NextResponse {
  if (err instanceof BusinessError) return apiError(err.message, err.status);

  const code = (err as { code?: string } | null)?.code;
  // IDの形式誤り
  if (code === '22P02') return apiError('対象が見つかりません', 404);
  // 同時更新による直列化失敗・デッドロック
  if (code === '40001' || code === '40P01') {
    return apiError('他の処理と同時に更新されました。もう一度お試しください', 409);
  }
  console.error(label, err);
  return apiError('処理に失敗しました');
}

export function toCsvResponse(csv: string, fileName: string): NextResponse {
  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    },
  });
}

export function paginate<T>(
  data: T[],
  total: number,
  page: number,
  limit: number,
) {
  return NextResponse.json({
    data,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  });
}
