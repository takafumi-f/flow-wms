import Link from 'next/link';

export interface HandyOrder {
  id: string;
  href: string;
  title: string;
  subtitle: string;
  progress: string;
}

interface HandyOrderListProps {
  orders: HandyOrder[];
  emptyMessage: string;
}

// 作業する伝票を選ぶ一覧
export function HandyOrderList({ orders, emptyMessage }: HandyOrderListProps) {
  if (orders.length === 0) {
    return <p className="py-8 text-center text-base text-gray-500">{emptyMessage}</p>;
  }
  return (
    <ul className="space-y-3">
      {orders.map((order) => (
        <li key={order.id}>
          <Link
            href={order.href}
            className="block rounded-xl border-2 border-gray-200 bg-white p-4 active:bg-blue-50"
          >
            <span className="block font-mono text-lg font-semibold text-gray-900">{order.title}</span>
            <span className="block text-base text-gray-600">{order.subtitle}</span>
            <span className="block text-base font-medium text-blue-700">{order.progress}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
