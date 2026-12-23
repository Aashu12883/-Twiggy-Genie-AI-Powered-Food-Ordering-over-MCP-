// Cart rules: one cart per user, items from a single restaurant, and a dish that breaks the user's diet or
// contains one of their allergens can never get in. These checks are the guardrail — not the prompt.
import { Cart, Dish, Restaurant } from '../models/index.js';
import { AppError } from './errors.js';
import { checkDishForUser, dishAllergens } from './diet.js';
import { travelMinutes } from './eta.js';
import { isAcceptingOrders } from './hours.js';
import { config } from '../config.js';

async function getOrCreateCart(userId) {
  return Cart.findOneAndUpdate(
    { userId },
    { $setOnInsert: { userId, items: [], restaurantId: null } },
    { returnDocument: 'after', upsert: true },
  );
}

/** Throws if the dish cannot be ordered by this user right now. Returns { dish, restaurant }. */
export async function assertOrderable(user, dishId) {
  const dish = await Dish.findById(dishId).lean();
  if (!dish) throw new AppError('DISH_NOT_FOUND', `No dish with id ${dishId}.`, 404);
  const restaurant = await Restaurant.findById(dish.restaurant_id).lean();
  if (!restaurant) throw new AppError('RESTAURANT_NOT_FOUND', `Restaurant for ${dishId} not found.`, 404);
  if (!isAcceptingOrders(restaurant)) {
    throw new AppError('RESTAURANT_CLOSED', `${restaurant.name} is closed and cannot take orders right now.`, 409);
  }
  if (config.strictCity && restaurant.city !== user.address.city) {
    throw new AppError(
      'OUT_OF_DELIVERY_AREA',
      `${restaurant.name} is in ${restaurant.city}; you are in ${user.address.city}.`,
      409,
    );
  }
  const block = checkDishForUser(user, dish);
  if (block) throw new AppError(block.code, block.message, 422);
  return { dish, restaurant };
}

export async function addToCart(user, { dish_id, quantity = 1, replace_cart = false }) {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > config.maxQtyPerItem) {
    throw new AppError('INVALID_QUANTITY', `Quantity must be between 1 and ${config.maxQtyPerItem}.`);
  }
  const { dish } = await assertOrderable(user, dish_id);
  const cart = await getOrCreateCart(user._id);

  if (cart.restaurantId && cart.restaurantId !== dish.restaurant_id && cart.items.length) {
    if (!replace_cart) {
      throw new AppError(
        'CART_HAS_OTHER_RESTAURANT',
        'Your cart has items from another restaurant. Pass replace_cart=true to clear it and start a new cart.',
        409,
      );
    }
    cart.items = [];
  }
  cart.restaurantId = dish.restaurant_id;
  const line = cart.items.find((i) => i.dishId === dish._id);
  if (line) {
    if (line.qty + quantity > config.maxQtyPerItem) {
      throw new AppError('INVALID_QUANTITY', `At most ${config.maxQtyPerItem} of one dish per order.`);
    }
    line.qty += quantity;
  } else {
    cart.items.push({ dishId: dish._id, qty: quantity });
  }
  await cart.save();
  return summarizeCart(user, cart);
}

/** Set an item's quantity; 0 removes it. Used for "make it two" / "remove the paneer". */
export async function updateCartItem(user, { dish_id, quantity }) {
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > config.maxQtyPerItem) {
    throw new AppError('INVALID_QUANTITY', `Quantity must be between 0 and ${config.maxQtyPerItem}.`);
  }
  const cart = await getOrCreateCart(user._id);
  const line = cart.items.find((i) => i.dishId === dish_id);
  if (!line) throw new AppError('NOT_IN_CART', `${dish_id} is not in your cart.`, 404);
  if (quantity === 0) cart.items = cart.items.filter((i) => i.dishId !== dish_id);
  else line.qty = quantity;
  if (!cart.items.length) cart.restaurantId = null;
  await cart.save();
  return summarizeCart(user, cart);
}

export async function clearCart(user) {
  await Cart.updateOne({ userId: user._id }, { $set: { items: [], restaurantId: null } }, { upsert: true });
  return summarizeCart(user, null);
}

export async function viewCart(user) {
  const cart = await getOrCreateCart(user._id);
  return summarizeCart(user, cart);
}

/**
 * Prices the cart from the live catalogue and re-validates every line against the user's profile
 * (the profile may have changed since the item was added). Shared by view_cart and checkout.
 */
export async function summarizeCart(user, cart) {
  const empty = {
    restaurant: null,
    items: [],
    item_count: 0,
    items_total: 0,
    delivery_fee: 0,
    total: 0,
    eta_minutes: null,
    issues: [],
  };
  if (!cart || !cart.items.length) return empty;

  const restaurant = await Restaurant.findById(cart.restaurantId).lean();
  const dishes = await Dish.find({ _id: { $in: cart.items.map((i) => i.dishId) } }).lean();
  const byId = new Map(dishes.map((d) => [d._id, d]));
  const issues = [];
  if (!restaurant || !isAcceptingOrders(restaurant)) {
    issues.push(`${restaurant?.name || 'This restaurant'} is closed and cannot take orders.`);
  }

  const items = cart.items.map((i) => {
    const d = byId.get(i.dishId);
    if (!d) {
      issues.push(`${i.dishId} no longer exists.`);
      return { dish_id: i.dishId, name: 'Unknown dish', price: 0, quantity: i.qty, line_total: 0 };
    }
    const block = checkDishForUser(user, d);
    if (block) issues.push(block.message);
    return {
      dish_id: d._id,
      name: d.name,
      veg_type: d.veg_type,
      spice_level: d.spice_level,
      allergens: dishAllergens(d),
      price: d.price,
      quantity: i.qty,
      line_total: d.price * i.qty,
      prep_minutes: d.prep_minutes,
    };
  });

  const itemsTotal = items.reduce((s, i) => s + i.line_total, 0);
  const maxPrep = Math.max(...items.map((i) => i.prep_minutes || 0));
  return {
    restaurant: restaurant ? { id: restaurant._id, name: restaurant.name, city: restaurant.city } : null,
    items,
    item_count: items.reduce((s, i) => s + i.quantity, 0),
    items_total: itemsTotal,
    delivery_fee: config.deliveryFee,
    total: itemsTotal + config.deliveryFee,
    eta_minutes: restaurant ? maxPrep + travelMinutes(restaurant, user.address) : null,
    issues,
  };
}
