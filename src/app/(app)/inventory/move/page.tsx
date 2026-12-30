import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { hasRole } from '@/lib/utils/role';
import { InventoryMoveForm } from '@/components/inventory/move-form';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: '在庫移動' };

export default async function InventoryMovePage() {
  const session = await auth();
  if (!session?.user) redirect('/login');
  if (!hasRole(session.user.role, 'operator')) redirect('/inventory');

  return <InventoryMoveForm />;
}
