// Central configuration. Every tunable number lives here so it is easy to find and explain.
import 'dotenv/config';

const env = process.env;

export const config = {
  port: Number(env.PORT || 4000),
  nodeEnv: env.NODE_ENV || 'development',
  isTest: env.NODE_ENV === 'test' || !!env.VITEST,
  mongoUri: env.MONGODB_URI || '',
  jwtSecret: env.JWT_SECRET || 'dev-only-secret-change-me',
  publicUrl: (env.PUBLIC_URL || `http://localhost:${env.PORT || 4000}`).replace(/\/+$/, ''),

  gemini: {
    apiKey: env.GEMINI_API_KEY || '',
    model: env.GEMINI_MODEL || 'gemini-3.1-flash-lite',
    // Empty = model default. Lower = faster and cheaper.
    thinkingBudget: env.GEMINI_THINKING_BUDGET ? Number(env.GEMINI_THINKING_BUDGET) : null,
    // Gemini 3.x: MINIMAL | LOW | MEDIUM | HIGH. Empty = model default.
    thinkingLevel: env.GEMINI_THINKING_LEVEL || '',
    // Tried in order when the main model is overloaded (503) or rate-limited (429).
    // Client-side requests/minute cap per model (free tier ≈ 15–30). 0 disables.
    requestsPerMinute: Number(env.GEMINI_RPM ?? 15),
    // Max time for one model step (including streaming) before retrying on the fallback model.
    stepTimeoutMs: Number(env.GEMINI_STEP_TIMEOUT_MS || 30000),
    fallbackModels: (env.GEMINI_FALLBACK_MODELS ?? 'gemini-3.5-flash-lite').split(',').map((s) => s.trim()).filter(Boolean),
    // USD per 1M tokens, used by the eval script to report cost. Update if the model changes.
    pricePerMInput: Number(env.GEMINI_PRICE_IN || 0.3),
    pricePerMOutput: Number(env.GEMINI_PRICE_OUT || 2.5),
  },

  // Business rules
  highValueThreshold: 2000, // ₹ — orders above this need an explicit second confirmation
  confirmationTtlMs: 10 * 60 * 1000, // preview_order confirmation ids expire after 10 minutes
  maxQtyPerItem: 20,
  // Scheduled orders: delivery time must be at least the ETA away and at most this many days ahead.
  maxScheduleDays: 7,
  // Group orders: shared-link carts that friends fill without an account.
  groupTtlHours: 24,
  groupMaxMembers: 12,
  groupMaxItems: 60,
  // ₹ flat. Default 0 so "under ₹300" means the same thing for dish price and order total.
  deliveryFee: Number(env.DELIVERY_FEE || 0),
  enforceOpenHours: env.ENFORCE_OPEN_HOURS === 'true',
  // When true, users can only order from restaurants in their own city. Off by default: the brief doesn't
  // require it and external tests use fixed ids (R001/D0001) with arbitrary profiles. Search is always city-scoped.
  strictCity: env.STRICT_CITY === 'true',

  // ETA model: travel minutes = handover + distanceKm / speed
  riderSpeedKmph: 20,
  handoverMinutes: 5,

  // Simulator: 1 = real time, 10 = 10x faster
  simSpeed: Number(env.SIM_SPEED || 10),

  // Token lifetimes
  webTokenTtl: '7d',
  mcpTokenTtl: '60d',
};

// Approximate city centres, used as the delivery location when a user has no exact coordinates.
export const CITY_CENTRES = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 },
};

export const CITIES = Object.keys(CITY_CENTRES);
export const DIETS = ['veg', 'eggetarian', 'jain', 'nonveg'];
export const ALLERGENS = ['gluten', 'tree_nut', 'peanut', 'soy', 'dairy', 'egg', 'shellfish'];
export const ORDER_STATUSES = ['SCHEDULED', 'PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'];
