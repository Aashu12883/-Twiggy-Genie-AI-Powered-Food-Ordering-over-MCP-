import mongoose from 'mongoose';
import { config } from './config.js';

let memoryServer = null;

/**
 * Connects to MongoDB. If no MONGODB_URI is set (local dev / tests), starts an in-memory MongoDB
 * so the project runs with zero setup. Production must set MONGODB_URI.
 */
export async function connectDb(uri = config.mongoUri) {
  if (mongoose.connection.readyState === 1) return mongoose.connection;
  let target = uri;
  if (!target) {
    if (config.nodeEnv === 'production') throw new Error('MONGODB_URI is required in production');
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    memoryServer = await MongoMemoryServer.create();
    target = memoryServer.getUri();
    if (!config.isTest) console.log('[db] MONGODB_URI not set — using in-memory MongoDB (data resets on restart)');
  }
  await mongoose.connect(target);
  return mongoose.connection;
}

export async function disconnectDb() {
  await mongoose.disconnect();
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
}

export const usingMemoryDb = () => !!memoryServer;
