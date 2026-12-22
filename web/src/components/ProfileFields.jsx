import { ALLERGENS, CITIES, DIETS } from '../api.js';
import { Field, inputCls } from './ui.jsx';

/** Address / diet / allergens / budget fields shared by Signup and Profile. */
export default function ProfileFields({ value, onChange }) {
  const set = (patch) => onChange({ ...value, ...patch });
  const toggleAllergen = (a) =>
    set({ allergens: value.allergens.includes(a) ? value.allergens.filter((x) => x !== a) : [...value.allergens, a] });

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="City">
          <select className={inputCls} value={value.city} onChange={(e) => set({ city: e.target.value })}>
            {CITIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </Field>
        <Field label="Default budget (₹)">
          <input type="number" min="0" className={inputCls} value={value.budget} onChange={(e) => set({ budget: Number(e.target.value) })} />
        </Field>
      </div>
      <Field label="Delivery address" hint="Delivery location is taken from your city (exact geocoding is out of scope).">
        <input className={inputCls} value={value.line} placeholder="Flat, street, area" onChange={(e) => set({ line: e.target.value })} />
      </Field>
      <Field label="Diet" group>
        <div className="flex flex-wrap gap-2">
          {DIETS.map((d) => (
            <button type="button" key={d.value} onClick={() => set({ diet: d.value })}
              className={`rounded-full border px-3 py-1 text-sm ${value.diet === d.value ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-stone-300 text-stone-600'}`}>
              {d.label}
            </button>
          ))}
        </div>
      </Field>
      <Field label="Allergens" group hint="Genie will never add a dish containing these.">
        <div className="flex flex-wrap gap-2">
          {ALLERGENS.map((a) => (
            <button type="button" key={a} onClick={() => toggleAllergen(a)}
              className={`rounded-full border px-3 py-1 text-sm ${value.allergens.includes(a) ? 'border-red-400 bg-red-50 text-red-700' : 'border-stone-300 text-stone-600'}`}>
              {value.allergens.includes(a) ? '✕ ' : ''}{a.replace('_', ' ')}
            </button>
          ))}
        </div>
      </Field>
    </div>
  );
}

export const emptyProfile = { city: 'Bengaluru', line: '', diet: 'veg', allergens: [], budget: 500 };

export const profileToBody = (p) => ({
  address: { city: p.city, line: p.line },
  diet: p.diet,
  allergens: p.allergens,
  budget: p.budget,
});

export const userToProfile = (u) => ({
  city: u.address.city,
  line: u.address.line,
  diet: u.diet,
  allergens: u.allergens,
  budget: u.budget,
});
