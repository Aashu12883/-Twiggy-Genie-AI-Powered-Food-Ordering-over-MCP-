// User creation shared by the REST API and the eval script.
import crypto from 'node:crypto';
import { User } from '../models/index.js';
import { CITY_CENTRES } from '../config.js';
import { hashPassword } from '../auth/tokens.js';

/** Fills lat/lng from the city centre when the client didn't send coordinates. */
export function resolveAddress(addr) {
  const centre = CITY_CENTRES[addr.city];
  return { line: addr.line || '', city: addr.city, lat: addr.lat ?? centre.lat, lng: addr.lng ?? centre.lng };
}

/** Creates a fresh, password-less (unguessable password) user with the given profile. */
export async function createEvalUser({ diet, allergens = [], city, budget = 500 }) {
  const id = crypto.randomBytes(8).toString('hex');
  return User.create({
    email: `eval-${id}@eval.twiggy.local`,
    passwordHash: await hashPassword(crypto.randomBytes(24).toString('hex')),
    name: `Eval user ${id.slice(0, 4)}`,
    address: resolveAddress({ city, line: `${city} city centre` }),
    diet,
    allergens,
    budget,
    isEval: true,
  });
}
