// Genie: a Gemini tool-calling loop over the SAME MCP tools external assistants use.
//
// One user message = one "turn":
//   user text → [model step → tool calls → tool results]* → final model text
// Every tool call goes through guards.checkToolCall (code, not prompt) and then through an in-memory MCP
// client to the Twiggy MCP server bound to this user — so all MCP-side guardrails apply too.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '../mcp/server.js';
import { viewCart } from '../services/cart.js';
import { buildSystemPrompt } from './prompt.js';
import { geminiStep } from './llm.js';
import { startTurn, checkToolCall, afterToolCall, statedMaxTotal, CART_MUTATIONS } from './guards.js';
import { config } from '../config.js';

const MAX_HISTORY = 60; // Gemini content entries kept per conversation
const CART_TOOLS = new Set([...CART_MUTATIONS, 'view_cart', 'preview_order', 'place_order']);

async function connectTools(user) {
  const server = createMcpServer(user, { source: 'genie' });
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'genie', version: '1.0.0' });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  const { tools } = await client.listTools();
  const functionDeclarations = tools.map((t) => {
    const { $schema, ...schema } = t.inputSchema;
    return { name: t.name, description: t.description, parametersJsonSchema: schema };
  });
  return { client, functionDeclarations, close: () => Promise.all([client.close(), server.close()]) };
}

function userTexts(contents) {
  return contents
    .filter((c) => c.role === 'user')
    .flatMap((c) => c.parts.filter((p) => typeof p.text === 'string').map((p) => p.text));
}

/** Drops the oldest turns, always cutting at a user text message so call/response pairs stay intact. */
function trimHistory(contents) {
  if (contents.length <= MAX_HISTORY) return contents;
  for (let i = contents.length - MAX_HISTORY; i < contents.length; i++) {
    const c = contents[i];
    if (c.role === 'user' && c.parts.some((p) => typeof p.text === 'string')) return contents.slice(i);
  }
  return contents.slice(-2);
}

function summarize(name, result) {
  if (!result) return '';
  switch (name) {
    case 'search_restaurants': return `${result.count} restaurant(s) found`;
    case 'get_menu': return `${result.dishes?.length ?? 0} dishes at ${result.restaurant?.name}`;
    case 'add_to_cart': case 'update_cart_item': case 'view_cart': case 'clear_cart':
      return `cart: ${result.item_count} item(s), ₹${result.total}`;
    case 'preview_order': return `preview ₹${result.cart?.total}${result.requires_acknowledgement ? ' (needs re-confirmation)' : ''}`;
    case 'place_order': return `order ${result.order_id} placed`;
    case 'track_order': return `order is ${result.status}`;
    case 'cancel_order': return `order ${result.status}`;
    default: return 'ok';
  }
}

/**
 * Runs one user turn.
 * @param {object} p
 * @param {object} p.user        Mongoose user document
 * @param {string} p.message     the user's message
 * @param {object} p.conversation { contents: [], pendingPreview } — mutated; saved if it has .save()
 * @param {function} [p.onEvent] receives streaming events: text, tool_call, tool_result, cart, error
 * @param {function} [p.llmStep] model step generator (defaults to Gemini; tests pass a fake)
 */
export async function runGenieTurn({ user, message, conversation, onEvent = () => {}, llmStep = geminiStep, maxSteps = 8 }) {
  const started = Date.now();
  const tools = await connectTools(user);
  const profile = user.toProfile();
  const systemInstruction = buildSystemPrompt(profile);

  const contents = [...(conversation.contents || [])];
  const turn = startTurn(conversation.pendingPreview, message);
  contents.push({ role: 'user', parts: [{ text: message }] });
  const maxTotal = statedMaxTotal(userTexts(contents));

  const trace = [];
  const usage = { input: 0, output: 0, steps: 0 };
  let finalText = '';
  let placedOrder = null;

  try {
    for (let step = 0; step < maxSteps; step++) {
      const gen = llmStep({ systemInstruction, contents, functionDeclarations: tools.functionDeclarations });
      let r;
      let stepText = '';
      while (!(r = await gen.next()).done) {
        if (r.value.text) {
          stepText += r.value.text;
          onEvent({ type: 'text', delta: r.value.text });
        }
      }
      const { parts, functionCalls, usage: u } = r.value;
      usage.input += u?.input || 0;
      usage.output += u?.output || 0;
      usage.steps += 1;
      if (stepText) finalText += (finalText ? '\n' : '') + stepText;
      if (!parts.length) break;
      contents.push({ role: 'model', parts });
      if (!functionCalls.length) break;

      const responses = [];
      for (const fc of functionCalls) {
        const callId = fc.id || `${fc.name}-${trace.length}`;
        const args = fc.args || {};
        onEvent({ type: 'tool_call', id: callId, name: fc.name, args });

        let ok = false;
        let payload;
        const verdict = checkToolCall(turn, fc.name, args);
        if (!verdict.allow) {
          payload = { error: { code: 'BLOCKED_BY_GENIE', message: verdict.reason } };
        } else {
          const res = await tools.client.callTool({ name: fc.name, arguments: verdict.args });
          if (res.isError) {
            payload = JSON.parse(res.content[0].text);
          } else {
            ok = true;
            payload = { result: res.structuredContent };
          }
        }
        afterToolCall(turn, fc.name, ok, payload.result);

        // Code-level check of the user's own stated limit ("under 300"): tell the model before it shows the preview.
        if (ok && fc.name === 'preview_order' && maxTotal && payload.result.cart.total > maxTotal) {
          payload.guard_note = `The total ₹${payload.result.cart.total} is above the user's stated limit of ₹${maxTotal}. Change the cart to fit, or tell the user nothing fits — do not ask them to confirm this order as-is.`;
        }
        if (ok && fc.name === 'place_order') placedOrder = payload.result;

        const entry = { id: callId, name: fc.name, args: verdict.allow ? verdict.args : args, ok, summary: ok ? summarize(fc.name, payload.result) : payload.error?.message, error: ok ? undefined : payload.error };
        trace.push({ ...entry, result: payload.result });
        onEvent({ type: 'tool_result', ...entry, result: payload.result });
        if (ok && CART_TOOLS.has(fc.name)) onEvent({ type: 'cart', cart: JSON.parse(JSON.stringify(await viewCart(user))) });

        responses.push({ functionResponse: { id: fc.id, name: fc.name, response: payload } });
      }
      contents.push({ role: 'user', parts: responses });

      if (step === maxSteps - 1) {
        const msg = 'Sorry, that took too many steps. Could you rephrase or tell me a bit more?';
        finalText += msg;
        onEvent({ type: 'text', delta: msg });
        contents.push({ role: 'model', parts: [{ text: msg }] });
      }
    }
  } catch (err) {
    await tools.close();
    console.error('[genie] turn failed:', err.message);
    const friendly = /429|quota|RESOURCE_EXHAUSTED/i.test(err.message)
      ? 'Genie is getting too many requests right now. Please try again in a minute.'
      : 'Genie hit a problem talking to the AI model. Please try again.';
    onEvent({ type: 'error', message: friendly });
    // History is left unchanged so a failed turn never leaves half a tool exchange behind.
    return { text: friendly, error: err.message, toolCalls: trace, usage, latencyMs: Date.now() - started };
  }

  await tools.close();
  conversation.contents = trimHistory(contents);
  conversation.pendingPreview = turn.pending || { confirmationId: null, total: null, requiresAcknowledgement: false, yesCount: 0 };
  if (typeof conversation.save === 'function') {
    conversation.markModified?.('contents');
    await conversation.save();
  }

  const cost = (usage.input * config.gemini.pricePerMInput + usage.output * config.gemini.pricePerMOutput) / 1e6;
  return { text: finalText, toolCalls: trace, placedOrder, usage: { ...usage, costUsd: cost }, latencyMs: Date.now() - started };
}

/** Converts stored Gemini contents into simple chat messages for the UI. */
export function toChatMessages(contents = []) {
  const messages = [];
  const pendingTools = new Map();
  for (const c of contents) {
    if (c.role === 'user') {
      for (const p of c.parts) {
        if (typeof p.text === 'string') messages.push({ role: 'user', text: p.text, tools: [] });
        if (p.functionResponse) {
          const t = pendingTools.get(p.functionResponse.id || p.functionResponse.name);
          if (t) {
            const resp = p.functionResponse.response || {};
            t.ok = !resp.error;
            t.summary = resp.error ? resp.error.message : summarize(t.name, resp.result);
          }
        }
      }
    } else if (c.role === 'model') {
      let msg = messages[messages.length - 1];
      if (!msg || msg.role !== 'assistant') {
        msg = { role: 'assistant', text: '', tools: [] };
        messages.push(msg);
      }
      for (const p of c.parts) {
        if (p.text) msg.text += (msg.text ? '\n' : '') + p.text;
        if (p.functionCall) {
          const t = { name: p.functionCall.name, args: p.functionCall.args, ok: null, summary: '' };
          msg.tools.push(t);
          pendingTools.set(p.functionCall.id || p.functionCall.name, t);
        }
      }
    }
  }
  return messages;
}
