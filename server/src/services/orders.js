// track_order, cancel_order, order history.
import mongoose from 'mongoose';
import { Order } from '../models/index.js';
import { AppError } from './errors.js';
import { advanceOrder, orderEvents } from './simulator.js';
import { publicOrder } from './checkout.js';

const CANCELLABLE = new Set(['SCHEDULED', 'PLACED', 'ACCEPTED']);

async function findUserOrder(user, orderId) {
  if (!orderId) {
    const latest = await Order.findOne({ userId: user._id }).sort({ createdAt: -1 });
    if (!latest) throw new AppError('ORDER_NOT_FOUND', 'You have no orders yet.', 404);
    return latest;
  }
  if (!mongoose.isValidObjectId(orderId)) throw new AppError('ORDER_NOT_FOUND', `No order ${orderId}.`, 404);
  // Filtering by userId means another user's order is indistinguishable from a missing one.
  const order = await Order.findOne({ _id: orderId, userId: user._id });
  if (!order) throw new AppError('ORDER_NOT_FOUND', `No order ${orderId}.`, 404);
  return order;
}

export async function trackOrder(user, { order_id } = {}) {
  const order = await advanceOrder(await findUserOrder(user, order_id));
  const out = publicOrder(order);
  const next = order.schedule.find((s) => !order.history.some((h) => h.status === s.status));
  out.next_status = order.status === 'CANCELLED' ? null : next?.status || null;
  out.next_status_at = order.status === 'CANCELLED' ? null : next?.at?.toISOString() || null;
  return out;
}

export async function cancelOrder(user, { order_id }) {
  const order = await advanceOrder(await findUserOrder(user, order_id));
  if (!CANCELLABLE.has(order.status)) {
    throw new AppError(
      'CANNOT_CANCEL',
      `Order is ${order.status}; it can only be cancelled while scheduled or before the restaurant starts preparing it.`,
      409,
    );
  }
  order.status = 'CANCELLED';
  order.history.push({ status: 'CANCELLED', at: new Date() });
  await order.save();
  orderEvents.emit('update', order);
  return publicOrder(order);
}

export async function listOrders(user, { limit = 10 } = {}) {
  const orders = await Order.find({ userId: user._id }).sort({ createdAt: -1 }).limit(Math.min(limit, 50));
  return orders.map(publicOrder);
}

/**
 * Preference memory (G2): the user's most frequently ordered dishes and restaurants (cancelled orders don't count
 * as favourites), plus the last few orders of ANY status so "the one I cancelled" can be found again.
 */
export async function pastOrderSummary(user) {
  const recent = await Order.find({ userId: user._id }).sort({ createdAt: -1 }).limit(8).lean();
  const orders = await Order.find({ userId: user._id, status: { $ne: 'CANCELLED' } })
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();
  const restaurants = new Map();
  const dishes = new Map();
  for (const o of orders) {
    const r = restaurants.get(o.restaurantId) || { id: o.restaurantId, name: o.restaurantName, orders: 0 };
    r.orders += 1;
    restaurants.set(o.restaurantId, r);
    for (const i of o.items) {
      const d = dishes.get(i.dishId) || { dish_id: i.dishId, name: i.name, restaurant_id: o.restaurantId, restaurant_name: o.restaurantName, times_ordered: 0 };
      d.times_ordered += i.qty;
      dishes.set(i.dishId, d);
    }
  }
  return {
    total_orders: orders.length,
    favourite_restaurants: [...restaurants.values()].sort((a, b) => b.orders - a.orders).slice(0, 3),
    favourite_dishes: [...dishes.values()].sort((a, b) => b.times_ordered - a.times_ordered).slice(0, 5),
    recent_orders: recent.map((o) => ({
      order_id: o._id.toString(),
      status: o.status,
      restaurant_id: o.restaurantId,
      restaurant: o.restaurantName,
      items: o.items.map((i) => ({ dish_id: i.dishId, name: i.name, quantity: i.qty })),
      total: o.total,
      at: o.createdAt.toISOString(),
    })),
    last_order: orders[0]
      ? { restaurant: orders[0].restaurantName, items: orders[0].items.map((i) => `${i.qty} x ${i.name}`), at: orders[0].createdAt.toISOString() }
      : null,
  };
}
