import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, rupees } from '../api.js';
import SchedulePicker from './SchedulePicker.jsx';

/** Live cart: updated from chat `cart` events, and editable directly (which also invalidates any preview). */
export default function CartPanel({ cart, onChange, onSchedule, onOrderNow, busy }) {
  const nav = useNavigate();
  const [picking, setPicking] = useState(false);
  const [groupBusy, setGroupBusy] = useState(false);

  // Turns this cart into a group order: creates the group and moves the current items in as the host's own.
  const startGroup = async () => {
    setGroupBusy(true);
    try {
      const g = await api('/api/groups', { method: 'POST', body: { restaurant_id: cart.restaurant.id } });
      for (const i of cart.items) {
        await api(`/api/groups/${g.code}/items`, { method: 'POST', body: { dish_id: i.dish_id, quantity: i.quantity } });
      }
      onChange(await api('/api/cart', { method: 'DELETE' }));
      nav(`/g/${g.code}`);
    } catch (e) {
      alert(e.message);
      setGroupBusy(false);
    }
  };

  const setQty = async (dishId, quantity) => {
    onChange(await api(`/api/cart/items/${dishId}`, { method: 'PATCH', body: { quantity } }));
  };
  const empty = !cart?.items?.length;
  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-semibold">🛒 Your cart</h2>
        {!empty && <span className="text-xs text-stone-500">{cart.restaurant?.name}</span>}
      </div>
      {empty ? (
        <p className="text-sm text-stone-500">Empty. Ask Genie for something tasty.</p>
      ) : (
        <>
          <ul className="space-y-2">
            {cart.items.map((i) => (
              <li key={i.dish_id} className="flex items-center gap-2 text-sm">
                <span className={`h-3 w-3 shrink-0 rounded-sm border-2 ${i.veg_type === 'veg' ? 'border-brand-600' : i.veg_type === 'egg' ? 'border-amber-500' : 'border-red-600'}`} title={i.veg_type} />
                <span className="flex-1 truncate">{i.name}</span>
                <div className="flex items-center rounded-lg border border-stone-200">
                  <button className="px-2 text-stone-600 hover:text-red-600" onClick={() => setQty(i.dish_id, i.quantity - 1)}>−</button>
                  <span className="w-5 text-center text-xs font-semibold">{i.quantity}</span>
                  <button className="px-2 text-stone-600 hover:text-brand-700" onClick={() => setQty(i.dish_id, i.quantity + 1)}>+</button>
                </div>
                <span className="w-16 text-right tabular-nums">{rupees(i.line_total)}</span>
              </li>
            ))}
          </ul>
          <div className="mt-3 space-y-1 border-t border-stone-100 pt-3 text-sm">
            {cart.delivery_fee > 0 && <Row label="Delivery" value={rupees(cart.delivery_fee)} />}
            <Row label={<strong>Total</strong>} value={<strong>{rupees(cart.total)}</strong>} />
            {cart.eta_minutes && <Row label="ETA" value={`~${cart.eta_minutes} min`} />}
            {cart.total > 2000 && <p className="text-xs text-amber-700">Above ₹2,000 — Genie will ask you to confirm twice.</p>}
            {cart.issues?.map((x) => <p key={x} className="text-xs text-red-600">{x}</p>)}
          </div>
          {onOrderNow && (
            <button onClick={onOrderNow} disabled={busy || cart.issues?.length > 0}
              className="mt-3 w-full rounded-lg bg-brand-600 px-3 py-2 text-sm font-semibold text-onbrand hover:bg-brand-800 disabled:opacity-50">
              ⚡ Order now · {rupees(cart.total)}
            </button>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            {onSchedule && (
              <button onClick={() => setPicking(!picking)} disabled={busy}
                className="flex-1 rounded-lg border border-violet-200 px-3 py-1.5 text-xs font-medium text-violet-700 hover:bg-violet-100 disabled:opacity-50">
                🗓️ Schedule for later
              </button>
            )}
            <button onClick={startGroup} disabled={groupBusy || busy}
              className="flex-1 rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50">
              {groupBusy ? 'Creating…' : '👥 Make it a group order'}
            </button>
          </div>
          {picking && (
            <div className="mt-2">
              <SchedulePicker disabled={busy} onCancel={() => setPicking(false)} onPick={(text) => { setPicking(false); onSchedule(text); }} />
            </div>
          )}
          <p className="mt-3 text-xs text-stone-400">Genie shows a preview first; the order is placed only after you say “yes”. Group orders let friends add their own dishes from a link.</p>
        </>
      )}
    </div>
  );
}

const Row = ({ label, value }) => (
  <div className="flex justify-between text-stone-700"><span>{label}</span><span className="tabular-nums">{value}</span></div>
);
