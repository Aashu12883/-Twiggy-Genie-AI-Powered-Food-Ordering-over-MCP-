import { useState } from 'react';

// Picks a delivery time and hands Genie a plain-language request ("schedule it for 2026-12-24 13:00 IST").
// Genie then calls preview_order(scheduled_for) and shows a new preview, so the user still confirms with "yes"
// and the server still validates the time (after the ETA, within 7 days, inside opening hours).

const pad = (n) => String(n).padStart(2, '0');
const localInput = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

function defaultTime() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(13, 0, 0, 0); // tomorrow, 1 pm
  return localInput(d);
}

export default function SchedulePicker({ onPick, onCancel, disabled }) {
  const [value, setValue] = useState(defaultTime);
  const min = localInput(new Date(Date.now() + 60 * 60 * 1000));
  const max = localInput(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000));
  const submit = (e) => {
    e.preventDefault();
    const [date, time] = value.split('T');
    onPick(`Schedule this order for delivery at ${date} ${time} IST instead of now.`);
  };
  return (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-2 rounded-xl border border-violet-200 bg-violet-100 p-2 text-sm">
      <label className="flex items-center gap-2 text-violet-700">
        🗓️ Deliver at
        <input type="datetime-local" required value={value} min={min} max={max} onChange={(e) => setValue(e.target.value)}
          className="rounded-lg border border-stone-300 bg-white px-2 py-1 text-stone-800" />
      </label>
      <button disabled={disabled} className="rounded-lg bg-violet-600 px-3 py-1 font-medium text-onbrand disabled:opacity-50">Schedule</button>
      {onCancel && <button type="button" onClick={onCancel} className="px-2 text-stone-500 hover:underline">Cancel</button>}
    </form>
  );
}
