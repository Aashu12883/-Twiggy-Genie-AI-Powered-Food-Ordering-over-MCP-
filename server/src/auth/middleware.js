import { User } from '../models/index.js';
import { verifyToken } from './tokens.js';

/** Resolves a bearer token to a user document, or null. */
export async function userFromToken(token) {
  if (!token) return null;
  try {
    const payload = verifyToken(token);
    const user = await User.findById(payload.sub);
    if (!user || (user.tokenVersion || 0) !== payload.ver) return null;
    return user;
  } catch {
    return null;
  }
}

export function bearer(req) {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : null;
}

/** Express middleware: 401 unless a valid bearer token is present. Sets req.user. */
export async function requireAuth(req, res, next) {
  const user = await userFromToken(bearer(req));
  if (!user) {
    res.set('WWW-Authenticate', 'Bearer realm="twiggy"');
    return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Missing or invalid bearer token.' } });
  }
  req.user = user;
  next();
}
