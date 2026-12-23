import { createApp } from './app.js';
import { connectDb } from './db.js';
import { seedCatalog, seedDemoUsers } from './seed.js';
import { startSimulator } from './services/simulator.js';
import { config } from './config.js';

await connectDb();
const seeded = await seedCatalog(); // no-op if the catalogue is already there
if (!seeded.skipped) console.log(`[seed] loaded ${seeded.restaurants} restaurants, ${seeded.dishes} dishes`);
await seedDemoUsers();
startSimulator();

createApp().listen(config.port, () => {
  console.log(`Twiggy running on ${config.publicUrl}  (MCP: ${config.publicUrl}/mcp)`);
});
