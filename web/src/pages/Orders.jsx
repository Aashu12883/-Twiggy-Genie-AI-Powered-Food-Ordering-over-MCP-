import { useEffect, useState } from 'react';
import { api, rupees } from '../api.js';
import OrderTracker from '../components/OrderTracker.jsx';
import { StatusBadge } from '../components/ui.jsx';
import useOrderStream from '../hooks/useOrderStream.js';

export default function Orders() {
  const [orders, setOrders] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api('/api/orders').then((d) => setOrders(d.orders)).catch((e) => setError(e.message));
  }, []);

  // Statuses update live as the simulator advances them.
  useOrderStream((o) => setOrders((list) => {
    if (!list) return list;
    return list.some((x) => x.order_id === o.order_id) ? list.map((x) => (x.order_id === o.order_id ? o : x)) : [o, ...list];
  }));

  const cancel = async (o) => {
    try {
      const updated = await api(`/api/orders/${o.order_id}/cancel`, { method: 'POST' });
      setOrders((list) => list.map((x) => (x.order_id === o.order_id ? updated : x)));
    } catch (e) {
      setError(e.message);
    }
  };

  if (!orders) return <div className="p-10 text-center text-stone-500">{error || 'Loading…'}</div>;
  const active = orders.filter((o) => !['DELIVERED', 'CANCELLED'].includes(o.status));
  const past = orders.filter((o) => ['DELIVERED', 'CANCELLED'].includes(o.status));

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-6">
      <h1 className="text-2xl font-bold">Your orders</h1>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {orders.length === 0 && <p className="text-stone-500">No orders yet. Ask Genie for something!</p>}
      {active.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-stone-500">Live</h2>
          {active.map((o) => <OrderTracker key={o.order_id} order={o} onCancel={cancel} />)}
        </section>
      )}
      {past.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-stone-500">Past</h2>
          <div className="divide-y divide-stone-100 rounded-2xl border border-stone-200 bg-white">
            {past.map((o) => (
              <div key={o.order_id} className="flex items-center gap-3 px-4 py-3 text-sm">
                <div className="flex-1">
                  <div className="font-medium">{o.restaurant.name}</div>
                  <div className="text-xs text-stone-500">
                    {o.items.map((i) => `${i.quantity}× ${i.name}${i.for ? ` (${i.for})` : ''}`).join(', ')} · {new Date(o.scheduled_for || o.placed_at).toLocaleString('en-IN')}
                  </div>
                </div>
                <span className="tabular-nums">{rupees(o.total)}</span>
                <StatusBadge status={o.status} />
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
