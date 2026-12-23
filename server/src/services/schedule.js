// Scheduled orders (bonus): "deliver at 1 pm tomorrow".
//
// The delivery time is chosen at preview time and bound into the confirmation id, so the user confirms
// "₹X, delivered at 13:00" and place_order cannot silently change it. Rules, all enforced here in code:
//   - the time must be at least the cart's ETA away (we can't deliver sooner than we can cook and ride),
//   - at most config.maxScheduleDays ahead,
//   - the restaurant's open_hours must cover the time the kitchen starts AND the delivery time.
import { AppError } from './errors.js';
import { istMinutesNow, withinHours } from './hours.js';
import { config } from '../config.js';

const MIN = 60 * 1000;
const IST_OFFSET_MIN = 330;

/** Two status steps (ACCEPTED, PREPARING) take one minute each before cooking starts; see simulator.buildSchedule. */
export const KITCHEN_LEAD_MINUTES = 2;

function istParts(date) {
  const ist = new Date(date.getTime() + IST_OFFSET_MIN * MIN);
  return { y: ist.getUTCFullYear(), m: ist.getUTCMonth(), d: ist.getUTCDate() };
}

/** IST wall-clock (y, m, d, hh, mm) → Date. */
function fromIst(y, m, d, hh, mm) {
  return new Date(Date.UTC(y, m, d, hh, mm) - IST_OFFSET_MIN * MIN);
}

/**
 * Accepts an ISO 8601 date-time ("2026-12-24T13:00:00+05:30"; no offset means IST) or a bare "HH:MM"
 * (the next time that clock time comes round in IST). Returns a Date or throws SCHEDULE_INVALID.
 */
export function parseScheduledFor(input, now = new Date()) {
  const s = String(input || '').trim();
  const hm = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (hm) {
    const hh = Number(hm[1]);
    const mm = Number(hm[2]);
    if (hh > 23 || mm > 59) throw new AppError('SCHEDULE_INVALID', `"${s}" is not a valid time.`, 400);
    const { y, m, d } = istParts(now);
    let at = fromIst(y, m, d, hh, mm);
    if (at <= now) at = new Date(at.getTime() + 24 * 60 * MIN);
    return at;
  }
  // No explicit offset → read the wall-clock time as IST.
  const hasZone = /([zZ]|[+-]\d{2}:?\d{2})$/.test(s);
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?/.test(s) ? s : null;
  const at = iso ? new Date(hasZone ? iso : `${iso}+05:30`) : new Date(NaN);
  if (Number.isNaN(at.getTime())) {
    throw new AppError(
      'SCHEDULE_INVALID',
      `scheduled_for must be an ISO date-time like "2026-12-24T13:00:00+05:30" or a time like "13:00" (IST); got "${s}".`,
      400,
    );
  }
  return at;
}

export function formatIst(date) {
  const ist = new Date(date.getTime() + IST_OFFSET_MIN * MIN);
  const pad = (n) => String(n).padStart(2, '0');
  return `${ist.getUTCFullYear()}-${pad(ist.getUTCMonth() + 1)}-${pad(ist.getUTCDate())} ${pad(ist.getUTCHours())}:${pad(ist.getUTCMinutes())} IST`;
}

/**
 * Validates a requested delivery time for a priced cart. Returns { deliverAt, kitchenStartAt }.
 * `restaurant` needs open_hours and name; `etaMinutes` is the cart's prep + travel estimate.
 */
export function validateSchedule(scheduledFor, { restaurant, etaMinutes }, now = new Date()) {
  const deliverAt = parseScheduledFor(scheduledFor, now);
  const earliest = new Date(now.getTime() + (etaMinutes + KITCHEN_LEAD_MINUTES) * MIN);
  if (deliverAt < earliest) {
    throw new AppError(
      'SCHEDULE_TOO_SOON',
      `The earliest possible delivery is ${formatIst(earliest)} (about ${etaMinutes + KITCHEN_LEAD_MINUTES} minutes from now). Order now instead, or pick a later time.`,
      409,
      { earliest: earliest.toISOString() },
    );
  }
  if (deliverAt > new Date(now.getTime() + config.maxScheduleDays * 24 * 60 * MIN)) {
    throw new AppError('SCHEDULE_TOO_FAR', `Orders can be scheduled at most ${config.maxScheduleDays} days ahead.`, 409);
  }
  const kitchenStartAt = new Date(deliverAt.getTime() - (etaMinutes + KITCHEN_LEAD_MINUTES) * MIN);
  const hours = restaurant.open_hours;
  if (!withinHours(hours, istMinutesNow(kitchenStartAt)) || !withinHours(hours, istMinutesNow(new Date(deliverAt.getTime() - 1)))) {
    throw new AppError(
      'RESTAURANT_CLOSED_AT_TIME',
      `${restaurant.name} is open ${hours} (IST) and can't prepare an order for ${formatIst(deliverAt)}. Pick a time inside its hours.`,
      409,
      { open_hours: hours },
    );
  }
  return { deliverAt, kitchenStartAt };
}
