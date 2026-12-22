import { api, rupees } from '../api.js';

/** Live cart: updated from chat `cart` events, and editable directly (which also invalidates any preview). */
export default function CartPanel({ cart, onChange }) {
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
          <p className="mt-3 text-xs text-stone-400">Say “yes” in chat after the preview to place the order.</p>
        </>
      )}
    </div>
  );
}

const Row = ({ label, value }) => (
  <div className="flex justify-between text-stone-700"><span>{label}</span><span className="tabular-nums">{value}</span></div>
);
