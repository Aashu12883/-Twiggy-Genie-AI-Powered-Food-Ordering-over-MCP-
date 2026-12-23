// Group orders (bonus): the host opens a shared link for one restaurant, friends join with a name, their own
// diet and allergens, and add items. Only the host can check out, and checkout uses the same
// preview → confirmation id → place flow as a personal order.
//
// Guardrails (code, not prompt):
//   - every friend's item is checked against THAT friend's diet and allergens, and re-checked at preview,
//   - friends authenticate with a random member key (only its hash is stored) and can only edit their own items,
//   - only the host (a signed-in user) can lock, preview, place or cancel,
//   - the confirmation id is bound to the exact group items, so a friend adding something after the host's
//     preview invalidates it (CART_CHANGED), and it can't be used for a personal order or another group.
import crypto from 'node:crypto';
import { Confirmation, Dish, GroupOrder, Order, Restaurant, User } from '../models/index.js';
import { AppError } from './errors.js';
import { checkDishForUser, dishAllergens } from './diet.js';
import { travelMinutes } from './eta.js';
import { isAcceptingOrders } from './hours.js';
import { createOrder, publicOrder } from './checkout.js';
import { advanceOrder } from './simulator.js';
import { config, DIETS } from '../config.js';

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
// Invite codes are short enough to read out or type: "g" + 8 characters without look-alikes (0/O, 1/I/L).
// 31^8 ≈ 850 billion combinations; join and item endpoints are rate-limited.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newCode = () => `g${[...crypto.randomBytes(8)].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('')}`;

/** Accepts the code as typed or pasted: "G7KP2MQX", "g7kp-2mqx", or the whole share link. */
export function normalizeCode(input) {
  let s = String(input || '').trim();
  const fromLink = /\/g\/([A-Za-z0-9-]+)/.exec(s);
  if (fromLink) s = fromLink[1];
  s = s.replace(/[\s-]/g, '');
  if (/^g/i.test(s) && s.length > 8) s = s.slice(1);
  return s ? `g${s.toUpperCase()}` : '';
}

export async function loadGroup(code) {
  const valid = (c) => typeof c === 'string' && /^g[A-Za-z0-9]{6,16}$/.test(c);
  let group = valid(code) ? await GroupOrder.findById(code) : null;
  const normal = normalizeCode(code);
  if (!group && normal !== code && valid(normal)) group = await GroupOrder.findById(normal);
  if (!group) throw new AppError('GROUP_NOT_FOUND', 'This group order link is invalid or has expired.', 404);
  if (group.expiresAt <= new Date() && group.status !== 'ORDERED') {
    throw new AppError('GROUP_NOT_FOUND', 'This group order link has expired.', 404);
  }
  return group;
}

/**
 * Works out who is calling: the host (signed-in user who created the group) or a friend (member key).
 * Returns the member subdocument or null.
 */
function identify(group, { user, memberKey }) {
  if (user && group.hostId.equals(user._id)) return group.members.find((m) => m.isHost) || null;
  if (memberKey) {
    const hash = sha256(String(memberKey));
    return group.members.find((m) => m.keyHash && m.keyHash === hash) || null;
  }
  return null;
}

function requireHost(group, who) {
  if (!who?.isHost) throw new AppError('HOST_ONLY', 'Only the person who started this group order can do that.', 403);
}

function requireOpen(group) {
  if (group.status === 'LOCKED') throw new AppError('GROUP_LOCKED', 'The host has locked this group order for checkout.', 409);
  if (group.status !== 'OPEN') throw new AppError('GROUP_CLOSED', `This group order is ${group.status.toLowerCase()}.`, 409);
}

export async function createGroup(user, { restaurant_id }) {
  const restaurant = await Restaurant.findById(restaurant_id).lean();
  if (!restaurant) throw new AppError('RESTAURANT_NOT_FOUND', `No restaurant ${restaurant_id}.`, 404);
  if (!isAcceptingOrders(restaurant)) {
    throw new AppError('RESTAURANT_CLOSED', `${restaurant.name} is closed and cannot take orders right now.`, 409);
  }
  const profile = user.toProfile();
  const group = await GroupOrder.create({
    _id: newCode(),
    hostId: user._id,
    restaurantId: restaurant._id,
    members: [{ _id: 'host', name: profile.name || 'Host', diet: profile.diet, allergens: profile.allergens, keyHash: null, isHost: true }],
    items: [],
    expiresAt: new Date(Date.now() + config.groupTtlHours * 3600 * 1000),
  });
  return groupView(group, { user });
}

export async function joinGroup(code, { name, diet, allergens = [] }) {
  const group = await loadGroup(code);
  requireOpen(group);
  if (group.members.length >= config.groupMaxMembers) {
    throw new AppError('GROUP_FULL', `A group order can have at most ${config.groupMaxMembers} people.`, 409);
  }
  if (!DIETS.includes(diet)) throw new AppError('VALIDATION_ERROR', `diet must be one of ${DIETS.join(', ')}.`, 400);
  const memberKey = crypto.randomBytes(24).toString('hex');
  const memberId = `m${crypto.randomBytes(5).toString('hex')}`;
  group.members.push({ _id: memberId, name: name.trim().slice(0, 40) || 'Friend', diet, allergens, keyHash: sha256(memberKey), isHost: false });
  await group.save();
  return { member_id: memberId, member_key: memberKey, group: await groupView(group, { memberKey }) };
}

/** Sets this member's quantity of a dish (adds when `add` is true). quantity 0 removes it. */
export async function setGroupItem(code, auth, { dish_id, quantity, add = false }) {
  const group = await loadGroup(code);
  const who = identify(group, auth);
  if (!who) throw new AppError('NOT_A_MEMBER', 'Join this group order first.', 403);
  requireOpen(group);
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > config.maxQtyPerItem) {
    throw new AppError('INVALID_QUANTITY', `Quantity must be between 0 and ${config.maxQtyPerItem}.`);
  }
  const line = group.items.find((i) => i.memberId === who._id && i.dishId === dish_id);
  const newQty = add ? (line?.qty || 0) + quantity : quantity;
  if (newQty > config.maxQtyPerItem) throw new AppError('INVALID_QUANTITY', `At most ${config.maxQtyPerItem} of one dish.`);

  if (newQty > 0) {
    const dish = await Dish.findById(dish_id).lean();
    if (!dish || dish.restaurant_id !== group.restaurantId) {
      throw new AppError('DISH_NOT_FOUND', `${dish_id} is not on this restaurant's menu.`, 404);
    }
    // The friend's own diet and allergens — not the host's.
    const block = checkDishForUser(who, dish);
    if (block) throw new AppError(block.code, block.message.replace('your', `${who.name}'s`), 422);
  }
  if (line && newQty === 0) group.items = group.items.filter((i) => i !== line);
  else if (line) line.qty = newQty;
  else if (newQty > 0) {
    const count = group.items.reduce((s, i) => s + i.qty, 0);
    if (count + newQty > config.groupMaxItems) throw new AppError('GROUP_FULL', `A group order can have at most ${config.groupMaxItems} items.`, 409);
    group.items.push({ memberId: who._id, dishId: dish_id, qty: newQty });
  }
  await group.save();
  return groupView(group, auth);
}

export async function setGroupStatus(code, auth, status) {
  const group = await loadGroup(code);
  requireHost(group, identify(group, auth));
  const allowed = { LOCKED: ['OPEN'], OPEN: ['LOCKED'], CANCELLED: ['OPEN', 'LOCKED'] }[status] || [];
  if (!allowed.includes(group.status)) {
    throw new AppError('GROUP_CLOSED', `Can't change a ${group.status.toLowerCase()} group order to ${status.toLowerCase()}.`, 409);
  }
  group.status = status;
  await group.save();
  return groupView(group, auth);
}

/** Prices the group from the live catalogue and re-validates every line against its member's profile. */
async function summarizeGroup(group, host) {
  const restaurant = await Restaurant.findById(group.restaurantId).lean();
  const dishes = await Dish.find({ _id: { $in: group.items.map((i) => i.dishId) } }).lean();
  const byId = new Map(dishes.map((d) => [d._id, d]));
  const members = new Map(group.members.map((m) => [m._id, m]));
  const issues = [];
  if (!restaurant || !isAcceptingOrders(restaurant)) issues.push(`${restaurant?.name || 'This restaurant'} is closed and cannot take orders.`);

  const lines = group.items.map((i) => {
    const d = byId.get(i.dishId);
    const m = members.get(i.memberId);
    if (!d || !m) {
      issues.push(`${i.dishId} is no longer available.`);
      return { member_id: i.memberId, member_name: m?.name || '?', dish_id: i.dishId, name: 'Unavailable', price: 0, quantity: i.qty, line_total: 0, prep_minutes: 0, allergens: [] };
    }
    const block = checkDishForUser(m, d);
    if (block) issues.push(`${m.name}: ${block.message}`);
    return {
      member_id: m._id,
      member_name: m.name,
      dish_id: d._id,
      name: d.name,
      veg_type: d.veg_type,
      allergens: dishAllergens(d),
      price: d.price,
      quantity: i.qty,
      line_total: d.price * i.qty,
      prep_minutes: d.prep_minutes,
    };
  });

  const itemsTotal = lines.reduce((s, l) => s + l.line_total, 0);
  const split = group.members
    .map((m) => ({ member_id: m._id, name: m.name, is_host: m.isHost, subtotal: lines.filter((l) => l.member_id === m._id).reduce((s, l) => s + l.line_total, 0) }))
    .filter((s) => s.subtotal > 0 || s.is_host);
  const maxPrep = lines.length ? Math.max(...lines.map((l) => l.prep_minutes || 0)) : 0;
  const address = host?.address || null;
  return {
    restaurant: restaurant ? { id: restaurant._id, name: restaurant.name, city: restaurant.city, cuisine: restaurant.cuisine, accepting_orders: isAcceptingOrders(restaurant) } : null,
    items: lines,
    item_count: lines.reduce((s, l) => s + l.quantity, 0),
    items_total: itemsTotal,
    delivery_fee: lines.length ? config.deliveryFee : 0,
    total: itemsTotal + (lines.length ? config.deliveryFee : 0),
    eta_minutes: restaurant && address && lines.length ? maxPrep + travelMinutes(restaurant, address) : null,
    split,
    issues,
  };
}

function groupHash(group, summary, host) {
  const payload = JSON.stringify({
    g: group._id,
    items: summary.items.map((l) => [l.member_id, l.dish_id, l.quantity, l.price]).sort(),
    total: summary.total,
    addr: [host.address.line, host.address.lat, host.address.lng],
  });
  return sha256(payload);
}

export async function groupView(group, auth = {}) {
  const who = identify(group, auth);
  const host = who?.isHost ? auth.user : null;
  const summary = await summarizeGroup(group, host || (await hostUser(group)));
  let order = null;
  if (group.orderId && who?.isHost) {
    const o = await Order.findById(group.orderId);
    if (o) order = publicOrder(await advanceOrder(o));
  } else if (group.orderId) {
    const o = await Order.findById(group.orderId).lean();
    if (o) order = { order_id: o._id.toString(), status: o.status, total: o.total };
  }
  return {
    code: group._id,
    invite_code: group._id.toUpperCase(), // what people read out / type on the Join page
    share_url: `${config.publicUrl}/g/${group._id}`,
    status: group.status,
    expires_at: group.expiresAt.toISOString(),
    host_name: group.members.find((m) => m.isHost)?.name || 'Host',
    members: group.members.map((m) => ({ id: m._id, name: m.name, is_host: m.isHost, diet: m.diet })),
    you: who ? { member_id: who._id, name: who.name, is_host: who.isHost, diet: who.diet, allergens: [...who.allergens] } : null,
    ...summary,
    order,
  };
}

const hostUser = (group) => User.findById(group.hostId);

/** Menu for the group's restaurant, with safe_for_you computed for the caller's own diet and allergens. */
export async function groupMenu(code, auth) {
  const group = await loadGroup(code);
  const who = identify(group, auth);
  const dishes = await Dish.find({ restaurant_id: group.restaurantId }).sort({ rating: -1 }).lean();
  return {
    dishes: dishes.map((d) => {
      const block = who ? checkDishForUser(who, d) : null;
      return {
        id: d._id,
        name: d.name,
        veg_type: d.veg_type,
        spice_level: d.spice_level,
        allergens: dishAllergens(d),
        price: d.price,
        rating: d.rating,
        safe_for_you: who ? !block : null,
        blocked_reason: block?.message,
      };
    }),
  };
}

export async function previewGroup(code, auth) {
  const group = await loadGroup(code);
  requireHost(group, identify(group, auth));
  if (!['OPEN', 'LOCKED'].includes(group.status)) throw new AppError('GROUP_CLOSED', `This group order is ${group.status.toLowerCase()}.`, 409);
  const host = auth.user;
  const summary = await summarizeGroup(group, host);
  if (!summary.items.length) throw new AppError('CART_EMPTY', 'Nobody has added anything yet.', 409);
  if (summary.issues.length) {
    throw new AppError('CART_INVALID', `Group order cannot be placed: ${summary.issues.join(' ')}`, 409, { issues: summary.issues });
  }
  // Group totals are naturally above one person's budget, so only the ₹2,000 high-value rule applies here.
  const warnings = summary.total > config.highValueThreshold
    ? [`HIGH_VALUE: total ₹${summary.total} is above ₹${config.highValueThreshold}. Confirm this amount again.`]
    : [];
  const id = `cnf_${crypto.randomBytes(12).toString('hex')}`;
  const expiresAt = new Date(Date.now() + config.confirmationTtlMs);
  await Confirmation.create({
    _id: id,
    userId: host._id,
    groupId: group._id,
    cartHash: groupHash(group, summary, host),
    total: summary.total,
    warnings,
    requiresAcknowledgement: warnings.length > 0,
    expiresAt,
  });
  return { confirmation_id: id, expires_at: expiresAt.toISOString(), ...summary, deliver_to: host.toProfile().address, warnings, requires_acknowledgement: warnings.length > 0 };
}

export async function placeGroup(code, auth, { confirmation_id, acknowledge_warnings = false }) {
  const group = await loadGroup(code);
  requireHost(group, identify(group, auth));
  const host = auth.user;
  const conf = await Confirmation.findOne({ _id: confirmation_id, userId: host._id, groupId: group._id }).lean();
  if (!conf) throw new AppError('CONFIRMATION_INVALID', 'Unknown confirmation_id. Preview the group order first.', 403);
  if (conf.usedAt || group.status === 'ORDERED') throw new AppError('CONFIRMATION_USED', 'This group order was already placed.', 409);
  if (conf.expiresAt <= new Date()) throw new AppError('CONFIRMATION_EXPIRED', 'The preview expired. Preview again.', 410);
  if (conf.requiresAcknowledgement && !acknowledge_warnings) {
    throw new AppError('ACKNOWLEDGEMENT_REQUIRED', `Please confirm: ${conf.warnings.join(' ')}`, 409, { warnings: conf.warnings });
  }
  if (!['OPEN', 'LOCKED'].includes(group.status)) throw new AppError('GROUP_CLOSED', `This group order is ${group.status.toLowerCase()}.`, 409);
  const summary = await summarizeGroup(group, host);
  if (summary.issues.length) throw new AppError('CART_INVALID', `Group order cannot be placed: ${summary.issues.join(' ')}`, 409);
  if (groupHash(group, summary, host) !== conf.cartHash) {
    throw new AppError('CART_CHANGED', 'Someone changed the group order after your preview. Preview again.', 409);
  }
  const claimed = await Confirmation.findOneAndUpdate(
    { _id: confirmation_id, usedAt: null, expiresAt: { $gt: new Date() } },
    { $set: { usedAt: new Date() } },
  );
  if (!claimed) throw new AppError('CONFIRMATION_USED', 'This group order was already placed.', 409);

  const order = await createOrder(host, summary, {
    confirmationId: confirmation_id,
    source: 'group',
    groupId: group._id,
    items: summary.items.map((l) => ({ dishId: l.dish_id, name: l.name, price: l.price, qty: l.quantity, forName: l.member_name })),
  });
  group.status = 'ORDERED';
  group.orderId = order._id;
  await group.save();
  return { order: publicOrder(order), group: await groupView(group, auth) };
}
