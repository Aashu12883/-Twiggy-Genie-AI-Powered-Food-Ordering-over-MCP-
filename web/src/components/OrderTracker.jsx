import { rupees } from '../api.js';
import { StatusBadge } from './ui.jsx';

const STEPS = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];

/** Progress bar for one order; re-renders as SSE status events arrive. */
export default function OrderTracker({ order, onCancel }) {
  if (!order) return null;
  const idx = STEPS.indexOf(order.status);
  const cancelled = order.status === 'CANCELLED';
  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="font-semibold">🛵 {order.restaurant.name}</h2>
        <StatusBadge status={order.status} />
      </div>
      <p className="mb-3 text-xs text-stone-500">
        {order.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')} · {rupees(order.total)}
      </p>
      {!cancelled && (
        <div className="flex gap-1">
          {STEPS.map((s, i) => (
            <div key={s} className="flex-1">
              <div className={`h-1.5 rounded-full ${i <= idx ? 'bg-brand-500' : 'bg-stone-200'} ${i === idx && i < 4 ? 'animate-pulse' : ''}`} />
              <div className={`mt-1 text-[10px] leading-tight ${i <= idx ? 'text-stone-700' : 'text-stone-400'}`}>{s.replaceAll('_', ' ').toLowerCase()}</div>
            </div>
          ))}
        </div>
      )}
      {onCancel && ['PLACED', 'ACCEPTED'].includes(order.status) && (
        <button onClick={() => window.confirm(`Cancel your order from ${order.restaurant.name}?`) && onCancel(order)} className="mt-3 text-xs font-medium text-red-600 hover:underline">Cancel order</button>
      )}
    </div>
  );
}
