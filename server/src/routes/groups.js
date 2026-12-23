// Group order routes. Friends don't need an account: they join with a name + diet + allergens and get a
// member key (sent back as the X-Member-Key header). The host is the signed-in user who created the group.
import { Router } from 'express';
import { z } from 'zod';
import { rateLimit } from 'express-rate-limit';
import { requireAuth, userFromToken, bearer } from '../auth/middleware.js';
import { dietSchema, allergensSchema } from '../schemas.js';
import { createGroup, joinGroup, setGroupItem, setGroupStatus, groupView, groupMenu, previewGroup, placeGroup, loadGroup } from '../services/groups.js';
import { wrap, parse } from './util.js';

const router = Router();

const writeLimiter = rateLimit({ windowMs: 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false });

/** Optional auth: the host's JWT and/or a friend's member key. */
async function who(req) {
  const user = await userFromToken(bearer(req));
  return { user, memberKey: req.get('X-Member-Key') || null };
}

router.post('/groups', requireAuth, writeLimiter, wrap(async (req, res) => {
  const { restaurant_id } = parse({ restaurant_id: z.string() }, req.body);
  res.status(201).json(await createGroup(req.user, { restaurant_id }));
}));

router.get('/groups/:code', wrap(async (req, res) => res.json(await groupView(await loadGroup(req.params.code), await who(req)))));
router.get('/groups/:code/menu', wrap(async (req, res) => res.json(await groupMenu(req.params.code, await who(req)))));

router.post('/groups/:code/join', writeLimiter, wrap(async (req, res) => {
  const body = parse({ name: z.string().trim().min(1).max(40), diet: dietSchema, allergens: allergensSchema }, req.body);
  res.status(201).json(await joinGroup(req.params.code, body));
}));

router.post('/groups/:code/items', writeLimiter, wrap(async (req, res) => {
  const body = parse({ dish_id: z.string(), quantity: z.number().int().min(1).max(20).default(1) }, req.body);
  res.json(await setGroupItem(req.params.code, await who(req), { ...body, add: true }));
}));

router.patch('/groups/:code/items/:dishId', writeLimiter, wrap(async (req, res) => {
  const { quantity } = parse({ quantity: z.number().int().min(0).max(20) }, req.body);
  res.json(await setGroupItem(req.params.code, await who(req), { dish_id: req.params.dishId, quantity }));
}));

// Host-only actions (requireAuth + host check in the service).
router.post('/groups/:code/lock', requireAuth, wrap(async (req, res) => res.json(await setGroupStatus(req.params.code, { user: req.user }, 'LOCKED'))));
router.post('/groups/:code/unlock', requireAuth, wrap(async (req, res) => res.json(await setGroupStatus(req.params.code, { user: req.user }, 'OPEN'))));
router.post('/groups/:code/cancel', requireAuth, wrap(async (req, res) => res.json(await setGroupStatus(req.params.code, { user: req.user }, 'CANCELLED'))));
router.post('/groups/:code/preview', requireAuth, wrap(async (req, res) => res.json(await previewGroup(req.params.code, { user: req.user }))));
router.post('/groups/:code/place', requireAuth, wrap(async (req, res) => {
  const body = parse({ confirmation_id: z.string(), acknowledge_warnings: z.boolean().optional() }, req.body);
  res.status(201).json(await placeGroup(req.params.code, { user: req.user }, body));
}));

export default router;
