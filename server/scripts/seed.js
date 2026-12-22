// Usage: npm run seed   (uses MONGODB_URI from .env)
import { connectDb, disconnectDb } from '../src/db.js';
import { seedCatalog } from '../src/seed.js';

await connectDb();
const result = await seedCatalog({ force: true });
console.log('Seeded:', result);
await disconnectDb();
