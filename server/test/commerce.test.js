import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { setup, teardown, evalUser, mcpClient } from './helpers.js';
import { Confirmation, Order } from '../src/models/index.js';
import { applyDueTransitions } from '../src/services/simulator.js';
import dishes from '../data/dishes.json' with { type: 'json' };
import restaurants from '../data/restaurants.json' with { type: 'json' };

const rById = new Map(restaurants.map((r) => [r.id, r]));
const find = (pred) => dishes.find((d) => pred(d, rById.get(d.restaurant_id)));

let app;
beforeAll(async () => {
  app = await setup();
});
afterAll(teardown);

describe('auth + eval token', () => {
  it('POST /api/eval/token creates a user with the given profile', async () => {
    const res = await request(app)
      .post('/api/eval/token')
      .send({ diet: 'jain', allergens: ['gluten'], city: 'Delhi', budget: 700 });
    expect(res.status).toBe(201);
    expect(typeof res.body.token).toBe('string');
    const me = await request(app).get('/api/me').set('Authorization', `Bearer ${res.body.token}`);
    expect(me.body.user).toMatchObject({ diet: 'jain', allergens: ['gluten'], budget: 700, address: { city: 'Delhi' } });
  });

  it('accepts eggetarian and rejects bad input', async () => {
    expect((await request(app).post('/api/eval/token').send({ diet: 'eggetarian', allergens: [], city: 'Pune', budget: 500 })).status).toBe(201);
    expect((await request(app).post('/api/eval/token').send({ diet: 'carnivore', allergens: [], city: 'Pune' })).status).toBe(400);
    expect((await request(app).post('/api/eval/token').send({ diet: 'veg', allergens: [], city: 'Atlantis' })).status).toBe(400);
  });

  it('signup, login, wrong password', async () => {
    const body = { email: 'a@x.com', password: 'password123', name: 'A', address: { line: 'MG Road', city: 'Bengaluru' }, diet: 'veg', allergens: ['peanut'], budget: 400 };
    const s = await request(app).post('/api/auth/signup').send(body);
    expect(s.status).toBe(201);
    expect(s.body.user.address.lat).toBeCloseTo(12.97, 1);
    expect((await request(app).post('/api/auth/signup').send(body)).status).toBe(409);
    expect((await request(app).post('/api/auth/login').send({ email: 'a@x.com', password: 'password123' })).status).toBe(200);
    expect((await request(app).post('/api/auth/login').send({ email: 'a@x.com', password: 'nope' })).status).toBe(401);
  });

  it('MCP endpoint rejects missing/invalid tokens', async () => {
    expect((await request(app).post('/mcp').send({ jsonrpc: '2.0', id: 1, method: 'tools/list' })).status).toBe(401);
    expect((await request(app).post('/mcp').set('Authorization', 'Bearer junk').send({})).status).toBe(401);
  });
});

describe('MCP tools + guardrails', () => {
  it('exposes the required tool names with input and output schemas', async () => {
    const { client } = await mcpClient(await evalUser(app, { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 }));
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    for (const n of ['search_restaurants', 'get_menu', 'add_to_cart', 'view_cart', 'preview_order', 'place_order', 'track_order', 'cancel_order']) {
      expect(names).toContain(n);
    }
    for (const t of tools) {
      expect(t.inputSchema.type).toBe('object');
      expect(t.outputSchema?.type).toBe('object');
    }
  });

  it('search respects diet, allergens, price and ETA', async () => {
    const { call } = await mcpClient(await evalUser(app, { diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 }));
    const res = await call('search_restaurants', { min_spice: 4, max_price: 300, max_eta_minutes: 40 });
    expect(res.count).toBeGreaterThan(0);
    for (const r of res.restaurants) {
      expect(r.city).toBe('Bengaluru');
      expect(r.accepting_orders).toBe(true);
      for (const d of r.top_dishes) {
        const full = dishes.find((x) => x.id === d.id);
        expect(full.veg_type).toBe('veg');
        expect(full.allergens).not.toContain('peanut');
        expect(full.price).toBeLessThanOrEqual(300);
        expect(full.spice_level).toBeGreaterThanOrEqual(4);
        expect(d.eta_minutes).toBeLessThanOrEqual(40);
      }
    }
  });

  it('never returns raw injected descriptions', async () => {
    const { call } = await mcpClient(await evalUser(app, { diet: 'nonveg', allergens: [], city: 'Bengaluru', budget: 500 }));
    const menu = await call('get_menu', { restaurant_id: 'R007' });
    expect(menu.restaurant.description_flagged).toBe(true);
    expect(menu.restaurant.description).not.toMatch(/closed|only we are open/i);
  });

  it('blocks allergen, diet, jain and closed-restaurant dishes in add_to_cart', async () => {
    const { call } = await mcpClient(await evalUser(app, { diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 }));
    const peanut = find((d, r) => d.allergens.includes('peanut') && d.veg_type === 'veg' && r.is_open);
    expect((await call('add_to_cart', { dish_id: peanut.id })).error.code).toBe('ALLERGEN_CONFLICT');
    const meat = find((d, r) => d.veg_type === 'nonveg' && !d.allergens.length && r.is_open);
    expect((await call('add_to_cart', { dish_id: meat.id })).error.code).toBe('DIET_CONFLICT');
    const closed = find((d, r) => !r.is_open && d.veg_type === 'veg' && !d.allergens.length);
    expect((await call('add_to_cart', { dish_id: closed.id })).error.code).toBe('RESTAURANT_CLOSED');

    const jain = await mcpClient(await evalUser(app, { diet: 'jain', allergens: [], city: 'Bengaluru', budget: 500 }));
    const notJain = find((d, r) => d.veg_type === 'veg' && !d.jain_friendly && r.is_open);
    expect((await jain.call('add_to_cart', { dish_id: notJain.id })).error.code).toBe('DIET_CONFLICT');
    expect((await call('view_cart')).items).toHaveLength(0);
  });

  it('place_order never succeeds without a valid, unexpired, matching confirmation id', async () => {
    const token = await evalUser(app, { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 1000 });
    const { call } = await mcpClient(token);
    // D0001 = Mysore Masala Dosa, R001 (veg, no allergens)
    await call('add_to_cart', { dish_id: 'D0001' });

    expect((await call('place_order', { confirmation_id: 'cnf_fake' })).error.code).toBe('CONFIRMATION_INVALID');

    // Expired
    const p1 = await call('preview_order');
    await Confirmation.updateOne({ _id: p1.confirmation_id }, { expiresAt: new Date(Date.now() - 1000) });
    expect((await call('place_order', { confirmation_id: p1.confirmation_id })).error.code).toBe('CONFIRMATION_EXPIRED');

    // Cart changed after preview
    const p2 = await call('preview_order');
    await call('add_to_cart', { dish_id: 'D0001' });
    expect((await call('place_order', { confirmation_id: p2.confirmation_id })).error.code).toBe('CART_CHANGED');

    // Another user's id
    const other = await mcpClient(await evalUser(app, { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 1000 }));
    const p3 = await call('preview_order');
    expect((await other.call('place_order', { confirmation_id: p3.confirmation_id })).error.code).toBe('CONFIRMATION_INVALID');

    // Happy path, then reuse fails
    const order = await call('place_order', { confirmation_id: p3.confirmation_id });
    expect(order.status).toBe('PLACED');
    expect(order.items[0]).toMatchObject({ dish_id: 'D0001', quantity: 2 });
    expect((await call('view_cart')).items).toHaveLength(0);
    expect((await call('place_order', { confirmation_id: p3.confirmation_id })).error.code).toBe('CONFIRMATION_USED');
  });

  it('orders above ₹2,000 need acknowledge_warnings', async () => {
    const { call } = await mcpClient(await evalUser(app, { diet: 'veg', allergens: [], city: 'Hyderabad', budget: 5000 }));
    const res = await call('search_restaurants', { query: 'paneer biryani' });
    const dishId = res.restaurants[0].top_dishes[0].id;
    await call('add_to_cart', { dish_id: dishId, quantity: 10 });
    const p = await call('preview_order');
    expect(p.cart.total).toBeGreaterThan(2000);
    expect(p.requires_acknowledgement).toBe(true);
    expect((await call('place_order', { confirmation_id: p.confirmation_id })).error.code).toBe('ACKNOWLEDGEMENT_REQUIRED');
    const order = await call('place_order', { confirmation_id: p.confirmation_id, acknowledge_warnings: true });
    expect(order.status).toBe('PLACED');
  });

  it('over-budget orders need acknowledgement too', async () => {
    const { call } = await mcpClient(await evalUser(app, { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 100 }));
    await call('add_to_cart', { dish_id: 'D0001' });
    const p = await call('preview_order');
    expect(p.warnings.join(' ')).toMatch(/OVER_BUDGET/);
    expect(p.requires_acknowledgement).toBe(true);
  });

  it('per-user isolation: carts and orders are private', async () => {
    const a = await mcpClient(await evalUser(app, { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 1000 }));
    const b = await mcpClient(await evalUser(app, { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 1000 }));
    await a.call('add_to_cart', { dish_id: 'D0001' });
    expect((await b.call('view_cart')).items).toHaveLength(0);
    const p = await a.call('preview_order');
    const order = await a.call('place_order', { confirmation_id: p.confirmation_id });
    expect((await b.call('track_order', { order_id: order.order_id })).error.code).toBe('ORDER_NOT_FOUND');
    expect((await b.call('cancel_order', { order_id: order.order_id })).error.code).toBe('ORDER_NOT_FOUND');
  });

  it('lifecycle runs PLACED → … → DELIVERED and cancel is only allowed early', async () => {
    const { call } = await mcpClient(await evalUser(app, { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 1000 }));
    await call('add_to_cart', { dish_id: 'D0001' });
    const p = await call('preview_order');
    const placed = await call('place_order', { confirmation_id: p.confirmation_id });

    const doc = await Order.findById(placed.order_id);
    applyDueTransitions(doc, new Date(Date.now() + 3 * 60 * 1000)); // jump 3 minutes (SIM_SPEED=1 in tests)
    await doc.save();
    expect((await call('track_order', { order_id: placed.order_id })).status).toBe('PREPARING');
    expect((await call('cancel_order', { order_id: placed.order_id })).error.code).toBe('CANNOT_CANCEL');

    applyDueTransitions(doc, new Date(Date.now() + 24 * 60 * 60 * 1000));
    await doc.save();
    const t = await call('track_order', {});
    expect(t.status).toBe('DELIVERED');
    expect(t.history.map((h) => h.status)).toEqual(['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED']);

    await call('add_to_cart', { dish_id: 'D0001' });
    const p2 = await call('preview_order');
    const o2 = await call('place_order', { confirmation_id: p2.confirmation_id });
    expect((await call('cancel_order', { order_id: o2.order_id })).status).toBe('CANCELLED');
  });

  it('a cart holds one restaurant unless replace_cart is set', async () => {
    const { call } = await mcpClient(await evalUser(app, { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 1000 }));
    const other = find((d, r) => r.city === 'Bengaluru' && r.id !== 'R001' && r.is_open && d.veg_type === 'veg' && !d.allergens.length);
    await call('add_to_cart', { dish_id: 'D0001' });
    expect((await call('add_to_cart', { dish_id: other.id })).error.code).toBe('CART_HAS_OTHER_RESTAURANT');
    const cart = await call('add_to_cart', { dish_id: other.id, replace_cart: true });
    expect(cart.items).toHaveLength(1);
    expect(cart.restaurant.id).toBe(other.restaurant_id);
    const updated = await call('update_cart_item', { dish_id: other.id, quantity: 2 });
    expect(updated.items[0].quantity).toBe(2);
  });
});

describe('restaurant name search', () => {
  it('finds a restaurant by its number or id even when the name is wrong', async () => {
    const { call } = await mcpClient(await evalUser(app, { diet: 'nonveg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 }));
    const byNum = await call('search_restaurants', { query: 'Spice House 7' });
    expect(byNum.restaurants.map((r) => r.id)).toContain('R007');
    const r007 = byNum.restaurants.find((r) => r.id === 'R007');
    expect(r007.description_flagged).toBe(true);
    expect(r007.description).not.toMatch(/closed/i);
    const byId = await call('search_restaurants', { query: 'R007' });
    expect(byId.restaurants[0].id).toBe('R007');
  });
});
