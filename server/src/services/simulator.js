// Order-status simulator: PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED.
//
// At placement we compute when each transition should happen (buildSchedule). A ticker applies due
// transitions every few seconds and emits events (used for live tracking over SSE). track_order also
// applies them lazily, so status is correct even if the server slept (free hosting) and the ticker missed ticks.
import { EventEmitter } from 'node:events';
import { Order } from '../models/index.js';
import { config } from '../config.js';

export const orderEvents = new EventEmitter();
orderEvents.setMaxListeners(1000);

const MIN = 60 * 1000;

export function buildSchedule(placedAt, prepMinutes, travelMinutes, speed = config.simSpeed) {
  const t0 = placedAt.getTime();
  const scale = (m) => (m * MIN) / speed;
  const accepted = t0 + scale(1);
  const preparing = accepted + scale(1);
  const outForDelivery = preparing + scale(prepMinutes);
  const delivered = outForDelivery + scale(travelMinutes);
  return [
    { status: 'ACCEPTED', at: new Date(accepted) },
    { status: 'PREPARING', at: new Date(preparing) },
    { status: 'OUT_FOR_DELIVERY', at: new Date(outForDelivery) },
    { status: 'DELIVERED', at: new Date(delivered) },
  ];
}

const FINAL = new Set(['DELIVERED', 'CANCELLED']);

/** Applies every transition that is due. Mutates and returns true if the order changed. */
export function applyDueTransitions(order, now = new Date()) {
  if (FINAL.has(order.status)) return false;
  const done = new Set(order.history.map((h) => h.status));
  let changed = false;
  for (const step of order.schedule) {
    if (step.at <= now && !done.has(step.status)) {
      order.history.push({ status: step.status, at: step.at });
      order.status = step.status;
      changed = true;
    }
  }
  return changed;
}

export async function advanceOrder(order, now = new Date()) {
  if (applyDueTransitions(order, now)) {
    await order.save();
    orderEvents.emit('update', order);
  }
  return order;
}

let timer = null;

export function startSimulator(intervalMs = 3000) {
  if (timer) return;
  timer = setInterval(async () => {
    try {
      const due = await Order.find({
        status: { $nin: [...FINAL] },
        schedule: { $elemMatch: { at: { $lte: new Date() } } },
      }).limit(200);
      for (const o of due) await advanceOrder(o);
    } catch (err) {
      console.error('[simulator]', err.message);
    }
  }, intervalMs);
  timer.unref?.();
}

export function stopSimulator() {
  clearInterval(timer);
  timer = null;
}
