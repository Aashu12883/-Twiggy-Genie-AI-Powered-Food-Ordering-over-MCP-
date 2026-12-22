// Genie chat over Server-Sent Events. The browser POSTs a message and reads the streamed events:
//   text {delta} · tool_call {id,name,args} · tool_result {id,name,ok,summary,result} · cart {cart} · error · done
import { Router } from 'express';
import { z } from 'zod';
import { rateLimit } from 'express-rate-limit';
import { requireAuth } from '../auth/middleware.js';
import { Conversation } from '../models/index.js';
import { runGenieTurn, toChatMessages } from '../agent/genie.js';
import { pastOrderSummary } from '../services/orders.js';
import { config } from '../config.js';
import { wrap, parse } from './util.js';

const router = Router();
const busy = new Set(); // one in-flight turn per user, so two tabs can't interleave a conversation
const chatLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  keyGenerator: (req) => req.user._id.toString(),
  standardHeaders: true,
  legacyHeaders: false,
});

async function getConversation(userId) {
  return (await Conversation.findOne({ userId }).sort({ updatedAt: -1 })) || Conversation.create({ userId, contents: [] });
}

router.get('/chat/history', requireAuth, wrap(async (req, res) => {
  const convo = await getConversation(req.user._id);
  const history = await pastOrderSummary(req.user);
  res.json({ messages: toChatMessages(convo.contents), favourites: history, model: config.gemini.model });
}));

router.post('/chat/reset', requireAuth, wrap(async (req, res) => {
  await Conversation.deleteMany({ userId: req.user._id });
  res.json({ ok: true });
}));

router.post('/chat', requireAuth, chatLimiter, wrap(async (req, res) => {
  const { message } = parse({ message: z.string().trim().min(1).max(1000) }, req.body);
  const key = req.user._id.toString();
  if (busy.has(key)) {
    return res.status(409).json({ error: { code: 'BUSY', message: 'Genie is still answering your previous message.' } });
  }
  busy.add(key);

  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();
  const send = (event) => res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);

  try {
    const conversation = await getConversation(req.user._id);
    const result = await runGenieTurn({ user: req.user, message, conversation, onEvent: send });
    send({ type: 'done', toolCalls: result.toolCalls.length, latencyMs: result.latencyMs, usage: result.usage, placedOrder: result.placedOrder?.order_id || null });
  } catch (err) {
    console.error('[chat]', err);
    send({ type: 'error', message: 'Something went wrong. Please try again.' });
  } finally {
    busy.delete(key);
    res.end();
  }
}));

export default router;
