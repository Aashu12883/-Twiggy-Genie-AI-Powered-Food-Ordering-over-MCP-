import { Router } from 'express';
import crypto from 'node:crypto';
import { rateLimit } from 'express-rate-limit';
import { User } from '../models/index.js';
import { CITY_CENTRES, config } from '../config.js';
import { signToken, hashPassword, checkPassword } from '../auth/tokens.js';
import { requireAuth } from '../auth/middleware.js';
import { signupSchema, loginSchema, profileUpdateSchema, evalProfileSchema } from '../schemas.js';
import { AppError } from '../services/errors.js';
import { wrap, parse } from './util.js';

const router = Router();
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 50, standardHeaders: true, legacyHeaders: false });
const evalLimiter = rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false });

/** Fills lat/lng from the city centre when the client didn't send coordinates. */
function resolveAddress(addr) {
  const centre = CITY_CENTRES[addr.city];
  return { line: addr.line || '', city: addr.city, lat: addr.lat ?? centre.lat, lng: addr.lng ?? centre.lng };
}

router.post('/auth/signup', authLimiter, wrap(async (req, res) => {
  const body = parse(signupSchema, req.body);
  if (await User.exists({ email: body.email.toLowerCase() })) {
    throw new AppError('EMAIL_TAKEN', 'An account with this email already exists.', 409);
  }
  const user = await User.create({
    email: body.email,
    passwordHash: await hashPassword(body.password),
    name: body.name,
    address: resolveAddress(body.address),
    diet: body.diet,
    allergens: body.allergens,
    budget: body.budget,
  });
  res.status(201).json({ token: signToken(user, 'web'), user: user.toProfile() });
}));

router.post('/auth/login', authLimiter, wrap(async (req, res) => {
  const { email, password } = parse(loginSchema, req.body);
  const user = await User.findOne({ email: email.toLowerCase() });
  // Same message for unknown email and wrong password — don't reveal which accounts exist.
  if (!user || !(await checkPassword(password, user.passwordHash))) {
    throw new AppError('INVALID_CREDENTIALS', 'Wrong email or password.', 401);
  }
  res.json({ token: signToken(user, 'web'), user: user.toProfile() });
}));

/**
 * Required contract for automated tests: creates a fresh user with the given profile and returns a
 * token usable as the MCP bearer token.
 */
router.post('/eval/token', evalLimiter, wrap(async (req, res) => {
  const p = parse(evalProfileSchema, req.body);
  const id = crypto.randomBytes(8).toString('hex');
  const user = await User.create({
    email: `eval-${id}@eval.twiggy.local`,
    passwordHash: await hashPassword(crypto.randomBytes(24).toString('hex')), // nobody can log in with it
    name: `Eval user ${id.slice(0, 4)}`,
    address: resolveAddress({ city: p.city, line: `${p.city} city centre` }),
    diet: p.diet,
    allergens: p.allergens,
    budget: p.budget,
    isEval: true,
  });
  res.status(201).json({ token: signToken(user, 'mcp'), user: user.toProfile(), mcp_url: `${config.publicUrl}/mcp` });
}));

router.get('/me', requireAuth, (req, res) => res.json({ user: req.user.toProfile() }));

router.patch('/me', requireAuth, wrap(async (req, res) => {
  const body = parse(profileUpdateSchema, req.body);
  const u = req.user;
  if (body.name !== undefined) u.name = body.name;
  if (body.address) u.address = resolveAddress(body.address);
  if (body.diet) u.diet = body.diet;
  if (body.allergens) u.allergens = body.allergens;
  if (body.budget !== undefined) u.budget = body.budget;
  await u.save();
  res.json({ user: u.toProfile() });
}));

/** Issues a long-lived token for connecting Claude Desktop / Cursor / MCP Inspector. */
router.post('/me/mcp-token', requireAuth, (req, res) => {
  res.json({ token: signToken(req.user, 'mcp'), mcp_url: `${config.publicUrl}/mcp` });
});

/** Revokes every token issued so far (web + MCP). */
router.post('/me/revoke-tokens', requireAuth, wrap(async (req, res) => {
  req.user.tokenVersion = (req.user.tokenVersion || 0) + 1;
  await req.user.save();
  res.json({ token: signToken(req.user, 'web') });
}));

export default router;
