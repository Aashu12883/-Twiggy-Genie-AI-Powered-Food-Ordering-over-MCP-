// Browse restaurants without chatting. Uses the same REST mirror of the MCP tools, so results are
// already filtered to the user's city, diet and allergens, and the cart rules are identical.
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, rupees } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Button, ErrorNote, inputCls } from '../components/ui.jsx';
import SchedulePicker from '../components/SchedulePicker.jsx';
import { ORDER_NOW } from './Chat.jsx';

const CUISINES = ['South Indian', 'North Indian', 'Chinese', 'Biryani', 'Street Food', 'Healthy', 'Desserts', 'Seafood'];
const SORTS = [
  { value: 'rating', label: 'Top rated' },
  { value: 'eta', label: 'Fastest' },
  { value: 'price', label: 'Cheapest' },
  { value: 'distance', label: 'Nearest' },
];

const vegDot = (t) => (t === 'veg' ? 'border-brand-600' : t === 'egg' ? 'border-amber-500' : 'border-red-600');
const chilli = (n) => (n ? '🌶️'.repeat(Math.min(n, 5)) : 'mild');

function RestaurantCard({ r, onOpen }) {
  return (
    <button onClick={() => onOpen(r.id)}
      className="flex flex-col rounded-2xl border border-stone-200 bg-white p-4 text-left transition hover:border-brand-500">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-stone-900">{r.name}</h3>
          <p className="text-xs text-stone-500">{r.cuisine} · {r.distance_km != null ? `${r.distance_km} km` : r.city}</p>
        </div>
        <span className="shrink-0 rounded-md bg-brand-50 px-1.5 py-0.5 text-xs font-semibold text-brand-700">★ {r.rating}</span>
      </div>
      <p className="mt-2 text-xs text-stone-600">
        {r.eta_minutes != null ? `~${r.eta_minutes} min` : 'ETA n/a'} · from {rupees(r.min_price)} · {r.matching_dishes} dishes for you
        {!r.accepting_orders && <span className="ml-1 font-semibold text-red-600">· closed</span>}
      </p>
      {r.top_dishes?.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-xs text-stone-500">
          {r.top_dishes.map((d) => <li key={d.id} className="truncate">{d.name} · {rupees(d.price)}</li>)}
        </ul>
      )}
    </button>
  );
}

function Menu({ id, onBack, onCart }) {
  const nav = useNavigate();
  const [menu, setMenu] = useState(null);
  const [error, setError] = useState('');
  const [onlySafe, setOnlySafe] = useState(true);
  const [adding, setAdding] = useState(null);

  useEffect(() => {
    setMenu(null);
    api(`/api/restaurants/${id}/menu`).then(setMenu).catch((e) => setError(e.message));
  }, [id]);

  const add = async (dish) => {
    setAdding(dish.id);
    setError('');
    try {
      try {
        onCart(await api('/api/cart/items', { method: 'POST', body: { dish_id: dish.id, quantity: 1 } }));
      } catch (e) {
        if (e.code !== 'CART_HAS_OTHER_RESTAURANT') throw e;
        if (!window.confirm('Your cart has dishes from another restaurant. Clear it and start a new cart here?')) return;
        onCart(await api('/api/cart/items', { method: 'POST', body: { dish_id: dish.id, quantity: 1, replace_cart: true } }));
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setAdding(null);
    }
  };

  const startGroup = async () => {
    setError('');
    try {
      const g = await api('/api/groups', { method: 'POST', body: { restaurant_id: id } });
      nav(`/g/${g.code}`);
    } catch (e) {
      setError(e.message);
    }
  };

  if (!menu) return error ? <ErrorNote error={error} /> : <p className="text-sm text-stone-500">Loading menu…</p>;
  const r = menu.restaurant;
  const dishes = onlySafe ? menu.dishes.filter((d) => d.safe_for_you) : menu.dishes;
  return (
    <div>
      <button onClick={onBack} className="mb-3 text-sm text-stone-500 hover:text-stone-800">← All restaurants</button>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-stone-900">{r.name}</h2>
          <p className="text-sm text-stone-500">{r.cuisine} · ★ {r.rating} · {r.open_hours} {!r.accepting_orders && <span className="font-semibold text-red-600">· closed now</span>}</p>
          {r.description && <p className="mt-1 max-w-xl text-sm text-stone-600">{r.description}</p>}
        </div>
        <Button variant="ghost" onClick={startGroup} disabled={!r.accepting_orders}>👥 Start group order</Button>
      </div>
      <label className="mb-3 flex items-center gap-2 text-sm text-stone-600">
        <input type="checkbox" checked={onlySafe} onChange={(e) => setOnlySafe(e.target.checked)} />
        Only dishes safe for my diet and allergens
      </label>
      <ErrorNote error={error} />
      <ul className="mt-2 divide-y divide-stone-100 rounded-2xl border border-stone-200 bg-white">
        {dishes.map((d) => (
          <li key={d.id} className="flex items-center gap-3 px-4 py-3">
            <span className={`h-3 w-3 shrink-0 rounded-sm border-2 ${vegDot(d.veg_type)}`} title={d.veg_type} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-stone-900">{d.name}</p>
              <p className="text-xs text-stone-500">
                {chilli(d.spice_level)} · {d.eta_minutes != null ? `~${d.eta_minutes} min` : `${d.prep_minutes} min prep`}
                {d.allergens.length > 0 && ` · contains ${d.allergens.join(', ').replaceAll('_', ' ')}`}
              </p>
              {!d.safe_for_you && <p className="text-xs text-red-600">{d.blocked_reason}</p>}
            </div>
            <span className="w-14 text-right text-sm tabular-nums">{rupees(d.price)}</span>
            {d.safe_for_you && r.accepting_orders ? (
              <Button variant="ghost" className="px-3 py-1" disabled={adding === d.id} onClick={() => add(d)}
                aria-label={`Add ${d.name} to cart`}>Add</Button>
            ) : <span className="w-[58px]" />}
          </li>
        ))}
        {!dishes.length && <li className="px-4 py-6 text-center text-sm text-stone-500">No dishes here fit your diet and allergens.</li>}
      </ul>
    </div>
  );
}

function CartSummary({ cart }) {
  const nav = useNavigate();
  const [picking, setPicking] = useState(false);
  if (!cart?.items?.length) return null;
  // Both go through Genie so the user still sees a preview and confirms with "yes".
  const goChat = (autoSend) => nav('/', { state: { autoSend } });
  return (
    <div className="sticky bottom-3 mt-6 space-y-2 rounded-2xl border border-brand-500 bg-white px-4 py-3 shadow-lg">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm">
        🛒 <span className="font-semibold">{cart.item_count} item{cart.item_count > 1 ? 's' : ''}</span> from {cart.restaurant?.name} · {rupees(cart.total)}
      </p>
      <div className="flex flex-wrap gap-2">
        <button onClick={() => setPicking(!picking)} className="rounded-lg border border-violet-200 px-3 py-1.5 text-sm font-medium text-violet-700 hover:bg-violet-100">🗓️ Schedule</button>
        <button onClick={() => goChat(ORDER_NOW)} className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-semibold text-onbrand hover:bg-brand-800">⚡ Order now</button>
      </div>
    </div>
    {picking && <SchedulePicker onCancel={() => setPicking(false)} onPick={goChat} />}
    </div>
  );
}

export default function Explore() {
  const { user } = useAuth();
  const [query, setQuery] = useState('');
  const [cuisine, setCuisine] = useState('');
  const [sort, setSort] = useState('rating');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null);
  const [cart, setCart] = useState(null);

  useEffect(() => {
    api('/api/cart').then(setCart).catch(() => {});
  }, []);

  useEffect(() => {
    const params = new URLSearchParams({ sort_by: sort, limit: '30', include_closed: 'true' });
    if (query.trim()) params.set('query', query.trim());
    if (cuisine) params.set('cuisine', cuisine);
    const t = setTimeout(() => {
      setError('');
      api(`/api/restaurants?${params}`).then(setData).catch((e) => setError(e.message));
    }, 250); // debounce typing
    return () => clearTimeout(t);
  }, [query, cuisine, sort]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-6">
      {open ? (
        <Menu id={open} onBack={() => setOpen(null)} onCart={setCart} />
      ) : (
        <>
          <div className="mb-4">
            <h1 className="text-xl font-semibold text-stone-900">Explore {user.address.city}</h1>
            <p className="text-sm text-stone-500">Only restaurants with dishes that fit your diet ({user.diet}) and allergens are shown.</p>
          </div>
          <div className="mb-5 grid gap-2 sm:grid-cols-[1fr_200px_160px]">
            <input className={inputCls} placeholder="Search a dish, cuisine or restaurant…" value={query}
              onChange={(e) => setQuery(e.target.value)} aria-label="Search" />
            <select className={inputCls} value={cuisine} onChange={(e) => setCuisine(e.target.value)} aria-label="Cuisine">
              <option value="">All cuisines</option>
              {CUISINES.map((c) => <option key={c}>{c}</option>)}
            </select>
            <select className={inputCls} value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort by">
              {SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </div>
          <ErrorNote error={error} />
          {!data && !error && <p className="text-sm text-stone-500">Loading restaurants…</p>}
          {data && (
            <>
              {data.hint && !data.count && <p className="mb-3 text-sm text-stone-500">{data.hint}</p>}
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {data.restaurants.map((r) => <RestaurantCard key={r.id} r={r} onOpen={setOpen} />)}
              </div>
            </>
          )}
        </>
      )}
      <CartSummary cart={cart} />
    </div>
  );
}
