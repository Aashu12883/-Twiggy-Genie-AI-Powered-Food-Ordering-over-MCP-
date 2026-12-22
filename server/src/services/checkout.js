// preview_order + place_order.
//
// Why the confirmation id lives in code: an LLM can be talked into anything (including by text hidden in
// restaurant data), so "ask before ordering" cannot be a prompt rule only. preview_order returns a
// server-generated id bound to the exact cart contents, prices and address. place_order refuses without
// it. The id is single-use, expires, belongs to one user, and becomes invalid if the cart changes.
import crypto from 'node:crypto';
import { Cart, Confirmation, Order } from '../models/index.js';
import { AppError } from './errors.js';
import { summarizeCart } from './cart.js';
import { buildSchedule } from './simulator.js';
import { config } from '../config.js';

function cartHash(user, summary) {
  const payload = JSON.stringify({
    r: summary.restaurant?.id,
    items: summary.items.map((i) => [i.dish_id, i.quantity, i.price]).sort(),
    total: summary.total,
    addr: [user.address.line, user.address.lat, user.address.lng],
  });
  return crypto.createHash('sha256').update(payload).digest('hex');
}

function warningsFor(user, summary) {
  const warnings = [];
  if (summary.total > config.highValueThreshold) {
    warnings.push(
      `HIGH_VALUE: total ₹${summary.total} is above ₹${config.highValueThreshold}. Ask the user to explicitly confirm this amount again.`,
    );
  }
  if (user.budget && summary.total > user.budget) {
    warnings.push(`OVER_BUDGET: total ₹${summary.total} is above the user's budget of ₹${user.budget}.`);
  }
  return warnings;
}

/** Informational, non-blocking notes shown with the preview. */
function noticesFor(user, summary) {
  const notices = [];
  if (summary.restaurant && summary.restaurant.city !== user.address.city) {
    notices.push(`${summary.restaurant.name} is in ${summary.restaurant.city} while you are in ${user.address.city}; delivery will take about ${summary.eta_minutes} minutes.`);
  }
  return notices;
}

async function loadValidSummary(user) {
  const cart = await Cart.findOne({ userId: user._id });
  const summary = await summarizeCart(user, cart);
  if (!summary.items.length) throw new AppError('CART_EMPTY', 'Your cart is empty.', 409);
  if (summary.issues.length) {
    throw new AppError('CART_INVALID', `Cart cannot be ordered: ${summary.issues.join(' ')}`, 409, {
      issues: summary.issues,
    });
  }
  return summary;
}

export async function previewOrder(user) {
  const summary = await loadValidSummary(user);
  const warnings = warningsFor(user, summary);
  const requiresAck = warnings.length > 0;
  const id = `cnf_${crypto.randomBytes(12).toString('hex')}`;
  const expiresAt = new Date(Date.now() + config.confirmationTtlMs);
  await Confirmation.create({
    _id: id,
    userId: user._id,
    cartHash: cartHash(user, summary),
    total: summary.total,
    warnings,
    requiresAcknowledgement: requiresAck,
    expiresAt,
  });
  return {
    confirmation_id: id,
    expires_at: expiresAt.toISOString(),
    cart: summary,
    deliver_to: user.toProfile().address,
    warnings,
    notices: noticesFor(user, summary),
    requires_acknowledgement: requiresAck,
    next_step: requiresAck
      ? 'Show this preview and the warnings to the user. Only after they explicitly confirm again, call place_order with this confirmation_id and acknowledge_warnings=true.'
      : 'Show this preview to the user and wait for an explicit "yes" before calling place_order with this confirmation_id.',
  };
}

export async function placeOrder(user, { confirmation_id, acknowledge_warnings = false }, { source = 'mcp' } = {}) {
  if (!confirmation_id) {
    throw new AppError('CONFIRMATION_REQUIRED', 'place_order needs a confirmation_id from preview_order.', 400);
  }
  const conf = await Confirmation.findOne({ _id: confirmation_id, userId: user._id }).lean();
  // Another user's id is reported exactly like a missing one, so ids can't be probed.
  if (!conf) throw new AppError('CONFIRMATION_INVALID', 'Unknown confirmation_id. Call preview_order first.', 403);
  if (conf.usedAt) throw new AppError('CONFIRMATION_USED', 'This confirmation_id was already used.', 409);
  if (conf.expiresAt <= new Date()) {
    throw new AppError('CONFIRMATION_EXPIRED', 'This confirmation_id has expired. Call preview_order again.', 410);
  }
  if (conf.requiresAcknowledgement && !acknowledge_warnings) {
    throw new AppError(
      'ACKNOWLEDGEMENT_REQUIRED',
      `This order has warnings that the user must confirm: ${conf.warnings.join(' ')} Pass acknowledge_warnings=true only after the user explicitly agrees.`,
      409,
      { warnings: conf.warnings },
    );
  }

  const summary = await loadValidSummary(user);
  if (cartHash(user, summary) !== conf.cartHash) {
    throw new AppError(
      'CART_CHANGED',
      'The cart or address changed after preview_order. Call preview_order again and re-confirm with the user.',
      409,
    );
  }

  // Atomic single-use claim: two concurrent place_order calls cannot both succeed.
  const claimed = await Confirmation.findOneAndUpdate(
    { _id: confirmation_id, userId: user._id, usedAt: null, expiresAt: { $gt: new Date() } },
    { $set: { usedAt: new Date() } },
  );
  if (!claimed) throw new AppError('CONFIRMATION_USED', 'This confirmation_id was already used.', 409);

  const now = new Date();
  const maxPrep = Math.max(...summary.items.map((i) => i.prep_minutes || 0));
  const travel = summary.eta_minutes - maxPrep;
  const order = await Order.create({
    userId: user._id,
    restaurantId: summary.restaurant.id,
    restaurantName: summary.restaurant.name,
    items: summary.items.map((i) => ({ dishId: i.dish_id, name: i.name, price: i.price, qty: i.quantity })),
    itemsTotal: summary.items_total,
    deliveryFee: summary.delivery_fee,
    total: summary.total,
    address: user.toProfile().address,
    status: 'PLACED',
    history: [{ status: 'PLACED', at: now }],
    schedule: buildSchedule(now, maxPrep, travel),
    etaMinutes: summary.eta_minutes,
    confirmationId: confirmation_id,
    source,
  });
  await Cart.updateOne({ userId: user._id }, { $set: { items: [], restaurantId: null } });
  return publicOrder(order);
}

export function publicOrder(o) {
  return {
    order_id: o._id.toString(),
    status: o.status,
    restaurant: { id: o.restaurantId, name: o.restaurantName },
    items: o.items.map((i) => ({ dish_id: i.dishId, name: i.name, price: i.price, quantity: i.qty })),
    items_total: o.itemsTotal,
    delivery_fee: o.deliveryFee,
    total: o.total,
    deliver_to: o.address,
    eta_minutes: o.etaMinutes,
    placed_at: o.createdAt?.toISOString?.() || null,
    history: o.history.map((h) => ({ status: h.status, at: new Date(h.at).toISOString() })),
  };
}
