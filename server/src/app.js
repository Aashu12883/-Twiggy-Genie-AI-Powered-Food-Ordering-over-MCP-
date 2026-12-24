import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import authRoutes from './routes/auth.js';
import commerceRoutes from './routes/commerce.js';
import chatRoutes from './routes/chat.js';
import groupRoutes from './routes/groups.js';
import { errorHandler } from './routes/util.js';
import { mcpHandler, mcpMethodNotAllowed } from './mcp/server.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1); // behind Render's proxy: needed for correct client IPs in rate limiting
  app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: false }));
  // MCP clients and the dev web server call from other origins; auth is by bearer token, not cookies.
  app.use(cors({ exposedHeaders: ['Mcp-Session-Id', 'WWW-Authenticate'] }));
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (req, res) => res.json({ ok: true }));

  app.post('/mcp', mcpHandler);
  app.get('/mcp', mcpMethodNotAllowed);
  app.delete('/mcp', mcpMethodNotAllowed);

  app.use('/api', authRoutes);
  // Before the routers that require auth for every path: friends open group links without an account.
  app.use('/api', groupRoutes);
  app.use('/api', chatRoutes);
  app.use('/api', commerceRoutes);
  app.use('/api', (req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'No such endpoint.' } }));
  // Auth is a plain bearer token, not OAuth. MCP clients (e.g. mcp-remote) probe these discovery URLs first;
  // they must get a JSON 404, not the SPA's index.html, or the client fails to parse and never connects.
  app.use('/.well-known', (req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'No OAuth discovery; use a bearer token.' } }));

  // In production the built React app is served from the same origin.
  const webDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/dist');
  if (existsSync(webDist)) {
    app.use(express.static(webDist));
    app.get(/^\/(?!api|mcp).*/, (req, res) => res.sendFile(path.join(webDist, 'index.html')));
  }

  app.use(errorHandler);
  return app;
}
