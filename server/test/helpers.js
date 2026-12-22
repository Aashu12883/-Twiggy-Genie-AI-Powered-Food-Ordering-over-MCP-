import request from 'supertest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { connectDb, disconnectDb } from '../src/db.js';
import { seedCatalog } from '../src/seed.js';
import { createApp } from '../src/app.js';
import { createMcpServer } from '../src/mcp/server.js';
import { userFromToken } from '../src/auth/middleware.js';

export async function setup() {
  await connectDb('');
  await seedCatalog();
  return createApp();
}
export const teardown = disconnectDb;

export async function evalUser(app, profile) {
  const res = await request(app).post('/api/eval/token').send(profile);
  if (res.status !== 201) throw new Error(`eval token failed: ${JSON.stringify(res.body)}`);
  return res.body.token;
}

/** An MCP client connected in-memory to a server bound to the token's user. */
export async function mcpClient(token) {
  const user = await userFromToken(token);
  const server = createMcpServer(user);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '1' });
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args });
    if (r.isError) return { error: JSON.parse(r.content[0].text).error };
    return r.structuredContent;
  };
  return { client, call, user };
}
