// search_restaurants + get_menu. Everything returned here is already filtered/annotated for the user's
// diet and allergens, and restaurant text is sanitised.
import { Restaurant, Dish } from '../models/index.js';
import { AppError } from './errors.js';
import { safeDishFilter, checkDishForUser, dishAllergens } from './diet.js';
import { haversineKm, travelMinutes, round1 } from './eta.js';
import { sanitizeDescription } from './sanitize.js';
import { isAcceptingOrders } from './hours.js';

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'some', 'something', 'anything', 'food', 'from', 'me', 'for', 'and', 'with', 'please', 'order',
  'get', 'want', 'i', 'to', 'of', 'in', 'any', 'dish', 'dishes', 'meal', 'item', 'items',
  // descriptors that are not part of dish names (spice words are turned into filters below)
  'spicy', 'hot', 'teekha', 'tikha', 'mild', 'light', 'cheap', 'tasty', 'nice', 'good', 'best', 'quick', 'fast',
  'veg', 'vegetarian', 'nonveg', 'jain', 'lunch', 'dinner', 'breakfast', 'snack', 'snacks', 'food', 'khana', 'kuch',
]);
const SPICY = /\b(spicy|hot|teekha|tikha|extra spicy)\b/i;
const MILD = /\b(mild|not spicy|less spicy|non[- ]spicy|kam teekha)\b/i;

function queryWords(q) {
  return (q || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !STOP_WORDS.has(w));
}

/** Public, LLM-safe view of a restaurant. Raw description never leaves this module. */
export function publicRestaurant(r, address) {
  const { text, flagged } = sanitizeDescription(r.description);
  const out = {
    id: r._id,
    name: r.name,
    city: r.city,
    cuisine: r.cuisine,
    rating: r.rating,
    price_band: r.price_band,
    open_hours: r.open_hours,
    accepting_orders: isAcceptingOrders(r),
    description: text,
    description_flagged: flagged,
  };
  if (address) {
    out.distance_km = round1(haversineKm(r, address));
    out.travel_minutes = travelMinutes(r, address);
  }
  return out;
}

export function publicDish(d, user, restaurant, address) {
  const block = user ? checkDishForUser(user, d) : null;
  const out = {
    id: d._id,
    restaurant_id: d.restaurant_id,
    name: d.name,
    veg_type: d.veg_type,
    jain_friendly: d.jain_friendly,
    spice_level: d.spice_level,
    allergens: dishAllergens(d), // restaurant tags + allergens implied by the dish name
    price: d.price,
    prep_minutes: d.prep_minutes,
    rating: d.rating,
  };
  if (restaurant && address) out.eta_minutes = d.prep_minutes + travelMinutes(restaurant, address);
  if (user) {
    out.safe_for_you = !block;
    if (block) out.blocked_reason = block.message;
  }
  return out;
}

/**
 * Search restaurants in the user's city (or `city`). A restaurant is returned only if it has at least one
 * dish that matches the filters AND is safe for the user's diet and allergens.
 */
export async function searchRestaurants(user, filters = {}) {
  const f = { ...filters };
  // "spicy paneer" → query "paneer" + min_spice 4; "mild" → max_spice 2 (unless the caller set spice explicitly)
  if (f.query && SPICY.test(f.query) && !MILD.test(f.query) && !f.min_spice) f.min_spice = 4;
  if (f.query && MILD.test(f.query) && !f.max_spice) f.max_spice = 2;
  const city = f.city || user.address.city;
  const address = city === user.address.city ? user.address : null;

  const rFilter = { city };
  if (f.cuisine) rFilter.cuisine = new RegExp(`^${escapeRe(f.cuisine)}$`, 'i');
  if (f.min_rating) rFilter.rating = { $gte: f.min_rating };
  if (f.restaurant_id) rFilter._id = f.restaurant_id;
  let restaurants = await Restaurant.find(rFilter).lean();
  if (!f.include_closed) restaurants = restaurants.filter((r) => isAcceptingOrders(r));

  const dFilter = { ...safeDishFilter(user), restaurant_id: { $in: restaurants.map((r) => r._id) } };
  if (f.veg_only) dFilter.veg_type = 'veg';
  if (f.max_price) dFilter.price = { $lte: f.max_price };
  if (f.max_spice || f.min_spice) {
    dFilter.spice_level = {};
    if (f.min_spice) dFilter.spice_level.$gte = f.min_spice;
    if (f.max_spice) dFilter.spice_level.$lte = f.max_spice;
  }
  // Mongo filter uses the stored tags; checkDishForUser adds the name-based allergen layer.
  const dishes = (await Dish.find(dFilter).lean()).filter((d) => !checkDishForUser(user, d));

  const words = queryWords(f.query);
  const byRestaurant = new Map();
  for (const d of dishes) {
    if (!byRestaurant.has(d.restaurant_id)) byRestaurant.set(d.restaurant_id, []);
    byRestaurant.get(d.restaurant_id).push(d);
  }

  const results = [];
  for (const r of restaurants) {
    let candidates = byRestaurant.get(r._id) || [];
    if (words.length) {
      const rText = `${r.name} ${r.cuisine}`.toLowerCase();
      const nameMatch = restaurantNameMatches(r, words);
      // Restaurant name/cuisine match → all safe dishes qualify; otherwise dish names must contain every word.
      if (!nameMatch && !words.every((w) => rText.includes(w))) {
        candidates = candidates.filter((d) => words.every((w) => d.name.toLowerCase().includes(w)));
      }
    }
    if (!candidates.length) continue;

    const travel = address ? travelMinutes(r, address) : null;
    if (f.max_eta_minutes && travel !== null) {
      candidates = candidates.filter((d) => d.prep_minutes + travel <= f.max_eta_minutes);
      if (!candidates.length) continue;
    }
    candidates.sort((a, b) => b.rating - a.rating || a.price - b.price);
    const minPrep = Math.min(...candidates.map((d) => d.prep_minutes));
    results.push({
      ...publicRestaurant(r, address),
      eta_minutes: travel !== null ? minPrep + travel : null,
      matching_dishes: candidates.length,
      min_price: Math.min(...candidates.map((d) => d.price)),
      top_dishes: candidates.slice(0, 3).map((d) => ({
        id: d._id,
        name: d.name,
        price: d.price,
        spice_level: d.spice_level,
        veg_type: d.veg_type,
        eta_minutes: travel !== null ? d.prep_minutes + travel : null,
      })),
    });
  }

  const sort = f.sort_by || 'rating';
  const sorters = {
    rating: (a, b) => b.rating - a.rating,
    eta: (a, b) => (a.eta_minutes ?? 1e9) - (b.eta_minutes ?? 1e9),
    price: (a, b) => a.min_price - b.min_price,
    distance: (a, b) => (a.distance_km ?? 1e9) - (b.distance_km ?? 1e9),
  };
  results.sort(sorters[sort] || sorters.rating);
  const limit = Math.min(f.limit || 10, 30);
  const out = { city, count: results.length, restaurants: results.slice(0, limit) };
  if (!results.length) {
    out.hint = words.length
      ? `No safe dishes matched "${words.join(' ')}" with these filters in ${city}. Try a broader query, a cuisine, or fewer filters.`
      : `No safe dishes match these filters in ${city}. Try relaxing price, spice or ETA.`;
  }
  return out;
}

/**
 * Name matching for requests like "order from Spice House 7": all words appear in the name, the query is
 * the restaurant id ("r007"), or the query carries the restaurant's number ("7"). Every name in the dataset
 * ends with a unique number, and users often get the rest of the name wrong.
 */
function restaurantNameMatches(r, words) {
  const name = r.name.toLowerCase();
  if (words.every((w) => name.includes(w))) return true;
  if (words.includes(r._id.toLowerCase())) return true;
  const num = /(\d+)$/.exec(name)?.[1];
  return !!num && words.includes(num);
}

export async function getMenu(user, restaurantId, f = {}) {
  const r = await Restaurant.findById(restaurantId).lean();
  if (!r) throw new AppError('RESTAURANT_NOT_FOUND', `No restaurant with id ${restaurantId}.`, 404);
  const address = r.city === user.address.city ? user.address : null;
  let dishes = await Dish.find({ restaurant_id: r._id }).sort({ _id: 1 }).lean();
  let items = dishes.map((d) => publicDish(d, user, r, address));
  if (f.only_safe) items = items.filter((d) => d.safe_for_you);
  if (f.max_price) items = items.filter((d) => d.price <= f.max_price);
  if (f.veg_only) items = items.filter((d) => d.veg_type === 'veg');
  return {
    restaurant: publicRestaurant(r, address),
    delivers_to_you: !!address,
    dishes: items,
  };
}
