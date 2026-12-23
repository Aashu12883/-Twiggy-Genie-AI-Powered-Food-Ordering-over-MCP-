import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { setup, teardown } from './helpers.js';

let app;
beforeAll(async () => {
  app = await setup();
});
afterAll(teardown);

describe('demo login', () => {
  it('creates a fresh guest with a working web token', async () => {
    const a = await request(app).post('/api/auth/demo');
    expect(a.status).toBe(201);
    expect(a.body.user).toMatchObject({ name: 'Guest', diet: 'veg', allergens: ['peanut'], budget: 500 });
    expect(a.body.user.address.city).toBe('Bengaluru');

    const me = await request(app).get('/api/me').set('Authorization', `Bearer ${a.body.token}`);
    expect(me.status).toBe(200);
    expect(me.body.user.id).toBe(a.body.user.id);

    const b = await request(app).post('/api/auth/demo');
    expect(b.body.user.id).not.toBe(a.body.user.id); // visitors never share an account
  });
});
