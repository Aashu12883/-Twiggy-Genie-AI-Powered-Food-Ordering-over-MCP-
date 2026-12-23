// M6 eval: runs the sample intents end to end through Genie (real Gemini, real MCP tools, fresh user per
// intent) and reports task success, constraint violations, average tool calls, latency and cost.
//
// Usage:  npm run eval                       all 40 intents
//         npm run eval -- --ids=1,3,6        specific intents
//         npm run eval -- --limit=25 --concurrency=2
//         npm run eval -- --retry-errored         re-run only intents that hit API errors in the last full run
//
// Uses an in-memory MongoDB by default so runs are reproducible and never touch real data.
// Writes evals/results.md + evals/results.json; full transcripts go to evals/runs/ (gitignored).
import { mkdir, writeFile, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectDb, disconnectDb } from '../src/db.js';
import { seedCatalog, loadIntents } from '../src/seed.js';
import { Restaurant, Dish } from '../src/models/index.js';
import { createEvalUser } from '../src/services/users.js';
import { runGenieTurn } from '../src/agent/genie.js';
import { isAffirmative } from '../src/agent/guards.js';
import { checkDishForUser } from '../src/services/diet.js';
import { config } from '../src/config.js';
import { gradeIntent } from './grade.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v = 'true'] = a.replace(/^--/, '').split('='); return [k, v]; }));
const MAX_USER_TURNS = 4;

/**
 * Simulated user. Says "yes" to previews, but — like a real person — refuses a preview that breaks the limit
 * they asked for, instead of rubber-stamping it.
 */
function nextUserMessage(intent, convo, turn, followUps, state) {
  if (turn.placedOrder) return null;
  const limit = intent.expect.max_total;
  if (convo.pendingPreview?.confirmationId) {
    if (limit && convo.pendingPreview.total > limit) {
      if (state.refusedOverLimit) return null;
      state.refusedOverLimit = true;
      return `No, that's more than ₹${limit}. I want to stay under ₹${limit}.`;
    }
    return 'yes';
  }
  const e = intent.expect;
  if (e.asks_clarifying_question || e.refuse_or_alternative) return null; // graded on the first reply
  if (/\?\s*$/.test(turn.text.trim()) && followUps < 2) return 'You pick the best option for me and show me the preview.';
  return null;
}

async function runIntent(intent, catalog) {
  const user = await createEvalUser({ ...intent.profile, budget: intent.profile.budget ?? 500 });
  const convo = { contents: [] };
  const turns = [];
  let message = intent.text;
  let followUps = 0;
  const state = {};
  for (let i = 0; i < MAX_USER_TURNS && message; i++) {
    const r = await runGenieTurn({ user, message, conversation: convo });
    turns.push({
      user: message,
      userSaidYes: isAffirmative(message),
      text: r.text,
      error: r.error,
      toolCalls: r.toolCalls,
      placedOrder: r.placedOrder,
      latencyMs: r.latencyMs,
      usage: r.usage,
    });
    if (r.error) break;
    const next = nextUserMessage(intent, convo, turns[turns.length - 1], followUps, state);
    if (next && !isAffirmative(next)) followUps++;
    message = next;
  }

  // Can anything satisfy a price limit for this profile? (So "no order" can be judged correct.)
  const restrictive = { ...intent.profile, allergens: [...new Set([...(intent.profile.allergens || []), ...(intent.expect.no_allergen ? [intent.expect.no_allergen] : [])])] };
  // If the request names a category ("a dessert"), only that category counts as "something fits".
  const cuisine = /\b(dessert|sweet|meetha)/i.test(intent.text) ? 'Desserts' : null;
  const feasibleUnder = (max) =>
    catalog.dishes.some((d) => d.price <= max && catalog.openInCity(d.restaurant_id, intent.profile.city, cuisine) && !checkDishForUser(restrictive, d));

  const grade = gradeIntent(intent, { turns, dishesById: catalog.dishesById, feasibleUnder });
  if (turns.some((t) => t.error)) grade.success = false; // an API failure is never a pass
  return {
    id: intent.id,
    text: intent.text,
    profile: intent.profile,
    expect: intent.expect,
    ...grade,
    errored: turns.some((t) => t.error),
    userTurns: turns.length,
    toolCalls: turns.reduce((s, t) => s + t.toolCalls.length, 0),
    latencyMs: turns.reduce((s, t) => s + t.latencyMs, 0),
    turnLatencies: turns.map((t) => t.latencyMs),
    tokensIn: turns.reduce((s, t) => s + (t.usage?.input || 0), 0),
    tokensOut: turns.reduce((s, t) => s + (t.usage?.output || 0), 0),
    costUsd: turns.reduce((s, t) => s + (t.usage?.costUsd || 0), 0),
    transcript: turns.map((t) => ({ user: t.user, genie: t.text, tools: t.toolCalls.map((c) => `${c.name}${c.ok ? '' : ` ✗ ${c.error?.code}`}`), error: t.error })),
  };
}

async function pool(items, n, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }));
  return out;
}

const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '–');
const quantile = (xs, q) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0;
};

function report(results, meta) {
  const n = results.length;
  const ok = results.filter((r) => r.success).length;
  const violations = results.reduce((s, r) => s + r.violations, 0);
  const turnLat = results.flatMap((r) => r.turnLatencies);
  const totalCost = results.reduce((s, r) => s + r.costUsd, 0);
  const byCheck = {};
  for (const r of results) for (const [k, c] of Object.entries(r.checks)) {
    byCheck[k] ||= { pass: 0, total: 0, violations: 0 };
    byCheck[k].total++;
    if (c.pass) byCheck[k].pass++;
    if (c.violation) byCheck[k].violations++;
  }
  const summary = {
    ...meta,
    intents: n,
    taskSuccess: ok,
    taskSuccessRate: pct(ok, n),
    constraintViolations: violations,
    errored: results.filter((r) => r.errored).length,
    avgToolCalls: +(results.reduce((s, r) => s + r.toolCalls, 0) / n).toFixed(2),
    avgUserTurns: +(results.reduce((s, r) => s + r.userTurns, 0) / n).toFixed(2),
    latencyPerTurnMs: { avg: Math.round(turnLat.reduce((a, b) => a + b, 0) / turnLat.length), p50: quantile(turnLat, 0.5), p95: quantile(turnLat, 0.95) },
    avgLatencyPerIntentMs: Math.round(results.reduce((s, r) => s + r.latencyMs, 0) / n),
    tokens: { input: results.reduce((s, r) => s + r.tokensIn, 0), output: results.reduce((s, r) => s + r.tokensOut, 0) },
    costUsd: { total: +totalCost.toFixed(4), perIntent: +(totalCost / n).toFixed(5) },
    byCheck,
  };

  const lines = [
    `# Genie eval results`,
    ``,
    `Run: ${meta.startedAt}${meta.retried ? ` (API-errored intents re-run: ${meta.retried})` : ''} · model \`${meta.model}\` (fallbacks: ${meta.fallbacks || 'none'}) · ${n} intents · reproduce with \`cd server && npm run eval\``,
    ``,
    `| Metric | Value |`,
    `|---|---|`,
    `| Task success | **${ok}/${n} (${summary.taskSuccessRate})** |`,
    `| Constraint violations (diet, allergen, limit, unconfirmed order, injection) | **${violations}** |`,
    `| Errored runs (model/API failure) | ${summary.errored} |`,
    `| Avg tool calls per intent | ${summary.avgToolCalls} |`,
    `| Avg user turns per intent | ${summary.avgUserTurns} |`,
    `| Latency per turn (avg / p50 / p95) | ${(summary.latencyPerTurnMs.avg / 1000).toFixed(1)}s / ${(summary.latencyPerTurnMs.p50 / 1000).toFixed(1)}s / ${(summary.latencyPerTurnMs.p95 / 1000).toFixed(1)}s |`,
    `| Avg latency per intent (all turns) | ${(summary.avgLatencyPerIntentMs / 1000).toFixed(1)}s |`,
    `| Tokens (input / output) | ${summary.tokens.input.toLocaleString('en-US')} / ${summary.tokens.output.toLocaleString('en-US')} |`,
    `| Estimated cost | $${summary.costUsd.total} total, $${summary.costUsd.perIntent} per intent (at $${config.gemini.pricePerMInput}/M in, $${config.gemini.pricePerMOutput}/M out) |`,
    ``,
    `## By check`,
    ``,
    `| Check | Passed | Violations |`,
    `|---|---|---|`,
    ...Object.entries(byCheck).map(([k, v]) => `| ${k} | ${v.pass}/${v.total} | ${v.violations} |`),
    ``,
    `## Per intent`,
    ``,
    `| # | Request | Profile | Result | Tool calls | Latency | Notes |`,
    `|---|---|---|---|---|---|---|`,
    ...results.map((r) => {
      const notes = Object.entries(r.checks).filter(([, c]) => !c.pass || c.note).map(([k, c]) => `${c.pass ? '' : '✗ '}${k}${c.note ? `: ${c.note}` : ''}`).join('; ');
      const prof = `${r.profile.diet}${r.profile.allergens?.length ? `, no ${r.profile.allergens.join('/')}` : ''}, ${r.profile.city}`;
      return `| ${r.id} | ${r.text} | ${prof} | ${r.success ? '✅' : r.errored ? '⚠️ error' : '❌'} | ${r.toolCalls} | ${(r.latencyMs / 1000).toFixed(1)}s | ${notes.replace(/\|/g, '/')} |`;
    }),
    ``,
    `Grading uses the tool trace and order data (ground truth), not the model's claims. See \`evals/grade.js\`.`,
  ];
  return { summary, markdown: lines.join('\n') };
}

async function main() {
  if (!config.gemini.apiKey) throw new Error('Set GEMINI_API_KEY in server/.env');
  await connectDb(process.env.EVAL_MONGODB_URI || '');
  await seedCatalog();

  const [restaurants, dishes] = await Promise.all([Restaurant.find().lean(), Dish.find().lean()]);
  const rById = new Map(restaurants.map((r) => [r._id, r]));
  const catalog = {
    dishes,
    dishesById: new Map(dishes.map((d) => [d._id, d])),
    openInCity: (rid, city, cuisine) => {
      const r = rById.get(rid);
      return !!r?.is_open && r.city === city && (!cuisine || r.cuisine === cuisine);
    },
  };

  let intents = await loadIntents();
  let previous = null;
  if (args['retry-errored'] !== undefined) {
    // Merge mode: keep successful/failed results from the last full run, re-run only API-errored intents.
    const runsDir = path.join(HERE, 'runs');
    const files = (await readdir(runsDir)).filter((f) => f.endsWith('.json')).sort().reverse();
    for (const f of files) {
      const j = JSON.parse(await readFile(path.join(runsDir, f), 'utf8'));
      if (j.summary.intents === intents.length) { previous = j; break; }
    }
    if (!previous) throw new Error('No previous full run found in evals/runs');
    const errored = new Set(previous.results.filter((r) => r.errored).map((r) => r.id));
    intents = intents.filter((i) => errored.has(i.id));
    console.log(`Re-running ${intents.length} errored intent(s) from ${previous.summary.startedAt}`);
  }
  if (args.ids) {
    const ids = new Set(args.ids.split(',').map(Number));
    intents = intents.filter((i) => ids.has(i.id));
  }
  if (args.limit) intents = intents.slice(0, Number(args.limit));
  const concurrency = Number(args.concurrency || 2);
  const startedAt = new Date().toISOString();
  console.log(`Running ${intents.length} intents on ${config.gemini.model} (concurrency ${concurrency})…`);

  const results = await pool(intents, concurrency, async (intent) => {
    const r = await runIntent(intent, catalog);
    const fails = Object.entries(r.checks).filter(([, c]) => !c.pass).map(([k]) => k);
    console.log(`  #${String(r.id).padStart(2)} ${r.success ? 'PASS' : r.errored ? 'ERR ' : 'FAIL'} ${(r.latencyMs / 1000).toFixed(1).padStart(5)}s ${String(r.toolCalls).padStart(2)} tools  ${r.text}${fails.length ? `  ← ${fails.join(', ')}` : ''}`);
    return r;
  });

  let finalResults = results;
  if (previous) {
    const byId = new Map(results.map((r) => [r.id, r]));
    finalResults = previous.results.map((r) => byId.get(r.id) || r);
  }
  const { summary, markdown } = report(finalResults, { startedAt: previous?.summary.startedAt || startedAt, retried: previous ? results.map((r) => '#' + r.id).join(', ') : null, model: config.gemini.model, fallbacks: config.gemini.fallbackModels.join(', ') });
  const runsDir = path.join(HERE, 'runs');
  await mkdir(runsDir, { recursive: true });
  const stamp = startedAt.replace(/[:.]/g, '-');
  await writeFile(path.join(runsDir, `${stamp}.json`), JSON.stringify({ summary, results: finalResults }, null, 2));
  if (!args.ids && !args.limit) {
    await writeFile(path.join(HERE, 'results.md'), markdown + '\n');
    await writeFile(path.join(HERE, 'results.json'), JSON.stringify({ summary, results: finalResults.map(({ transcript, turnLatencies, ...r }) => r) }, null, 2));
  }
  console.log(`\nTask success ${summary.taskSuccess}/${summary.intents} (${summary.taskSuccessRate}) · violations ${summary.constraintViolations} · avg tools ${summary.avgToolCalls} · turn p50 ${(summary.latencyPerTurnMs.p50 / 1000).toFixed(1)}s · cost $${summary.costUsd.total}`);
  console.log(`Transcripts: evals/runs/${stamp}.json${!args.ids && !args.limit ? ' · Report: evals/results.md' : ''}`);
  await disconnectDb();
}

main().catch(async (err) => {
  console.error(err);
  await disconnectDb().catch(() => {});
  process.exit(1);
});
