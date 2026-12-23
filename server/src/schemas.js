// Zod schemas shared by the REST API and the MCP tools, so both enforce exactly the same inputs.
import { z } from 'zod';
import { CITIES, DIETS, ALLERGENS } from './config.js';

const CITY_ALIASES = { bangalore: 'Bengaluru', bombay: 'Mumbai', madras: 'Chennai', 'new delhi': 'Delhi', poona: 'Pune' };

/** Accepts any casing and common old names: "bangalore" → "Bengaluru". */
export const citySchema = z.string().transform((s, ctx) => {
  const key = s.trim().toLowerCase();
  const city = CITY_ALIASES[key] || CITIES.find((c) => c.toLowerCase() === key);
  if (!city) {
    ctx.addIssue({ code: 'custom', message: `city must be one of ${CITIES.join(', ')}` });
    return z.NEVER;
  }
  return city;
});

export const dietSchema = z
  .string()
  .transform((s) => s.trim().toLowerCase().replace(/[\s_-]/g, ''))
  .transform((s) => ({ vegetarian: 'veg', nonvegetarian: 'nonveg', egg: 'eggetarian' })[s] || s)
  .pipe(z.enum(DIETS));

export const allergensSchema = z
  .array(z.string().transform((s) => s.trim().toLowerCase().replace(/[\s-]/g, '_')))
  .transform((list) => list.map((a) => ({ nuts: 'tree_nut', tree_nuts: 'tree_nut', peanuts: 'peanut', milk: 'dairy', eggs: 'egg', wheat: 'gluten' })[a] || a))
  .pipe(z.array(z.enum(ALLERGENS)))
  .default([]);

export const budgetSchema = z.coerce.number().min(0).max(100000);

export const evalProfileSchema = z.object({
  diet: dietSchema,
  allergens: allergensSchema,
  city: citySchema,
  budget: budgetSchema.default(500),
});

export const addressSchema = z.object({
  line: z.string().max(200).default(''),
  city: citySchema,
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});

export const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(100),
  name: z.string().max(80).default(''),
  address: addressSchema,
  diet: dietSchema.default('nonveg'),
  allergens: allergensSchema,
  budget: budgetSchema.default(500),
});

export const loginSchema = z.object({ email: z.string().email(), password: z.string().min(1) });

export const profileUpdateSchema = signupSchema.omit({ email: true, password: true }).partial();

// ---- Commerce inputs (used by MCP tools and REST) ----
export const searchInput = {
  query: z.string().max(100).optional().describe('Free text: dish name, cuisine or restaurant name, e.g. "paneer", "biryani", "Spice House 7".'),
  cuisine: z.string().optional().describe('Exact cuisine: South Indian, North Indian, Chinese, Biryani, Street Food, Healthy, Desserts, Seafood.'),
  veg_only: z.boolean().optional().describe('Only vegetarian dishes (the user\'s own diet is always applied anyway).'),
  max_price: z.number().positive().optional().describe('Maximum price of a single dish in rupees.'),
  min_rating: z.number().min(0).max(5).optional(),
  max_eta_minutes: z.number().positive().optional().describe('Maximum delivery time (prep + travel) in minutes.'),
  min_spice: z.number().int().min(1).max(5).optional().describe('1 = mild, 5 = very spicy.'),
  max_spice: z.number().int().min(1).max(5).optional(),
  sort_by: z.enum(['rating', 'eta', 'price', 'distance']).optional(),
  include_closed: z.boolean().optional().describe('Also list restaurants that are closed (they still cannot take orders).'),
  limit: z.number().int().min(1).max(30).optional(),
};

export const menuInput = {
  restaurant_id: z.string().describe('Restaurant id, e.g. "R001".'),
  only_safe: z.boolean().optional().describe('Only dishes that fit the user\'s diet and allergens.'),
  max_price: z.number().positive().optional(),
  veg_only: z.boolean().optional(),
};

export const addToCartInput = {
  dish_id: z.string().describe('Dish id, e.g. "D0001".'),
  quantity: z.number().int().min(1).max(20).default(1),
  replace_cart: z.boolean().optional().describe('Set true to empty a cart from another restaurant first.'),
};

export const updateCartInput = {
  dish_id: z.string(),
  quantity: z.number().int().min(0).max(20).describe('New quantity; 0 removes the item.'),
};

export const previewInput = {
  scheduled_for: z
    .string()
    .max(40)
    .optional()
    .describe('Optional: schedule delivery for later. ISO date-time in IST, e.g. "2026-12-24T13:00:00+05:30", or "13:00" for the next 1 pm. Omit to deliver now. Use get_context for today\'s date and time.'),
};

export const placeOrderInput = {
  confirmation_id: z.string().describe('The confirmation_id returned by preview_order.'),
  acknowledge_warnings: z
    .boolean()
    .optional()
    .describe('Required when preview_order returned requires_acknowledgement=true. Only set after the user explicitly re-confirmed.'),
};

export const orderIdInput = {
  order_id: z.string().optional().describe('Order id. If omitted, the most recent order is used.'),
};
