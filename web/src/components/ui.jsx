// Tiny shared UI primitives.
export const inputCls =
  'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100';

/** Labelled form field. Use group for button groups (a <label> may only wrap one control). */
export function Field({ label, children, hint, group = false }) {
  const Tag = group ? 'div' : 'label';
  return (
    <Tag className="block" {...(group ? { role: 'group', 'aria-label': label } : {})}>
      <span className="mb-1 block text-sm font-medium text-stone-700">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-stone-500">{hint}</span>}
    </Tag>
  );
}

export function Button({ children, variant = 'primary', className = '', ...props }) {
  const styles = {
    primary: 'bg-brand-600 text-onbrand hover:bg-brand-800 disabled:bg-stone-300',
    ghost: 'bg-white text-stone-700 border border-stone-300 hover:bg-stone-50 disabled:text-stone-400',
    danger: 'bg-white text-red-600 border border-red-200 hover:bg-red-50 disabled:text-stone-400',
  };
  return (
    <button className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${styles[variant]} ${className}`} {...props}>
      {children}
    </button>
  );
}

export function ErrorNote({ error }) {
  if (!error) return null;
  return <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>;
}

const STATUS_STYLES = {
  SCHEDULED: 'bg-violet-100 text-violet-700',
  PLACED: 'bg-sky-100 text-sky-700',
  ACCEPTED: 'bg-indigo-100 text-indigo-700',
  PREPARING: 'bg-amber-100 text-amber-800',
  OUT_FOR_DELIVERY: 'bg-orange-100 text-orange-700',
  DELIVERED: 'bg-brand-100 text-brand-700',
  CANCELLED: 'bg-stone-200 text-stone-600',
};

export function StatusBadge({ status }) {
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_STYLES[status] || 'bg-stone-100'}`}>
      {status?.replaceAll('_', ' ')}
    </span>
  );
}
