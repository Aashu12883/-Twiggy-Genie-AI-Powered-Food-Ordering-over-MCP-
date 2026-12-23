// Time-of-day and weather context for suggestions (bonus).
//
// Weather comes from Open-Meteo (free, no API key) for the user's city centre, cached per city for 20 minutes.
// It is a nice-to-have: any failure or slow response returns weather=null and nothing else is affected.
import { CITY_CENTRES, config } from '../config.js';
import { istMinutesNow } from './hours.js';

const CACHE_MS = 20 * 60 * 1000;
const TIMEOUT_MS = 2500;
const cache = new Map(); // city → { at, value }

// WMO weather codes → short label + emoji.
function describe(code) {
  if (code === 0) return ['clear sky', '☀️'];
  if (code <= 2) return ['partly cloudy', '⛅'];
  if (code === 3) return ['overcast', '☁️'];
  if (code === 45 || code === 48) return ['foggy', '🌫️'];
  if (code >= 51 && code <= 57) return ['drizzle', '🌦️'];
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return ['rain', '🌧️'];
  if (code >= 71 && code <= 77) return ['snow', '❄️'];
  if (code >= 95) return ['thunderstorm', '⛈️'];
  return ['mixed weather', '🌤️'];
}

export function mealSlot(minutes = istMinutesNow()) {
  const h = Math.floor(minutes / 60);
  if (h >= 5 && h < 11) return 'breakfast';
  if (h >= 11 && h < 16) return 'lunch';
  if (h >= 16 && h < 19) return 'evening snack';
  if (h >= 19 && h < 23) return 'dinner';
  return 'late night';
}

/** A short food hint for the weather, used in Genie's prompt and the get_context tool. */
export function weatherHint(w) {
  if (!w) return null;
  if (/rain|drizzle|thunder/.test(w.condition)) return 'rainy: hot, comforting food (chai-time snacks, soups, pakoda-style fried snacks, biryani) goes well';
  if (w.temp_c >= 32) return 'hot: lighter, cooling food (curd rice, salads, desserts, mild dishes) goes well';
  if (w.temp_c <= 16) return 'cold: warm, hearty food (soups, curries, parathas) goes well';
  return null;
}

export async function getWeather(city, { fetchImpl = globalThis.fetch } = {}) {
  const centre = CITY_CENTRES[city];
  if (!centre || config.isTest || !fetchImpl) return null;
  const hit = cache.get(city);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${centre.lat}&longitude=${centre.lng}&current=temperature_2m,weather_code&timezone=Asia%2FKolkata`;
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const [condition, emoji] = describe(data.current?.weather_code);
    const value = { temp_c: Math.round(data.current?.temperature_2m), condition, emoji };
    if (!Number.isFinite(value.temp_c)) throw new Error('no temperature');
    cache.set(city, { at: Date.now(), value });
    return value;
  } catch {
    cache.set(city, { at: Date.now() - CACHE_MS + 60000, value: null }); // retry after a minute
    return null;
  }
}

/** Everything a client needs for time/weather-aware suggestions and for scheduling ("tomorrow 1 pm"). */
export async function getContext(user, now = new Date()) {
  const mins = istMinutesNow(now);
  const ist = new Date(now.getTime() + 330 * 60000);
  const pad = (n) => String(n).padStart(2, '0');
  const city = user.address.city;
  const weather = await getWeather(city);
  return {
    city,
    ist_date: `${ist.getUTCFullYear()}-${pad(ist.getUTCMonth() + 1)}-${pad(ist.getUTCDate())}`,
    ist_time: `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`,
    weekday: ist.toLocaleDateString('en-IN', { weekday: 'long', timeZone: 'UTC' }),
    time_of_day: mealSlot(mins),
    weather,
    weather_hint: weatherHint(weather),
  };
}
