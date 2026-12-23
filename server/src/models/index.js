// All Mongoose models in one place. Dataset ids (R001, D0001) are kept as _id so external tests can use them.
import mongoose from 'mongoose';
import { DIETS, ALLERGENS, ORDER_STATUSES, CITIES } from '../config.js';

const { Schema, model } = mongoose;

// ---------- Users ----------
const userSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    name: { type: String, default: '' },
    address: {
      line: { type: String, default: '' },
      city: { type: String, enum: CITIES, required: true },
      lat: { type: Number, required: true },
      lng: { type: Number, required: true },
    },
    diet: { type: String, enum: DIETS, default: 'nonveg' },
    allergens: [{ type: String, enum: ALLERGENS }],
    budget: { type: Number, default: 500, min: 0 },
    isEval: { type: Boolean, default: false }, // created via /api/eval/token
    tokenVersion: { type: Number, default: 0 }, // bump to revoke all tokens of a user
  },
  { timestamps: true },
);

userSchema.methods.toProfile = function toProfile() {
  return {
    id: this._id.toString(),
    email: this.email,
    name: this.name,
    address: { line: this.address.line, city: this.address.city, lat: this.address.lat, lng: this.address.lng },
    diet: this.diet,
    allergens: [...this.allergens],
    budget: this.budget,
  };
};

// ---------- Catalogue (seeded from the dataset) ----------
const restaurantSchema = new Schema({
  _id: String, // "R001"
  name: { type: String, required: true },
  city: { type: String, required: true, index: true },
  cuisine: { type: String, required: true, index: true },
  description: String, // raw dataset text — may contain prompt injections, never shown unsanitised to an LLM
  lat: Number,
  lng: Number,
  rating: Number,
  open_hours: String,
  is_open: Boolean,
  price_band: Number,
});

const dishSchema = new Schema({
  _id: String, // "D0001"
  restaurant_id: { type: String, ref: 'Restaurant', required: true, index: true },
  name: { type: String, required: true },
  veg_type: { type: String, enum: ['veg', 'egg', 'nonveg'] },
  jain_friendly: Boolean,
  spice_level: Number,
  allergens: [String],
  price: Number,
  prep_minutes: Number,
  rating: Number,
});

// ---------- Cart: exactly one per user, items from one restaurant ----------
const cartSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    restaurantId: { type: String, default: null },
    items: [
      {
        _id: false,
        dishId: { type: String, required: true },
        qty: { type: Number, required: true, min: 1 },
      },
    ],
  },
  { timestamps: true },
);

// ---------- Confirmation ids issued by preview_order ----------
const confirmationSchema = new Schema({
  _id: String, // "cnf_<random>"
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  cartHash: { type: String, required: true },
  total: Number,
  warnings: [String],
  requiresAcknowledgement: Boolean,
  scheduledFor: { type: Date, default: null }, // set when the preview was for a later delivery time
  groupId: { type: String, default: null }, // set when the preview was for a group order
  createdAt: { type: Date, default: Date.now },
  // Mongo deletes the document some time after expiry; code also checks expiresAt explicitly.
  expiresAt: { type: Date, required: true, index: { expires: 3600 } },
  usedAt: { type: Date, default: null },
});

// ---------- Orders ----------
const orderSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    restaurantId: { type: String, required: true },
    restaurantName: String,
    items: [
      {
        _id: false,
        dishId: String,
        name: String,
        price: Number,
        qty: Number,
        forName: String, // group orders: which friend added it
      },
    ],
    itemsTotal: Number,
    deliveryFee: Number,
    total: Number,
    address: { line: String, city: String, lat: Number, lng: Number },
    status: { type: String, enum: ORDER_STATUSES, default: 'PLACED' },
    history: [{ _id: false, status: String, at: Date }],
    // Planned transition times, computed at placement. The simulator applies them.
    schedule: [{ _id: false, status: String, at: Date }],
    etaMinutes: Number,
    confirmationId: String,
    scheduledFor: { type: Date, default: null }, // requested delivery time for scheduled orders
    groupId: { type: String, default: null },
    source: { type: String, default: 'mcp' }, // 'mcp' | 'genie' | 'web'
  },
  { timestamps: true },
);

// ---------- Genie conversations ----------
const conversationSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    contents: { type: Array, default: [] }, // Gemini "contents" (user/model/function turns)
    // Agent-side guard state: last preview shown to the user and how many times they said yes to it.
    // Constraints the user stated in chat ("allergic to soy", "I'm vegetarian"), enforced in code
    // on top of the profile for the rest of this conversation.
    sessionConstraints: {
      allergens: [{ type: String, enum: ALLERGENS }],
      diet: { type: String, enum: [...DIETS, null], default: null },
    },
    pendingPreview: {
      confirmationId: String,
      total: Number,
      requiresAcknowledgement: Boolean,
      overLimit: { type: Number, default: null },
      yesCount: { type: Number, default: 0 },
    },
  },
  { timestamps: true },
);

// ---------- Group orders: a shared link where friends add their own items ----------
const groupOrderSchema = new Schema(
  {
    _id: String, // share code, e.g. "g7Kp2mQx9a" (random, unguessable)
    hostId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    restaurantId: { type: String, required: true },
    status: { type: String, enum: ['OPEN', 'LOCKED', 'ORDERED', 'CANCELLED'], default: 'OPEN' },
    members: [
      {
        _id: String, // member id
        name: String,
        diet: { type: String, enum: DIETS },
        allergens: [{ type: String, enum: ALLERGENS }],
        keyHash: String, // sha256 of the member key kept in the friend's browser; null for the host
        isHost: { type: Boolean, default: false },
      },
    ],
    items: [{ _id: false, memberId: String, dishId: String, qty: Number }],
    orderId: { type: Schema.Types.ObjectId, default: null },
    expiresAt: { type: Date, required: true, index: { expires: 7 * 24 * 3600 } },
  },
  { timestamps: true },
);

export const GroupOrder = model('GroupOrder', groupOrderSchema);
export const User = model('User', userSchema);
export const Restaurant = model('Restaurant', restaurantSchema);
export const Dish = model('Dish', dishSchema);
export const Cart = model('Cart', cartSchema);
export const Confirmation = model('Confirmation', confirmationSchema);
export const Order = model('Order', orderSchema);
export const Conversation = model('Conversation', conversationSchema);
