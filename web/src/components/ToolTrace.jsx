import { useState } from 'react';

const ICONS = {
  search_restaurants: '🔎', get_menu: '📋', add_to_cart: '➕', update_cart_item: '✏️', clear_cart: '🗑️',
  view_cart: '🛒', preview_order: '🧾', place_order: '✅', track_order: '🛵', cancel_order: '✖️',
  get_profile: '👤', get_past_orders: '⭐', get_context: '🌦️', start_group_order: '👥',
};

/** One row per MCP tool call: name, short result, and expandable arguments. */
export default function ToolTrace({ tools }) {
  if (!tools?.length) return null;
  return (
    <div className="mb-2 space-y-1">
      {tools.map((t, i) => <ToolRow key={t.id || i} tool={t} />)}
    </div>
  );
}

function ToolRow({ tool }) {
  const [open, setOpen] = useState(false);
  const status = tool.ok === null || tool.ok === undefined ? 'running' : tool.ok ? 'ok' : 'error';
  const color = { running: 'border-stone-200 bg-stone-50', ok: 'border-brand-100 bg-brand-50/50', error: 'border-red-200 bg-red-50' }[status];
  return (
    <div className={`min-w-0 rounded-lg border text-xs ${color}`}>
      <button onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left">
        <span>{ICONS[tool.name] || '🔧'}</span>
        <code className="font-semibold text-stone-800">{tool.name}</code>
        <span className="min-w-0 flex-1 truncate text-stone-500" title={tool.summary}>{status === 'running' ? 'running…' : tool.summary}</span>
        <span className="shrink-0 text-stone-400">{status === 'running' ? <Spinner /> : status === 'ok' ? '✓' : '✕'} {open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <pre className="max-w-full overflow-x-auto whitespace-pre-wrap break-words border-t border-stone-200/70 px-2.5 py-1.5 text-[11px] text-stone-600">
          {JSON.stringify(tool.args || {}, null, 2)}
          {tool.error ? `\n\nerror: ${tool.error.code}` : ''}
        </pre>
      )}
    </div>
  );
}

const Spinner = () => <span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-stone-300 border-t-brand-600 align-middle" />;
