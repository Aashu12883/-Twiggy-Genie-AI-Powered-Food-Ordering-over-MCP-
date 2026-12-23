// Thin wrapper around Gemini so the agent loop can be tested with a scripted fake LLM.
import { GoogleGenAI } from '@google/genai';
import { config } from '../config.js';

let client = null;

const RETRYABLE = /\b(429|500|502|503|504)\b|UNAVAILABLE|RESOURCE_EXHAUSTED|overloaded|high demand|aborted|timeout|fetch failed|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|network/i;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Models that hit a long quota limit (e.g. free-tier requests/day) are skipped until this time.
const cooldownUntil = new Map();
// Longest we'll wait for a per-minute quota to reset (free tier asks for up to ~60s). Longer = daily quota → fail.
const MAX_WAIT_MS = Number(process.env.GEMINI_MAX_WAIT_MS || 70000);

// Client-side throttle: stay under the free tier's requests-per-minute limit instead of waiting for 429s.
// Quotas are per model, so each model gets its own sliding one-minute window.
const recentCalls = new Map(); // model → timestamps (ms) of requests in the last minute

async function throttle(model) {
  const rpm = config.gemini.requestsPerMinute;
  if (!rpm) return;
  for (;;) {
    const now = Date.now();
    const calls = (recentCalls.get(model) || []).filter((t) => now - t < 60000);
    if (calls.length < rpm) {
      calls.push(now);
      recentCalls.set(model, calls);
      return;
    }
    const wait = 60000 - (now - calls[0]) + 100;
    console.warn(`[llm] ${model}: ${rpm} requests/min reached, pausing ${Math.round(wait / 1000)}s`);
    await sleep(wait);
  }
}

/** Reads Google's suggested wait ("retry in 12.3s" / retryDelay "12s") from a 429 error, in ms. */
function retryDelayMs(err) {
  const m = String(err?.message || '');
  const sec = /retry in ([\d.]+)s/i.exec(m)?.[1] ?? /"retryDelay\\?":\s*\\?"(\d+)s/.exec(m)?.[1];
  if (sec) return Math.ceil(Number(sec) * 1000);
  const hms = /retry in (?:(\d+)h)?(?:(\d+)m)?([\d.]+)s/i.exec(m);
  return hms ? ((+hms[1] || 0) * 3600 + (+hms[2] || 0) * 60 + Number(hms[3])) * 1000 : null;
}

function thinkingConfig() {
  if (config.gemini.thinkingLevel) return { thinkingLevel: config.gemini.thinkingLevel.toUpperCase() };
  if (config.gemini.thinkingBudget !== null) return { thinkingBudget: config.gemini.thinkingBudget };
  return null;
}

/**
 * Streams one model step. Yields { text } deltas, and finally returns
 * { parts, functionCalls, usage, model } where `parts` is the full model content to append to history
 * (it includes Gemini's thought signatures, which must be sent back on the next step).
 *
 * Reliability: each attempt has a timeout. Overload / rate-limit / timeout errors are retried, then the
 * next model in GEMINI_FALLBACK_MODELS is tried. We only retry while no text has been streamed yet,
 * so the user never sees duplicated text.
 */
export async function* geminiStep({ systemInstruction, contents, functionDeclarations }) {
  if (!config.gemini.apiKey) throw new Error('GEMINI_API_KEY is not set');
  client ||= new GoogleGenAI({ apiKey: config.gemini.apiKey });

  const tc = thinkingConfig();
  const all = [config.gemini.model, ...config.gemini.fallbackModels];
  let lastErr;

  // Rounds: try every model that isn't cooling down. A 429 puts that model on cooldown for as long as the API
  // asks and moves on to the next model. If all are cooling down and the soonest is back within MAX_WAIT_MS
  // (per-minute limits), wait for it; otherwise (daily quota) give up.
  for (let round = 0; round < 4; round++) {
    const now = Date.now();
    const models = all.filter((m) => (cooldownUntil.get(m) || 0) <= now);
    if (!models.length) {
      const soonest = Math.min(...all.map((m) => cooldownUntil.get(m)));
      if (soonest - now > MAX_WAIT_MS) break;
      console.warn(`[llm] all models rate-limited; waiting ${Math.round((soonest - now) / 1000)}s`);
      await sleep(soonest - now + 250);
      continue;
    }
    for (const model of models) {
      for (let attempt = 0; attempt < 2; attempt++) {
        const abort = new AbortController();
        const timer = setTimeout(() => abort.abort(), config.gemini.stepTimeoutMs);
        const parts = [];
        let usage = null;
        let streamedText = false;
        try {
          await throttle(model);
        const stream = await client.models.generateContentStream({
            model,
            contents,
            config: {
              systemInstruction,
              tools: [{ functionDeclarations }],
              temperature: 0.2,
              abortSignal: abort.signal,
              ...(tc && model === config.gemini.model ? { thinkingConfig: tc } : {}),
            },
          });
          for await (const chunk of stream) {
            if (chunk.usageMetadata) usage = chunk.usageMetadata;
            for (const part of chunk.candidates?.[0]?.content?.parts || []) {
              if (part.thought) continue; // internal reasoning summaries are not shown or stored
              parts.push(part);
              if (part.text) {
                streamedText = true;
                yield { text: part.text };
              }
            }
          }
          clearTimeout(timer);
          return {
            parts: mergeTextParts(parts),
            functionCalls: parts.filter((p) => p.functionCall).map((p) => p.functionCall),
            model,
            usage: {
              input: usage?.promptTokenCount || 0,
              output: (usage?.candidatesTokenCount || 0) + (usage?.thoughtsTokenCount || 0),
            },
          };
        } catch (err) {
          clearTimeout(timer);
          lastErr = abort.signal.aborted ? new Error(`timeout after ${config.gemini.stepTimeoutMs}ms on ${model}`) : err;
          if (streamedText || !RETRYABLE.test(String(lastErr?.message || lastErr))) throw lastErr;
          const wait = retryDelayMs(lastErr);
          console.warn(`[llm] ${model} attempt ${attempt + 1} failed: ${String(lastErr.message).slice(0, 80)}${wait ? ` (retry in ${Math.round(wait / 1000)}s)` : ''}`);
          if (abort.signal.aborted) break; // a slow model won't get faster on retry — try the next one
          if (wait) {
            cooldownUntil.set(model, Date.now() + wait); // rate-limited: skip this model until the API says it's back
            break;
          }
          await sleep(1000 * (attempt + 1)); // overload (503) / network blip: short backoff, same model
        }
      }
    }
  }
  throw lastErr;
}

/** Streaming splits text into many parts; merge adjacent plain-text parts to keep history compact. */
function mergeTextParts(parts) {
  const out = [];
  for (const p of parts) {
    const last = out[out.length - 1];
    const plain = (x) => x && x.text !== undefined && !x.functionCall && !x.thoughtSignature;
    if (plain(p) && plain(last)) last.text += p.text;
    else out.push({ ...p });
  }
  return out;
}
