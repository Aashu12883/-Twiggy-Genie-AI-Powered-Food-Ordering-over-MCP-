import { config } from '../config.js';

/** Current minutes since midnight in IST (UTC+5:30), independent of the server's timezone. */
export function istMinutesNow(now = new Date()) {
  const utcMin = now.getUTCHours() * 60 + now.getUTCMinutes();
  return (utcMin + 330) % 1440;
}

/** "18:00-02:00" → true if `minutes` falls inside, handling windows that cross midnight. */
export function withinHours(openHours, minutes = istMinutesNow()) {
  const m = /^(\d{2}):(\d{2})-(\d{2}):(\d{2})$/.exec(openHours || '');
  if (!m) return true;
  const start = Number(m[1]) * 60 + Number(m[2]);
  const end = Number(m[3]) * 60 + Number(m[4]);
  return start <= end ? minutes >= start && minutes < end : minutes >= start || minutes < end;
}

/**
 * Can this restaurant take orders right now? `is_open` from the dataset is authoritative.
 * Hours are enforced only when ENFORCE_OPEN_HOURS=true (see ARCHITECTURE.md trade-offs).
 */
export function isAcceptingOrders(restaurant, now = new Date()) {
  if (!restaurant.is_open) return false;
  if (config.enforceOpenHours && !withinHours(restaurant.open_hours, istMinutesNow(now))) return false;
  return true;
}
