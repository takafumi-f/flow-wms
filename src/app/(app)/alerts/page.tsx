import { auth } from '@/lib/auth';
import { getAlerts } from '@/lib/alerts';
import { hasRole } from '@/lib/utils/role';
import { Card } from '@/components/ui/card';
import { Table, Thead, Tbody, Tr, Th, Td } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import type { AlertSeverity, AlertType } from '@/lib/utils/alert';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'アラート' };

const severityStyle: Record<AlertSeverity, { variant: 'danger' | 'warning' | 'info'; label: string }> = {
  critical: { variant: 'danger', label: '緊急' },
  warning: { variant: 'warning', label: '警告' },
  info: { variant: 'info', label: '情報' },
};

const typeLabel: Record<AlertType, string> = {
  stock_discrepancy: '在庫差異',
  expiry: '期限アラート',
  low_efficiency: '効率低下',
  low_stock: '低在庫',
};

export default async function AlertsPage() {
  const session = await auth();
  if (!session?.user?.warehouseId) return null;

  const canSeeEfficiency = hasRole(session.user.role, 'manager');
  const alerts = await getAlerts(session.user.warehouseId, {
    includeEfficiency: canSeeEfficiency,
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold text-gray-900">アラート</h1>
        <span className="text-sm text-gray-500">{alerts.length} 件</span>
      </div>

      <Card>
        <Table>
          <Thead>
            <Tr>
              <Th>重要度</Th>
              <Th>種別</Th>
              <Th>{canSeeEfficiency ? '商品コード・作業者' : '商品コード'}</Th>
              <Th>内容</Th>
            </Tr>
          </Thead>
          <Tbody>
            {alerts.length === 0 ? (
              <Tr>
                <Td colSpan={4} className="text-center text-gray-400 py-8">アラートなし</Td>
              </Tr>
            ) : (
              alerts.map((alert, i) => {
                const { variant, label } = severityStyle[alert.severity];
                return (
                  <Tr key={i}>
                    <Td><Badge variant={variant}>{label}</Badge></Td>
                    <Td className="text-gray-600">{typeLabel[alert.type]}</Td>
                    <Td>{alert.target}</Td>
                    <Td>{alert.message}</Td>
                  </Tr>
                );
              })
            )}
          </Tbody>
        </Table>
      </Card>
      {canSeeEfficiency && (
        <p className="text-sm text-gray-500">
          効率低下は、直近7日間のピッキング件数（稼働1時間あたり）を、本人のその前の30日間と比べて判定しています。
        </p>
      )}
    </div>
  );
}
