// JWT helpers. Tokens carry the user id, a type ("web" for the browser, "mcp" for assistants) and the
// user's tokenVersion, so bumping tokenVersion revokes every token issued before.
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { config } from '../config.js';

export function signToken(user, type = 'web') {
  return jwt.sign({ sub: user._id.toString(), typ: type, ver: user.tokenVersion || 0 }, config.jwtSecret, {
    expiresIn: type === 'mcp' ? config.mcpTokenTtl : config.webTokenTtl,
    algorithm: 'HS256',
  });
}

export function verifyToken(token) {
  return jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
}

export const hashPassword = (pw) => bcrypt.hash(pw, 10);
export const checkPassword = (pw, hash) => bcrypt.compare(pw, hash);
