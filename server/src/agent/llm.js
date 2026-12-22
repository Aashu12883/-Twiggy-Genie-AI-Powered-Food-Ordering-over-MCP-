// Thin wrapper around Gemini so the agent loop can be tested with a scripted fake LLM.
import { GoogleGenAI } from '@google/genai';
import { config } from '../config.js';

let client = null;

const RETRYABLE = /\b(429|500|502|503|504)\b|UNAVAILABLE|RESOURCE_EXHAUSTED|overloaded|high demand|aborted|timeout/i;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
  const models = [config.gemini.model, ...config.gemini.fallbackModels];
  let lastErr;

  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), config.gemini.stepTimeoutMs);
      const parts = [];
      let usage = null;
      let streamedText = false;
      try {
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
        console.warn(`[llm] ${model} attempt ${attempt + 1} failed: ${String(lastErr.message).slice(0, 120)}`);
        if (abort.signal.aborted) break; // a slow model won't get faster on retry — try the next one
        await sleep(700 * (attempt + 1));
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
