// Group order page (bonus): /g/:code works for the host (signed in) and for friends (no account).
// Friends join with a name, diet and allergens; the server checks every item they add against THEIR profile.
// Only the host can preview and place, using the same confirmation-id flow as a personal order.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ALLERGENS, DIETS, getToken, rupees } from '../api.js';
import { Button, ErrorNote, Field, inputCls, StatusBadge } from '../components/ui.jsx';

const keyName = (code) => `twiggy_group_${code}`;

/** fetch wrapper that sends the host's JWT (if any) and this browser's member key (if any). */
async function groupApi(code, path = '', { method = 'GET', body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const key = localStorage.getItem(keyName(code));
  if (key) headers['X-Member-Key'] = key;
  const res = await fetch(`/api/groups/${code}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error?.message || res.statusText);
    err.code = data.error?.code;
    throw err;
  }
  return data;
}

const vegDot = (t) => (t === 'veg' ? 'border-brand-600' : t === 'egg' ? 'border-amber-500' : 'border-red-600');

function JoinForm({ code, hostName, onJoined }) {
  const [name, setName] = useState('');
  const [diet, setDiet] = useState('veg');
  const [allergens, setAllergens] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const toggle = (a) => setAllergens((l) => (l.includes(a) ? l.filter((x) => x !== a) : [...l, a]));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await groupApi(code, '/join', { method: 'POST', body: { name, diet, allergens } });
      localStorage.setItem(keyName(code), r.member_key);
      onJoined();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5">
      <div>
        <h2 className="text-lg font-semibold">Join {hostName}'s group order</h2>
        <p className="text-sm text-stone-500">No account needed. Tell us what you can eat and we'll only let you add dishes that are safe for you.</p>
      </div>
      <ErrorNote error={error} />
      <Field label="Your name">
        <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} required maxLength={40} placeholder="e.g. Priya" />
      </Field>
      <Field label="Diet" group>
        <div className="flex flex-wrap gap-2">
          {DIETS.map((d) => (
            <button type="button" key={d.value} onClick={() => setDiet(d.value)}
              className={`rounded-lg border px-3 py-1.5 text-sm ${diet === d.value ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-stone-300 text-stone-600'}`}>
              {d.label}
            </button>
          ))}
        </div>
      </Field>
      <Field label="Allergies" group hint="Dishes containing these are blocked for you.">
        <div className="flex flex-wrap gap-2">
          {ALLERGENS.map((a) => (
            <button type="button" key={a} onClick={() => toggle(a)} aria-pressed={allergens.includes(a)}
              className={`rounded-lg border px-3 py-1.5 text-sm ${allergens.includes(a) ? 'border-red-300 bg-red-50 text-red-700' : 'border-stone-300 text-stone-600'}`}>
              {a.replace('_', ' ')}
            </button>
          ))}
        </div>
      </Field>
      <Button disabled={busy || !name.trim()}>{busy ? 'Joining…' : 'Join group'}</Button>
    </form>
  );
}

function ShareBox({ url, inviteCode }) {
  const [copied, setCopied] = useState('');
  const copy = async (what, text) => {
    await navigator.clipboard?.writeText(text);
    setCopied(what);
    setTimeout(() => setCopied(''), 1500);
  };
  return (
    <div className="rounded-2xl border border-brand-100 bg-brand-50 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-brand-700">Invite code</p>
          <p className="font-mono text-2xl font-bold tracking-widest text-stone-900">{inviteCode}</p>
        </div>
        <Button variant="ghost" onClick={() => copy('code', inviteCode)}>{copied === 'code' ? 'Copied ✓' : 'Copy code'}</Button>
        <p className="text-xs text-stone-600">Friends can enter it at <strong>{window.location.host}/join</strong></p>
      </div>
      <p className="mt-3 text-sm font-medium text-brand-700">Or share the link</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-lg bg-white px-3 py-2 text-sm">{url}</code>
        <Button variant="ghost" onClick={() => copy('link', url)}>{copied === 'link' ? 'Copied ✓' : 'Copy link'}</Button>
        <a className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-onbrand hover:bg-brand-800"
          href={`https://wa.me/?text=${encodeURIComponent(`Add your food to our Twiggy group order: ${url} (invite code ${inviteCode})`)}`} target="_blank" rel="noreferrer">
          WhatsApp
        </a>
      </div>
    </div>
  );
}

function MenuList({ dishes, canAdd, onAdd, busy }) {
  const [onlySafe, setOnlySafe] = useState(true);
  const list = onlySafe ? dishes.filter((d) => d.safe_for_you !== false) : dishes;
  return (
    <section className="rounded-2xl border border-stone-200 bg-white">
      <div className="flex items-center justify-between border-b border-stone-100 px-4 py-3">
        <h2 className="font-semibold">Menu</h2>
        <label className="flex items-center gap-2 text-sm text-stone-600">
          <input type="checkbox" checked={onlySafe} onChange={(e) => setOnlySafe(e.target.checked)} /> Only dishes safe for me
        </label>
      </div>
      <ul className="max-h-[60vh] divide-y divide-stone-100 overflow-y-auto">
        {list.map((d) => (
          <li key={d.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
            <span className={`inline-block h-3 w-3 shrink-0 rounded-sm border-2 ${vegDot(d.veg_type)}`} title={d.veg_type} />
            <div className="min-w-0 flex-1">
              <div className="font-medium">{d.name}</div>
              <div className="text-xs text-stone-500">
                {d.allergens.length ? `contains ${d.allergens.join(', ').replaceAll('_', ' ')}` : 'no listed allergens'}
                {d.safe_for_you === false && <span className="text-red-600"> · {d.blocked_reason}</span>}
              </div>
            </div>
            <span className="tabular-nums">{rupees(d.price)}</span>
            {canAdd && d.safe_for_you !== false && (
              <Button variant="ghost" className="px-3 py-1" disabled={busy === d.id} onClick={() => onAdd(d)}>Add</Button>
            )}
          </li>
        ))}
        {list.length === 0 && <li className="px-4 py-6 text-center text-sm text-stone-500">No dishes match.</li>}
      </ul>
    </section>
  );
}

function Basket({ group, onQty, editable }) {
  const byMember = useMemo(() => {
    const m = new Map();
    for (const l of group.items) m.set(l.member_id, [...(m.get(l.member_id) || []), l]);
    return m;
  }, [group.items]);
  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-4">
      <h2 className="font-semibold">Group basket</h2>
      <p className="text-xs text-stone-500">{group.members.length} {group.members.length === 1 ? 'person' : 'people'} · {group.restaurant?.name}</p>
      {group.items.length === 0 && <p className="mt-3 text-sm text-stone-500">Nothing yet. Add something from the menu.</p>}
      <div className="mt-3 space-y-3">
        {group.members.filter((m) => byMember.has(m.id)).map((m) => (
          <div key={m.id}>
            <div className="text-xs font-semibold uppercase tracking-wide text-stone-500">
              {m.name}{m.is_host ? ' (host)' : ''}{group.you?.member_id === m.id ? ' · you' : ''}
            </div>
            <ul className="mt-1 space-y-1">
              {byMember.get(m.id).map((l) => (
                <li key={l.dish_id} className="flex items-center gap-2 text-sm">
                  <span className="flex-1">{l.name}</span>
                  {editable && group.you?.member_id === m.id ? (
                    <span className="flex items-center gap-1">
                      <button className="h-6 w-6 rounded border border-stone-300" aria-label={`Fewer ${l.name}`} onClick={() => onQty(l, l.quantity - 1)}>−</button>
                      <span className="w-5 text-center tabular-nums">{l.quantity}</span>
                      <button className="h-6 w-6 rounded border border-stone-300" aria-label={`More ${l.name}`} onClick={() => onQty(l, l.quantity + 1)}>+</button>
                    </span>
                  ) : (
                    <span className="text-stone-500">× {l.quantity}</span>
                  )}
                  <span className="w-16 text-right tabular-nums">{rupees(l.line_total)}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {group.items.length > 0 && (
        <div className="mt-4 space-y-1 border-t border-stone-100 pt-3 text-sm">
          {group.split.map((s) => (
            <div key={s.member_id} className="flex justify-between text-stone-600">
              <span>{s.name} pays</span><span className="tabular-nums">{rupees(s.subtotal)}</span>
            </div>
          ))}
          {group.delivery_fee > 0 && (
            <div className="flex justify-between text-stone-600"><span>Delivery</span><span>{rupees(group.delivery_fee)}</span></div>
          )}
          <div className="flex justify-between font-semibold"><span>Total</span><span className="tabular-nums">{rupees(group.total)}</span></div>
          {group.eta_minutes != null && <p className="text-xs text-stone-500">Arrives in about {group.eta_minutes} min after ordering.</p>}
        </div>
      )}
    </section>
  );
}

function HostPanel({ code, group, onChange }) {
  const [preview, setPreview] = useState(null);
  const [ack, setAck] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (fn) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e.message);
      if (e.code === 'CART_CHANGED') setPreview(null);
    } finally {
      setBusy(false);
    }
  };
  const act = (path) => run(async () => { onChange(await groupApi(code, path, { method: 'POST' })); setPreview(null); });
  const doPreview = () => run(async () => { setAck(false); setPreview(await groupApi(code, '/preview', { method: 'POST' })); });
  const place = () => run(async () => {
    const r = await groupApi(code, '/place', { method: 'POST', body: { confirmation_id: preview.confirmation_id, acknowledge_warnings: ack || undefined } });
    setPreview(null);
    onChange(r.group);
  });

  if (!['OPEN', 'LOCKED'].includes(group.status)) return null;
  return (
    <section className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4">
      <h2 className="font-semibold">Checkout (host)</h2>
      <ErrorNote error={error} />
      <div className="flex flex-wrap gap-2">
        {group.status === 'OPEN'
          ? <Button variant="ghost" disabled={busy} onClick={() => act('/lock')}>Lock basket</Button>
          : <Button variant="ghost" disabled={busy} onClick={() => act('/unlock')}>Reopen for friends</Button>}
        <Button disabled={busy || !group.items.length} onClick={doPreview}>Preview order</Button>
        <Button variant="danger" disabled={busy} onClick={() => window.confirm('Cancel this group order for everyone?') && act('/cancel')}>Cancel group</Button>
      </div>
      <p className="text-xs text-stone-500">Lock the basket so nobody changes it while you check out. If someone edits after your preview, you'll need to preview again.</p>
      {preview && (
        <div className="space-y-2 rounded-xl border border-brand-100 bg-brand-50 p-3 text-sm">
          <p className="font-semibold">
            {preview.item_count} items from {preview.restaurant.name} · {rupees(preview.total)} · ~{preview.eta_minutes} min
          </p>
          <p className="text-stone-600">Deliver to {preview.deliver_to.line || preview.deliver_to.city}</p>
          {preview.warnings.map((w) => <p key={w} className="text-amber-800">⚠️ {w.replace(/^[A-Z_]+: /, '')}</p>)}
          {preview.requires_acknowledgement && (
            <label className="flex items-center gap-2"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} /> Yes, I confirm {rupees(preview.total)}</label>
          )}
          <Button disabled={busy || (preview.requires_acknowledgement && !ack)} onClick={place}>Place group order</Button>
        </div>
      )}
    </section>
  );
}

export default function GroupPage() {
  const { code } = useParams();
  const nav = useNavigate();
  const [group, setGroup] = useState(null);
  const [dishes, setDishes] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(null);

  const load = useCallback(async () => {
    try {
      const g = await groupApi(code);
      // "/g/g7kp-2mqx" → "/g/G7KP2MQX…" so the member key is always stored under the real code.
      if (g.code !== code) {
        nav(`/g/${g.code}`, { replace: true });
        return g;
      }
      setGroup(g);
      setError('');
      return g;
    } catch (e) {
      setError(e.message);
      return null;
    }
  }, [code]);

  // Menu depends on who you are (safe_for_you uses your own diet and allergens).
  const loadMenu = useCallback(() => groupApi(code, '/menu').then((m) => setDishes(m.dishes)).catch(() => {}), [code]);

  useEffect(() => {
    load();
    loadMenu();
    // Friends add items from their own phones: refresh every few seconds.
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [load, loadMenu]);

  const add = async (d) => {
    setBusy(d.id);
    try {
      setGroup(await groupApi(code, '/items', { method: 'POST', body: { dish_id: d.id, quantity: 1 } }));
      setError('');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };
  const setQty = async (line, quantity) => {
    try {
      setGroup(await groupApi(code, `/items/${line.dish_id}`, { method: 'PATCH', body: { quantity } }));
    } catch (e) {
      setError(e.message);
    }
  };

  if (!group) {
    return <div className="mx-auto max-w-xl p-10 text-center text-stone-500">{error || 'Loading group…'}</div>;
  }
  const you = group.you;
  const open = group.status === 'OPEN';

  return (
    <div className="mx-auto max-w-6xl space-y-4 px-4 py-6">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1">
          <h1 className="text-2xl font-bold">👥 Group order · {group.restaurant?.name}</h1>
          <p className="text-sm text-stone-500">
            Started by {group.host_name} · {group.restaurant?.cuisine} · link expires {new Date(group.expires_at).toLocaleString('en-IN')}
          </p>
        </div>
        <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-semibold text-stone-700">{group.status}</span>
      </div>
      <ErrorNote error={error} />

      {group.status === 'ORDERED' && (
        <div className="rounded-2xl border border-brand-100 bg-brand-50 p-4 text-sm">
          <p className="font-semibold text-brand-700">🎉 Order placed for the group ({rupees(group.order?.total ?? group.total)}).</p>
          {group.order && <p className="mt-1">Status: <StatusBadge status={group.order.status} /></p>}
          {you?.is_host && <Link to="/orders" className="mt-2 inline-block text-brand-700 underline">Track it in your orders</Link>}
        </div>
      )}
      {group.status === 'CANCELLED' && <p className="rounded-xl bg-stone-100 p-4 text-sm">The host cancelled this group order.</p>}
      {group.status === 'LOCKED' && !you?.is_host && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">The host has locked the basket and is checking out.</p>}

      {you?.is_host && open && <ShareBox url={`${window.location.origin}/g/${group.code}`} inviteCode={group.invite_code} />}

      <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
        <div className="space-y-4">
          {!you && open && <JoinForm code={code} hostName={group.host_name} onJoined={async () => { await load(); loadMenu(); }} />}
          {you && <MenuList dishes={dishes} canAdd={open} onAdd={add} busy={busy} />}
        </div>
        <div className="space-y-4">
          <Basket group={group} onQty={setQty} editable={open} />
          {you?.is_host && <HostPanel code={code} group={group} onChange={setGroup} />}
          {you && !you.is_host && (
            <p className="text-xs text-stone-500">
              You're {you.name} ({you.diet}{you.allergens.length ? `, avoiding ${you.allergens.join(', ').replaceAll('_', ' ')}` : ''}). {group.host_name} will place the order and pay.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
