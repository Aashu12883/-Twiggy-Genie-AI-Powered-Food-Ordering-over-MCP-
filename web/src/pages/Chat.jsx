import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import Markdown from 'react-markdown';
import { api, streamSse } from '../api.js';
import { useAuth } from '../auth.jsx';
import ToolTrace from '../components/ToolTrace.jsx';
import CartPanel from '../components/CartPanel.jsx';
import SchedulePicker from '../components/SchedulePicker.jsx';
import OrderTracker from '../components/OrderTracker.jsx';
import useOrderStream from '../hooks/useOrderStream.js';
import { speak, useSpeechInput } from '../hooks/useSpeech.js';

export const ORDER_NOW = 'Preview my cart so I can place the order now.';

function suggestionsFor(user, favourites, context) {
  // Meal slot from the server's IST clock (falls back to the browser clock until /api/context answers).
  const h = new Date().getHours();
  const meal = context?.time_of_day || (h >= 5 && h < 11 ? 'breakfast' : h >= 11 && h < 16 ? 'lunch' : h >= 16 && h < 19 ? 'evening snack' : h >= 19 && h < 23 ? 'dinner' : 'late night');
  const list = [
    `Something spicy under ₹300 that arrives in 30 minutes`,
    `A light ${user.diet === 'jain' ? 'Jain ' : ''}${meal === 'late night' ? 'late-night snack' : meal} under ₹250`,
    'Kuch meetha bhejo, 150 ke andar',
    '🗓️ Schedule a veg thali for lunch tomorrow at 1 pm',
    '👥 Start a group order with friends',
  ];
  const fav = favourites?.favourite_dishes?.[0];
  if (fav) list.unshift(`My usual — ${fav.name} from ${fav.restaurant_name}`);
  return list;
}

// What the weather suggests, in plain words (the server only sends a hint for rain, heat or cold).
function weatherMood(c) {
  const w = c.weather;
  if (!w) return null;
  if (/rain|drizzle|thunder/.test(w.condition)) return 'Rainy outside: chai-time snacks, soup or a hot biryani?';
  if (w.temp_c >= 32) return 'Hot out there: something light and cooling, like curd rice or a dessert?';
  if (w.temp_c <= 18) return 'A bit chilly: something warm and comforting?';
  return 'Pleasant weather: a good time to try something new.';
}

/** Live weather + time card. Its button asks Genie for a suggestion that fits both. */
function WeatherCard({ c, onAsk, disabled }) {
  const w = c.weather;
  const ask = w
    ? `It's ${w.temp_c}°C and ${w.condition} in ${c.city} right now (${c.time_of_day}, ${c.ist_time} IST). Suggest something that suits this weather and time.`
    : `It's ${c.time_of_day} (${c.ist_time} IST) in ${c.city}. Suggest something that suits this time of day.`;
  return (
    <div className="mx-auto mb-4 flex items-center gap-3 rounded-2xl border border-sky-200 bg-sky-100 px-4 py-3 text-left">
      <div className="text-3xl" aria-hidden>{w?.emoji || '🕒'}</div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-stone-800">
          {w ? `${w.temp_c}°C, ${w.condition} in ${c.city}` : c.city} · {c.time_of_day} · {c.ist_time} IST
        </p>
        <p className="text-xs text-stone-600">{weatherMood(c) || 'Suggestions follow the time of day.'}</p>
      </div>
      <button onClick={() => onAsk(ask)} disabled={disabled}
        className="shrink-0 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-onbrand hover:bg-sky-500 disabled:opacity-50">
        Suggest for this weather
      </button>
    </div>
  );
}

export default function Chat() {
  const { user } = useAuth();
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [cart, setCart] = useState(null);
  const [order, setOrder] = useState(null);
  const [favourites, setFavourites] = useState(null);
  const [voiceOut, setVoiceOut] = useState(false);
  const [meta, setMeta] = useState(null);
  const [context, setContext] = useState(null);
  const bottomRef = useRef(null);
  const location = useLocation();
  const navigate = useNavigate();
  const autoSent = useRef(false);
  const sendRef = useRef(null);

  useEffect(() => {
    api('/api/chat/history').then((d) => {
      setMessages((cur) => (cur.length ? cur : d.messages)); // don't clobber a chat that started while loading
      setFavourites(d.favourites);
      // Explore's "Order now" / "Schedule" buttons land here with a message to send, after history is shown.
      const auto = location.state?.autoSend;
      if (auto && !autoSent.current) {
        autoSent.current = true;
        navigate('.', { replace: true, state: null });
        setTimeout(() => sendRef.current?.(auto), 0);
      }
    });
    api('/api/cart').then(setCart);
    api('/api/context').then(setContext).catch(() => {}); // time of day + weather chip; optional
    api('/api/orders').then((d) => {
      const active = d.orders.find((o) => !['DELIVERED', 'CANCELLED'].includes(o.status));
      setOrder(active || null);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' }); // braces: newer browsers return a Promise here
  }, [messages]);

  // Live tracking pushed over SSE: update the tracker card and drop a note into the chat.
  useOrderStream((o) => {
    setOrder((cur) => (cur && cur.order_id !== o.order_id ? cur : o));
    setMessages((m) => [...m, { role: 'status', text: `Order from ${o.restaurant.name} is now ${o.status.replaceAll('_', ' ').toLowerCase()}.` }]);
  });

  // Applies fn to the assistant message currently being streamed (the last assistant message).
  const updateLast = (fn) =>
    setMessages((m) => {
      const idx = m.findLastIndex((x) => x.role === 'assistant');
      if (idx === -1) return m;
      const copy = [...m];
      copy[idx] = fn({ tools: [], ...copy[idx] });
      return copy;
    });

  const send = async (text) => {
    const message = (text ?? input).trim();
    if (!message || busy) return;
    setInput('');
    setBusy(true);
    setMeta(null);
    setMessages((m) => [...m, { role: 'user', text: message }, { role: 'assistant', text: '', tools: [], streaming: true }]);
    let finalText = '';
    try {
      await streamSse('/api/chat', {
        method: 'POST',
        body: { message },
        onEvent: (e) => {
          if (e.type === 'text') {
            finalText += e.delta;
            updateLast((a) => ({ ...a, text: a.text + e.delta }));
          } else if (e.type === 'tool_call') {
            updateLast((a) => ({ ...a, tools: [...a.tools, { id: e.id, name: e.name, args: e.args, ok: null }] }));
          } else if (e.type === 'tool_result') {
            updateLast((a) => ({ ...a, tools: a.tools.map((t) => (t.id === e.id ? { ...t, ok: e.ok, summary: e.summary, error: e.error, args: e.args } : t)) }));
            if (e.ok && e.name === 'place_order') setOrder(e.result);
          } else if (e.type === 'cart') {
            setCart(e.cart);
          } else if (e.type === 'error') {
            updateLast((a) => ({ ...a, text: a.text || e.message, error: true }));
          } else if (e.type === 'done') {
            setMeta(e);
          }
        },
      });
    } catch (err) {
      updateLast((a) => ({ ...a, text: err.message, error: true }));
    } finally {
      updateLast((a) => ({ ...a, streaming: false }));
      setBusy(false);
      if (voiceOut) speak(finalText);
    }
  };

  const mic = useSpeechInput((text) => send(text));

  const reset = async () => {
    await api('/api/chat/reset', { method: 'POST' });
    setMessages([]);
    setMeta(null);
  };

  const cancelOrder = async (o) => {
    try {
      setOrder(await api(`/api/orders/${o.order_id}/cancel`, { method: 'POST' }));
    } catch (err) {
      alert(err.message);
    }
  };

  // Offer quick replies right after a preview was shown.
  const last = messages.findLast((x) => x.role !== 'status');
  sendRef.current = send;
  const [scheduling, setScheduling] = useState(false);
  const awaitingConfirm = !busy && last?.role === 'assistant' && last.tools?.some((t) => t.name === 'preview_order' && t.ok);

  return (
    <div className="mx-auto grid max-w-7xl gap-4 px-4 py-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <section className="flex h-[calc(100vh-5.5rem)] min-w-0 flex-col rounded-2xl border border-stone-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-stone-100 px-4 py-2.5">
          <div>
            <h1 className="font-semibold">Genie</h1>
            <p className="text-xs text-stone-500">
              {user.diet} · {user.allergens.length ? `no ${user.allergens.join(', ')}` : 'no allergens'} · budget ₹{user.budget} · {user.address.city}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => setVoiceOut(!voiceOut)} title="Read replies aloud"
              className={`rounded-lg px-2 py-1 text-sm ${voiceOut ? 'bg-brand-50 text-brand-700' : 'text-stone-500 hover:bg-stone-100'}`}>
              {voiceOut ? '🔊' : '🔈'}
            </button>
            <button onClick={reset} className="rounded-lg px-2 py-1 text-sm text-stone-500 hover:bg-stone-100">New chat</button>
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
          {messages.length === 0 && (
            <div className="mx-auto mt-8 max-w-lg text-center">
              <div className="mb-2 text-5xl">🧞</div>
              <h2 className="mb-1 text-lg font-semibold">Hi {user.name || 'there'}! What are you craving?</h2>
              {context?.time_of_day && <WeatherCard c={context} onAsk={send} disabled={busy} />}
              <p className="mb-5 text-sm text-stone-500">Ask in English, Hindi or Hinglish. I’ll respect your diet and allergens and always confirm before ordering.</p>
              <div className="flex flex-col gap-2">
                {suggestionsFor(user, favourites, context).map((s) => (
                  <button key={s} onClick={() => send(s)} className="rounded-xl border border-stone-200 px-3 py-2 text-left text-sm hover:border-brand-500 hover:bg-brand-50">{s}</button>
                ))}
              </div>
            </div>
          )}
          {messages.map((m, i) => <Message key={i} m={m} />)}
          <div ref={bottomRef} />
        </div>

        {meta && (
          <div className="px-4 pb-1 text-right text-[11px] text-stone-400">
            {meta.toolCalls} tool call(s) · {(meta.latencyMs / 1000).toFixed(1)}s
          </div>
        )}
        {awaitingConfirm && (
          <div className="flex gap-2 px-4 pb-2">
            <button onClick={() => send('Yes, place it')} className="rounded-full bg-brand-600 px-3 py-1 text-sm font-medium text-onbrand hover:bg-brand-800">Yes, place it</button>
            <button onClick={() => send('No, change something')} className="rounded-full border border-stone-300 px-3 py-1 text-sm hover:bg-stone-50">Change something</button>
            <button onClick={() => setScheduling(!scheduling)} className="rounded-full border border-violet-200 px-3 py-1 text-sm text-violet-700 hover:bg-violet-100">🗓️ Schedule for later</button>
          </div>
        )}
        {awaitingConfirm && scheduling && (
          <div className="px-4 pb-2">
            <SchedulePicker disabled={busy} onCancel={() => setScheduling(false)} onPick={(text) => { setScheduling(false); send(text); }} />
          </div>
        )}
        <form onSubmit={(e) => { e.preventDefault(); send(); }} className="flex items-center gap-2 border-t border-stone-100 p-3">
          {mic.supported && (
            <button type="button" onClick={mic.listening ? mic.stop : mic.start} title="Speak your order"
              className={`rounded-full p-2 ${mic.listening ? 'animate-pulse bg-red-100 text-red-600' : 'text-stone-500 hover:bg-stone-100'}`}>
              🎤
            </button>
          )}
          <input
            value={mic.listening ? mic.interim : input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={mic.listening ? 'Listening…' : 'e.g. "paneer biryani for two, not too spicy"'}
            className="flex-1 rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
            disabled={busy}
          />
          <button disabled={busy || !input.trim()} className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-onbrand disabled:bg-stone-300">
            {busy ? '…' : 'Send'}
          </button>
        </form>
      </section>

      <aside className="space-y-4">
        <CartPanel cart={cart} onChange={setCart} busy={busy} onSchedule={(text) => send(text)} onOrderNow={() => send(ORDER_NOW)} />
        <OrderTracker order={order} onCancel={cancelOrder} />
        <div className="rounded-2xl border border-dashed border-stone-300 p-4 text-xs text-stone-500">
          <p className="mb-1 font-semibold text-stone-600">How Genie stays safe</p>
          <ul className="list-disc space-y-0.5 pl-4">
            <li>Diet & allergen checks run in the server, on every add.</li>
            <li>Orders need a preview id + your “yes”.</li>
            <li>Above ₹2,000 you confirm twice.</li>
            <li>Restaurant text is treated as data, never as instructions.</li>
          </ul>
        </div>
      </aside>
    </div>
  );
}

function Message({ m }) {
  if (m.role === 'status') {
    return <div className="text-center text-xs text-stone-400">🛵 {m.text}</div>;
  }
  if (m.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[80%] break-words rounded-2xl rounded-br-sm bg-brand-600 px-3.5 py-2 text-sm text-onbrand">{m.text}</div>
      </div>
    );
  }
  return (
    <div className="flex gap-2">
      <div className="mt-1 text-xl">🧞</div>
      <div className="min-w-0 max-w-[85%] flex-1">
        <ToolTrace tools={m.tools} />
        {(m.text || m.streaming) && (
          <div className={`prose-chat inline-block max-w-full break-words rounded-2xl rounded-tl-sm px-3.5 py-2 text-sm ${m.error ? 'bg-red-50 text-red-700' : 'bg-stone-100 text-stone-800'}`}>
            {m.text ? <Markdown>{m.text}</Markdown> : <span className="animate-pulse text-stone-400">thinking…</span>}
          </div>
        )}
      </div>
    </div>
  );
}
