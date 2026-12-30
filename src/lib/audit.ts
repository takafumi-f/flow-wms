import type { ISql, JSONValue } from 'postgres';
import sql from '@/lib/db';
import type { AuditAction, AuditTargetType } from '@/lib/utils/audit';
import { getClientIp } from '@/lib/utils/client-ip';
import { toLikePattern } from '@/lib/utils/search';
import type { AuditLogQuery } from '@/lib/schemas';
import type { SessionUser } from '@/types';

type Values = Record<string, unknown>;

interface AuditEntry {
  action: AuditAction;
  targetType?: AuditTargetType;
  targetId?: string;
  targetLabel?: string;
  before?: Values;
  after?: Values;
}

type AuditActor = Pick<SessionUser, 'id' | 'tenantId' | 'warehouseId' | 'name'>;

const toJson = (values?: Values) => (
  values && Object.keys(values).length > 0 ? sql.json(values as JSONValue) : null
);

// 監査ログに1件記録する。操作だけ・記録だけが残らないように、操作と同じトランザクションの tx を渡す
export function recordAudit(
  tx: ISql,
  headers: Headers,
  actor: AuditActor,
  entry: AuditEntry,
): Promise<void> {
  return recordAudits(tx, headers, actor, [entry]);
}

// 一括取込のように、一度の操作で複数の対象を変えたときに、対象ごとに記録する
export async function recordAudits(
  tx: ISql,
  headers: Headers,
  actor: AuditActor,
  entries: AuditEntry[],
): Promise<void> {
  const ipAddress = getClientIp(headers);
  await tx`
    INSERT INTO audit_logs ${tx(entries.map((e) => ({
      tenant_id: actor.tenantId, warehouse_id: actor.warehouseId,
      user_id: actor.id, user_name: actor.name, ip_address: ipAddress,
      action: e.action, target_type: e.targetType ?? null, target_id: e.targetId ?? null,
      target_label: e.targetLabel ?? null, before_data: toJson(e.before), after_data: toJson(e.after),
    })))}
  `;
}

export const AUDIT_PAGE_SIZE = 50;

export interface AuditLog {
  id: string;
  createdAt: Date;
  userName: string;
  ipAddress: string | null;
  action: AuditAction;
  targetType: AuditTargetType | null;
  targetLabel: string | null;
  before: Values | null;
  after: Values | null;
}

// 会社の監査ログを、新しい順に1ページ分返す。期間は日本時間の日付
export async function searchAuditLogs(
  tenantId: string,
  { dateFrom, dateTo, userId, targetType, action, q, page }: AuditLogQuery,
): Promise<{ logs: AuditLog[]; total: number }> {
  const where = sql`
    tenant_id = ${tenantId}
    AND created_at >= ${dateFrom}::date::timestamp AT TIME ZONE 'Asia/Tokyo'
    AND created_at < (${dateTo}::date + 1)::timestamp AT TIME ZONE 'Asia/Tokyo'
    ${userId ? sql`AND user_id = ${userId}` : sql``}
    ${targetType ? sql`AND target_type = ${targetType}` : sql``}
    ${action ? sql`AND action = ${action}` : sql``}
    ${q ? sql`AND target_label ILIKE ${toLikePattern(q)}` : sql``}
  `;
  const [logs, [{ total }]] = await Promise.all([
    sql<AuditLog[]>`
      SELECT id, created_at AS "createdAt", user_name AS "userName", host(ip_address) AS "ipAddress",
             action, target_type AS "targetType", target_label AS "targetLabel",
             before_data AS before, after_data AS after
      FROM audit_logs
      WHERE ${where}
      ORDER BY created_at DESC, id DESC
      LIMIT ${AUDIT_PAGE_SIZE} OFFSET ${(page - 1) * AUDIT_PAGE_SIZE}
    `,
    sql<{ total: number }[]>`SELECT COUNT(*)::int AS total FROM audit_logs WHERE ${where}`,
  ]);
  return { logs: [...logs], total };
}
