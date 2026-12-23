import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { User } from '../models/index.js';
import { config } from '../config.js';
import { createEvalUser, resolveAddress } from '../services/users.js';
import { signToken, hashPassword, checkPassword } from '../auth/tokens.js';
import { requireAuth } from '../auth/middleware.js';
import { signupSchema, loginSchema, profileUpdateSchema, evalProfileSchema } from '../schemas.js';
import { AppError } from '../services/errors.js';
import { wrap, parse } from './util.js';

const router = Router();
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 50, standardHeaders: true, legacyHeaders: false });
const evalLimiter = rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false });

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
  const user = await createEvalUser(parse(evalProfileSchema, req.body));
  res.status(201).json({ token: signToken(user, 'mcp'), user: user.toProfile(), mcp_url: `${config.publicUrl}/mcp` });
}));

/**
 * "Try the demo" on the landing page: a fresh guest account per click, so visitors never share a cart,
 * chat or order history. Same profile shape as the eval users; returns a web token like /auth/login.
 */
router.post('/auth/demo', evalLimiter, wrap(async (req, res) => {
  const user = await createEvalUser({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 });
  user.name = 'Guest';
  await user.save();
  res.status(201).json({ token: signToken(user, 'web'), user: user.toProfile() });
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
