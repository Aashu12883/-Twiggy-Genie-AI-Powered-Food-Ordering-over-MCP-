// Scheduled orders, group orders and the time/weather context.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { setup, teardown, evalUser, mcpClient } from './helpers.js';
import { parseScheduledFor, validateSchedule } from '../src/services/schedule.js';
import { weatherHint, mealSlot } from '../src/services/context.js';
import { Order, Restaurant } from '../src/models/index.js';

let app;
beforeAll(async () => {
  app = await setup();
});
afterAll(teardown);

const H = 60 * 60 * 1000;
const auth = (t) => ({ Authorization: `Bearer ${t}` });

// IST wall clock helper: "2026-12-24T13:00" → Date
const ist = (s) => new Date(`${s}:00+05:30`);

describe('schedule parsing and rules', () => {
  const now = ist('2026-12-24T10:00');
  const restaurant = { name: 'Test Kitchen', open_hours: '11:00-23:00' };

  it('reads ISO times with and without an offset as IST, and HH:MM as the next occurrence', () => {
    expect(parseScheduledFor('2026-12-24T13:00:00+05:30', now).toISOString()).toBe(ist('2026-12-24T13:00').toISOString());
    expect(parseScheduledFor('2026-12-24T13:00', now).toISOString()).toBe(ist('2026-12-24T13:00').toISOString());
    expect(parseScheduledFor('13:00', now).toISOString()).toBe(ist('2026-12-24T13:00').toISOString());
    expect(parseScheduledFor('09:00', now).toISOString()).toBe(ist('2026-12-25T09:00').toISOString());
    expect(() => parseScheduledFor('tomorrow lunch', now)).toThrow(/ISO/);
  });

  it('rejects times sooner than the ETA, too far ahead, or outside opening hours', () => {
    expect(() => validateSchedule('10:20', { restaurant, etaMinutes: 35 }, now)).toThrow(/earliest/);
    expect(() => validateSchedule('2027-01-10T13:00', { restaurant, etaMinutes: 35 }, now)).toThrow(/7 days/);
    // Kitchen would have to start at 10:23, before the 11:00 opening.
    expect(() => validateSchedule('11:00', { restaurant, etaMinutes: 35 }, now)).toThrow(/open 11:00-23:00/);
    const ok = validateSchedule('13:00', { restaurant, etaMinutes: 35 }, now);
    expect(ok.kitchenStartAt.toISOString()).toBe(ist('2026-12-24T12:23').toISOString());
  });
});

describe('scheduled orders over MCP', () => {
  it('binds the delivery time into the confirmation and starts as SCHEDULED', async () => {
    await Restaurant.updateOne({ _id: 'R001' }, { $set: { open_hours: '00:00-23:59' } });
    const { call } = await mcpClient(await evalUser(app, { diet: 'nonveg', allergens: [], city: 'Bengaluru' }));
    await call('add_to_cart', { dish_id: 'D0001' });
    const later = new Date(Date.now() + 3 * H).toISOString();
    const p = await call('preview_order', { scheduled_for: later });
    expect(p.scheduled_for).toBe(new Date(later).toISOString());
    expect(p.next_step).toMatch(/SCHEDULED/);

    const o = await call('place_order', { confirmation_id: p.confirmation_id });
    expect(o.status).toBe('SCHEDULED');
    expect(o.scheduled_for).toBe(p.scheduled_for);
    const doc = await Order.findById(o.order_id).lean();
    // The last step (DELIVERED) lands at the requested time, the first (PLACED) when the kitchen should start.
    expect(doc.schedule[0].status).toBe('PLACED');
    expect(Math.abs(doc.schedule.at(-1).at - new Date(later))).toBeLessThan(60 * 1000);

    const t = await call('track_order', { order_id: o.order_id });
    expect(t.next_status).toBe('PLACED');
    const c = await call('cancel_order', { order_id: o.order_id });
    expect(c.status).toBe('CANCELLED');
  });

  it('rejects a time that is too soon and changing nothing else still needs a new preview', async () => {
    const { call } = await mcpClient(await evalUser(app, { diet: 'nonveg', allergens: [], city: 'Bengaluru' }));
    await call('add_to_cart', { dish_id: 'D0001' });
    const soon = await call('preview_order', { scheduled_for: new Date(Date.now() + 5 * 60 * 1000).toISOString() });
    expect(soon.error.code).toBe('SCHEDULE_TOO_SOON');
    const now = await call('preview_order', {});
    expect(now.scheduled_for).toBeNull();
    const o = await call('place_order', { confirmation_id: now.confirmation_id });
    expect(o.status).toBe('PLACED');
  });
});

describe('group orders', () => {
  async function host(profile = { diet: 'veg', allergens: ['peanut'], city: 'Bengaluru' }) {
    const token = await evalUser(app, profile);
    const res = await request(app).post('/api/groups').set(auth(token)).send({ restaurant_id: 'R001' });
    expect(res.status).toBe(201);
    return { token, code: res.body.code, group: res.body };
  }
  async function join(code, body) {
    const res = await request(app).post(`/api/groups/${code}/join`).send(body);
    expect(res.status).toBe(201);
    return res.body.member_key;
  }
  const menu = async (code, key) => (await request(app).get(`/api/groups/${code}/menu`).set('X-Member-Key', key)).body.dishes;

  it("checks each friend's items against that friend's own diet and allergens", async () => {
    const { code, group, token: hostToken } = await host();
    expect(group.share_url).toMatch(new RegExp(`/g/${code}$`));
    const meatKey = await join(code, { name: 'Ravi', diet: 'nonveg', allergens: [] });
    const nutKey = await join(code, { name: 'Meera', diet: 'veg', allergens: ['tree_nut'] });

    const dishes = await menu(code, meatKey);
    const nonveg = dishes.find((d) => d.veg_type === 'nonveg');
    const nutty = dishes.find((d) => d.veg_type === 'veg' && d.allergens.includes('tree_nut'));
    expect(nonveg && nutty).toBeTruthy(); // R001 has both, so both checks below always run
    {
      const ok = await request(app).post(`/api/groups/${code}/items`).set('X-Member-Key', meatKey).send({ dish_id: nonveg.id });
      expect(ok.status).toBe(200); // fine for Ravi even though the host is vegetarian
    }
    {
      const blocked = await request(app).post(`/api/groups/${code}/items`).set('X-Member-Key', nutKey).send({ dish_id: nutty.id });
      expect(blocked.status).toBe(422);
      expect(blocked.body.error.code).toBe('ALLERGEN_CONFLICT');
      expect(blocked.body.error.message).toMatch(/Meera/);
    }
    expect((await menu(code, nutKey)).filter((d) => d.allergens.includes('tree_nut')).every((d) => d.safe_for_you === false)).toBe(true);
    // The vegetarian host can't add Ravi's dish for themselves.
    const hostTry = await request(app).post(`/api/groups/${code}/items`).set(auth(hostToken)).send({ dish_id: nonveg.id });
    expect(hostTry.body.error.code).toBe('DIET_CONFLICT');
  });

  it('invite codes are short, typeable, and found however they are typed or pasted', async () => {
    const { code, group } = await host();
    expect(code).toMatch(/^g[A-HJ-NP-Z2-9]{8}$/);
    expect(group.invite_code).toBe(code.toUpperCase());
    for (const typed of [group.invite_code, code.slice(1).toLowerCase(), `${code.slice(1, 5)}-${code.slice(5)}`, group.share_url]) {
      const r = await request(app).get(`/api/groups/${encodeURIComponent(typed)}`);
      expect(r.status).toBe(200);
      expect(r.body.code).toBe(code);
    }
  });

  it('rejects strangers, dishes from other restaurants, and non-host checkout', async () => {
    const { code } = await host();
    const key = await join(code, { name: 'Ana', diet: 'nonveg', allergens: [] });
    const r1 = await request(app).post(`/api/groups/${code}/items`).send({ dish_id: 'D0001' });
    expect(r1.body.error.code).toBe('NOT_A_MEMBER');
    const r2 = await request(app).post(`/api/groups/${code}/items`).set('X-Member-Key', 'wrong').send({ dish_id: 'D0001' });
    expect(r2.body.error.code).toBe('NOT_A_MEMBER');
    const other = await request(app).post(`/api/groups/${code}/items`).set('X-Member-Key', key).send({ dish_id: 'D0100' });
    expect(other.body.error.code).toBe('DISH_NOT_FOUND');
    const stranger = await evalUser(app, { diet: 'veg', allergens: [], city: 'Bengaluru' });
    const p = await request(app).post(`/api/groups/${code}/preview`).set(auth(stranger));
    expect(p.body.error.code).toBe('HOST_ONLY');
    expect((await request(app).get('/api/groups/gNOPE12345')).status).toBe(404);
  });

  it('host previews and places; a later change by a friend invalidates the preview; ids are single-use', async () => {
    const { token, code } = await host({ diet: 'nonveg', allergens: [], city: 'Bengaluru' });
    const key = await join(code, { name: 'Sam', diet: 'nonveg', allergens: [] });
    const dishes = await menu(code, key);
    const [a, b] = dishes.filter((d) => d.safe_for_you);
    await request(app).post(`/api/groups/${code}/items`).set(auth(token)).send({ dish_id: a.id });
    await request(app).post(`/api/groups/${code}/items`).set('X-Member-Key', key).send({ dish_id: b.id, quantity: 2 });

    const p1 = await request(app).post(`/api/groups/${code}/preview`).set(auth(token));
    expect(p1.status).toBe(200);
    expect(p1.body.split.map((s) => s.name).sort()).toEqual(['Sam', expect.any(String)].sort());
    expect(p1.body.split.find((s) => s.name === 'Sam').subtotal).toBe(b.price * 2);

    // Sam changes their mind after the preview → the old confirmation no longer matches.
    await request(app).patch(`/api/groups/${code}/items/${b.id}`).set('X-Member-Key', key).send({ quantity: 1 });
    const stale = await request(app).post(`/api/groups/${code}/place`).set(auth(token)).send({ confirmation_id: p1.body.confirmation_id });
    expect(stale.body.error.code).toBe('CART_CHANGED');

    // A group confirmation id can't be used as a personal order.
    const { call } = await mcpClient(token);
    const asPersonal = await call('place_order', { confirmation_id: p1.body.confirmation_id });
    expect(asPersonal.error.code).toBe('CONFIRMATION_INVALID');

    await request(app).post(`/api/groups/${code}/lock`).set(auth(token));
    const locked = await request(app).post(`/api/groups/${code}/items`).set('X-Member-Key', key).send({ dish_id: a.id });
    expect(locked.body.error.code).toBe('GROUP_LOCKED');

    const p2 = await request(app).post(`/api/groups/${code}/preview`).set(auth(token));
    const placed = await request(app).post(`/api/groups/${code}/place`).set(auth(token)).send({ confirmation_id: p2.body.confirmation_id });
    expect(placed.status).toBe(201);
    expect(placed.body.order.items.find((i) => i.for === 'Sam').quantity).toBe(1);
    expect(placed.body.group.status).toBe('ORDERED');
    const again = await request(app).post(`/api/groups/${code}/place`).set(auth(token)).send({ confirmation_id: p2.body.confirmation_id });
    expect(again.body.error.code).toBe('CONFIRMATION_USED');

    // The host sees it with their orders.
    const orders = await request(app).get('/api/orders').set(auth(token));
    expect(orders.body.orders[0].group_code).toBe(code);
  });

  it('start_group_order MCP tool returns a share link', async () => {
    const { call } = await mcpClient(await evalUser(app, { diet: 'veg', allergens: [], city: 'Bengaluru' }));
    const g = await call('start_group_order', { restaurant_id: 'R001' });
    expect(g.share_url).toContain(`/g/${g.code}`);
    const closed = await call('start_group_order', { restaurant_id: 'R013' });
    expect(closed.error.code).toBe('RESTAURANT_CLOSED');
  });
});

describe('time and weather context', () => {
  it('maps time to meal slots and weather to food hints', () => {
    expect(mealSlot(8 * 60)).toBe('breakfast');
    expect(mealSlot(13 * 60)).toBe('lunch');
    expect(mealSlot(21 * 60)).toBe('dinner');
    expect(weatherHint({ temp_c: 24, condition: 'rain' })).toMatch(/rainy/);
    expect(weatherHint({ temp_c: 36, condition: 'clear sky' })).toMatch(/hot/);
    expect(weatherHint(null)).toBeNull();
  });

  it('get_context works over MCP and REST (weather is null in tests: no network)', async () => {
    const token = await evalUser(app, { diet: 'veg', allergens: [], city: 'Pune' });
    const { call } = await mcpClient(token);
    const c = await call('get_context');
    expect(c.city).toBe('Pune');
    expect(c.ist_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(c.weather).toBeNull();
    const r = await request(app).get('/api/context').set(auth(token));
    expect(r.body.time_of_day).toBe(c.time_of_day);
  });
});

describe('past orders include cancelled ones', () => {
  it('get_past_orders lists a cancelled order in recent_orders but not as a favourite', async () => {
    const { call } = await mcpClient(await evalUser(app, { diet: 'nonveg', allergens: [], city: 'Bengaluru' }));
    await call('add_to_cart', { dish_id: 'D0001' });
    const p = await call('preview_order');
    const o = await call('place_order', { confirmation_id: p.confirmation_id });
    await call('cancel_order', { order_id: o.order_id });
    const past = await call('get_past_orders');
    expect(past.recent_orders[0]).toMatchObject({ order_id: o.order_id, status: 'CANCELLED' });
    expect(past.recent_orders[0].items[0].dish_id).toBe('D0001');
    expect(past.favourite_dishes).toHaveLength(0);
  });
});
