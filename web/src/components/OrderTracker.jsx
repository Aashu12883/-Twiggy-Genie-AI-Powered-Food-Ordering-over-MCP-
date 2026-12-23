import { rupees } from '../api.js';
import { StatusBadge } from './ui.jsx';

const itemLabel = (i) => `${i.quantity}× ${i.name}${i.for ? ` (${i.for})` : ''}`;
const when = (iso) => new Date(iso).toLocaleString('en-IN', { weekday: 'short', hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'short' });

const STEPS = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];

/** Progress bar for one order; re-renders as SSE status events arrive. */
export default function OrderTracker({ order, onCancel }) {
  if (!order) return null;
  const idx = STEPS.indexOf(order.status);
  const cancelled = order.status === 'CANCELLED';
  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="font-semibold">{order.group_code ? '👥' : '🛵'} {order.restaurant.name}</h2>
        <StatusBadge status={order.status} />
      </div>
      <p className="mb-3 text-xs text-stone-500">
        {order.items.map(itemLabel).join(', ')} · {rupees(order.total)}
      </p>
      {order.scheduled_for && (
        <p className="mb-3 rounded-lg bg-violet-100 px-3 py-1.5 text-xs font-medium text-violet-700">
          🗓️ Scheduled for {when(order.scheduled_for)}{order.status === 'SCHEDULED' ? ' · the kitchen starts about ' + (order.eta_minutes + 2) + ' min before' : ''}
        </p>
      )}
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
      {onCancel && ['SCHEDULED', 'PLACED', 'ACCEPTED'].includes(order.status) && (
        <button onClick={() => window.confirm(`Cancel your order from ${order.restaurant.name}?`) && onCancel(order)} className="mt-3 text-xs font-medium text-red-600 hover:underline">Cancel order</button>
      )}
    </div>
  );
}
