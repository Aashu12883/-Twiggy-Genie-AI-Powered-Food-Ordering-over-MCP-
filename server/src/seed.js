// Loads the dataset JSON into MongoDB. Idempotent: upserts by dataset id, so re-running is safe.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Restaurant, Dish } from './models/index.js';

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
  return { skipped: false, restaurants: restaurants.length, dishes: dishes.length };
}

export async function loadIntents() {
  return loadJson('intents.json');
}
