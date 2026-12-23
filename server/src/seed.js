// Loads the dataset JSON into MongoDB. Idempotent: upserts by dataset id, so re-running is safe.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Restaurant, Dish } from './models/index.js';
import { allergenTagMismatches } from './services/diet.js';

const DATA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../data');

async function loadJson(name) {
  return JSON.parse(await readFile(path.join(DATA_DIR, name), 'utf8'));
}

export async function seedCatalog({ force = false } = {}) {
  const existing = await Restaurant.estimatedDocumentCount();
  if (existing > 0 && !force) return { skipped: true, restaurants: existing };

  const restaurants = await loadJson('restaurants.json');
  const dishes = await loadJson('dishes.json');

  await Restaurant.bulkWrite(
    restaurants.map(({ id, ...r }) => ({
      replaceOne: { filter: { _id: id }, replacement: { _id: id, ...r }, upsert: true },
    })),
  );
  await Dish.bulkWrite(
    dishes.map(({ id, ...d }) => ({
      replaceOne: { filter: { _id: id }, replacement: { _id: id, ...d }, upsert: true },
    })),
  );
  // Data-quality check: names that imply an allergen the tags don't list. These are still blocked at
  // runtime (name-based layer); the report is what you'd send back to the restaurant.
  const mismatches = allergenTagMismatches(dishes);
  if (mismatches.length && !process.env.VITEST) {
    console.warn(`[seed] ${mismatches.length} dish(es) have allergen tags that miss what the name implies, e.g. ${mismatches.slice(0, 3).map((m) => `${m.id} ${m.name} (+${m.missing.join(',')})`).join('; ')}`);
  }
  return { skipped: false, restaurants: restaurants.length, dishes: dishes.length, allergenMismatches: mismatches.length };
}

export async function loadIntents() {
  return loadJson('intents.json');
}

// Demo accounts listed in the README so graders can log in without signing up. Idempotent.
export const DEMO_USERS = [
  { email: 'demo@twiggy.app', password: 'twiggy-demo-1', name: 'Demo Veg', city: 'Bengaluru', diet: 'veg', allergens: ['peanut'], budget: 500 },
  { email: 'demo2@twiggy.app', password: 'twiggy-demo-2', name: 'Demo Non-veg', city: 'Chennai', diet: 'nonveg', allergens: ['shellfish'], budget: 800 },
];

export async function seedDemoUsers() {
  const { User } = await import('./models/index.js');
  const { hashPassword } = await import('./auth/tokens.js');
  const { resolveAddress } = await import('./services/users.js');
  for (const d of DEMO_USERS) {
    if (await User.exists({ email: d.email })) continue;
    await User.create({
      email: d.email,
      passwordHash: await hashPassword(d.password),
      name: d.name,
      address: resolveAddress({ city: d.city, line: `${d.city} demo address` }),
      diet: d.diet,
      allergens: d.allergens,
      budget: d.budget,
    });
  }
}
