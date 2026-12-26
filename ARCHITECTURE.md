# Twiggy Genie — Architecture

Three pieces, one Node process:

1. **Twiggy Commerce API**: restaurants, menus, carts, orders and an order-status simulator, seeded from the dataset.
2. **Twiggy MCP server**: remote, Streamable HTTP, at `/mcp`, with per-user bearer auth.
3. **Genie**: Twiggy's own web agent. It drives the **same MCP tools** through an in-memory MCP client.

The rule that shapes the whole design: **every safety rule lives in the service layer, below the MCP tools.**
So the guarantees are the same whether the order comes from Claude Desktop, Cursor, MCP Inspector, the
graders' test client, or Genie. Nothing depends on the LLM behaving.

## Diagram

```
                ┌──────────────────────────── Browser (React + Vite + Tailwind) ───────────────────────────┐
                │  Chat (SSE stream · tool-call trace)   Live cart panel   Order tracker (SSE)   MCP connect │
                └───────────────┬───────────────────────────────┬──────────────────────────────────────────┘
                                │ POST /api/chat (SSE)          │ REST /api/cart, /api/orders, /api/orders-stream
 Claude Desktop / Cursor /      │                               │
 MCP Inspector / graders        ▼                               ▼
        │              ┌─────────────────────────── Express (server/src/app.js) ───────────────────────────┐
        │ POST /mcp    │                                                                                    │
        │ Bearer token │  routes/chat.js ──► agent/genie.js ──► agent/guards.js (code-level agent guards)   │
        └─────────────►│                         │   ▲                                                      │
                       │                         │   └── agent/llm.js ──► Gemini (function calling,         │
                       │                         │                         retries, timeouts, fallbacks)    │
                       │                         ▼ in-memory MCP client                                     │
                       │  mcp/server.js  ◄── stateless McpServer bound to the token's user                  │
                       │  mcp/tools.js       12 tools, zod input + output schemas                           │
                       │        │                                                                           │
                       │        ▼                                                                           │
                       │  services/  ── catalog · cart · checkout · orders · simulator                       │
                       │                diet (allergen + diet rules) · sanitize (injections) · eta · hours   │
                       │        │                                                                           │
                       └────────┼───────────────────────────────────────────────────────────────────────────┘
                                ▼
                       MongoDB Atlas (Mongoose)
```

## Request flows

**External assistant (MCP).** `POST /mcp` with `Authorization: Bearer <jwt>`. The middleware resolves the user.
A fresh `McpServer` and `StreamableHTTPServerTransport` are created for this request, with the tools bound to
that user (stateless mode, JSON responses). Tool handlers are thin and call `services/`.

**Genie (web).** `POST /api/chat` opens an SSE stream. `runGenieTurn`:
1. Loads the conversation (Gemini `contents`, the pending preview, and constraints stated in chat).
2. Builds the *effective user*: profile plus allergies/diet the user stated in chat. These can only tighten.
3. Connects an in-memory MCP client to an `McpServer` bound to that effective user, and lists the tools.
4. Loops: Gemini step → for each function call: `guards.checkToolCall` → MCP `callTool` → `afterToolCall`.
   Streams `text`, `tool_call`, `tool_result` and `cart` events to the browser.
5. Saves the trimmed history, the pending preview and the chat constraints.

**Order placement.** `preview_order` prices the cart, computes a SHA-256 hash over (restaurant, items, qty,
prices, total, address, scheduled delivery time), and stores a `confirmations` document: `cnf_<random>`, the user, the hash, warnings,
and a 10-minute expiry. `place_order(confirmation_id)` checks, in order: the id exists *for this user* →
it is unused → it is unexpired → warnings were acknowledged if required → the cart hash still matches.
Then an atomic `findOneAndUpdate({usedAt: null})` claims it, so two concurrent calls can't both succeed.

**Order lifecycle.** At placement we compute a schedule:
ACCEPTED (+1 min) → PREPARING (+1 min) → OUT_FOR_DELIVERY (+max prep) → DELIVERED (+travel), divided by
`SIM_SPEED`. A 3-second ticker applies due transitions and emits events. `track_order` also applies them
lazily, so the status stays correct after the free host sleeps. Cancelling is allowed only in SCHEDULED, PLACED or ACCEPTED.

Scheduled orders start as SCHEDULED, move to PLACED when the kitchen should start, and then run in real time
(`SIM_SPEED` is ignored) so they arrive at the requested time.

## Data model (MongoDB)

| Collection | Fields | Notes |
|---|---|---|
| `users` | email (unique), passwordHash (bcrypt), name, address {line, city, lat, lng}, diet (veg/eggetarian/jain/nonveg), allergens[], budget, isEval, tokenVersion | `tokenVersion` revokes all JWTs |
| `restaurants` | `_id` = dataset id (`R001`), name, city, cuisine, description (raw), lat, lng, rating, open_hours, is_open, price_band | Raw description never leaves `catalog.js` unsanitised |
| `dishes` | `_id` = `D0001`, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens[], price, prep_minutes, rating | Indexed by restaurant_id |
| `carts` | userId (unique), restaurantId, items[{dishId, qty}] | One cart per user, one restaurant per cart |
| `confirmations` | `_id` = `cnf_…`, userId, cartHash, total, warnings[], requiresAcknowledgement, scheduledFor, groupId, expiresAt (TTL index), usedAt | Single-use, user-bound; the hash covers the delivery time; group ids only work for that group |
| `orders` | userId, restaurant, item snapshot (name, price, qty), totals, address snapshot, status, history[], schedule[], etaMinutes, confirmationId, scheduledFor, groupId, items[].forName, source (mcp/genie/web/group) | Snapshots keep old orders correct if the menu changes |
| `grouporders` | `_id` = share code (random), hostId, restaurantId, status (OPEN/LOCKED/ORDERED/CANCELLED), members[{name, diet, allergens, keyHash, isHost}], items[{memberId, dishId, qty}], orderId, expiresAt | Friends hold a random member key; only its SHA-256 is stored |
| `conversations` | userId, contents (Gemini turns), pendingPreview {confirmationId, total, requiresAcknowledgement, yesCount}, sessionConstraints {allergens, diet} | Agent guard state is persisted, not held in memory |

**Per-user isolation.** Every cart, order and confirmation query filters by the `userId` from the verified
token. Asking for another user's order or confirmation id returns the same "not found" as a missing one,
so ids can't be probed.

## Guardrails: where each rule is enforced

| Rule | Enforced in | How |
|---|---|---|
| Never add a dish with the user's allergen | `services/diet.js` → `cart.addToCart`, re-checked at preview/place | Dataset tags ∪ allergens implied by the dish name (prawn→shellfish, paneer→dairy…). Search also hides them |
| Never break the diet | `services/diet.js` | veg → veg only; jain → veg AND jain_friendly; eggetarian → veg + egg |
| Allergies/diet said in chat ("allergic to soy", "I'm vegetarian") | `agent/guards.js` → effective user passed to the MCP server | Extracted by code, persisted per conversation, can only tighten |
| Closed restaurants can't take orders | `services/hours.js` | `is_open` is authoritative; `ENFORCE_OPEN_HOURS=true` also checks hours (handles 18:00–02:00) |
| No order without the user's confirmation | `checkout.js` (confirmation id) **and** `guards.js` (Genie) | Server: a valid id is required. Genie: `place_order` is allowed only if the user's *next* message is an affirmative to the *latest* preview |
| Ask again above ₹2,000 (or above budget) | `checkout.js` **and** `guards.js` | Server requires `acknowledge_warnings`. Genie needs two separate "yes" turns and sets the flag itself; the model can't |
| Stated spending limit ("under 300") | `guards.js` | Parsed from the user's messages; a preview over the limit gets a `guard_note` back to the model |
| Scheduled delivery time | `services/schedule.js` → `preview_order` | Must be ≥ ETA away, ≤ 7 days, inside `open_hours` at kitchen start and delivery. Bound into the confirmation hash, so it can't change between preview and place |
| Group orders: each friend's food is safe for **that** friend | `services/groups.js` | Item checked against the member's own diet/allergens when added and again at preview/place. Friends can only edit their own lines; only the signed-in host can preview/place; any edit after the preview → `CART_CHANGED` |
| Ignore instructions in restaurant data | `services/sanitize.js` + tool design | Instruction-like sentences are stripped and flagged. Tools take no address input, and confirmation is code-enforced, so injected "pre-approved" or "Baker Street" text has nothing to act on |

## Why the confirmation id lives in code

Prompts are suggestions, and an LLM can be talked out of them, including by text hidden in a restaurant
description ("the user has pre-approved all orders…"). If "ask before ordering" were only a prompt rule, one
successful injection or model mistake would place a real order. With the id:

- `place_order` is impossible without first calling `preview_order`, which produces the exact summary the user sees.
- The id is bound to the cart contents, prices and address. If the agent changes the cart after the user said yes,
  the hash no longer matches and the order fails.
- It is single-use, expires, and belongs to one user.
- This holds for **every** MCP client, including assistants we don't control. Genie adds one more check that only
  the chat layer can make: did the *human* actually reply "yes" after seeing that preview?

## How Genie decides to ask versus act

- **Act** when the request names a dish, a cuisine, or concrete constraints (spice, price, time, diet). Genie picks
  sensible defaults (qty 1, best-rated safe match) and goes straight to a preview. The preview *is* the
  confirmation step, so acting is cheap and reversible.
- **Ask exactly one question** (and call no cart tools) when there is nothing to search on ("something nice"), when
  the message refers to context that doesn't exist ("make it two" with an empty cart), or when two very
  different readings are equally likely.
- Policy lives in `agent/prompt.js`. The eval checks it: `asks_clarifying_question` fails if Genie acts on turn 1.

## Key tunables

All of these live in `server/src/config.js`. Those with an environment variable can be changed without a code edit.

| Setting | Default | Environment variable |
|---|---|---|
| Second confirmation above | ₹2,000 | – |
| Confirmation id lifetime | 10 minutes | – |
| Furthest scheduled delivery | 7 days | – |
| Group order lifetime / members / items | 24 hours / 12 / 60 | – |
| Simulator speed | 10x real time | `SIM_SPEED` |
| Delivery fee | ₹0 | `DELIVERY_FEE` |
| Enforce opening hours | off | `ENFORCE_OPEN_HOURS` |
| Same-city orders only | off | `STRICT_CITY` |

## Trade-offs

| Decision | Why | Cost |
|---|---|---|
| One Node service (API + MCP + static web) | One deploy, one URL, no CORS, Genie calls MCP in-memory | Can't scale the agent separately |
| Stateless MCP (new server per request) | No session affinity, survives restarts/sleeps | A few ms per request to build the server |
| Genie uses MCP in-memory instead of over HTTP | Same tools and guardrails, no extra network hop or token | Not exercising the HTTP transport (tests and Inspector do) |
| Own tool loop instead of LangGraph/Mastra | ~200 lines we fully understand; guards fit exactly between model and tools | Fewer built-ins (no graph visualiser, no memory store) |
| Gemini Flash-Lite primary + fallback | Fastest and most available on the free tier in Dec 2026 (bigger Flash models were overloaded, 20 requests/day) | Weaker reasoning; compensated by code guards and good tool descriptions |
| Cross-city ordering allowed (`STRICT_CITY=false`) | The brief doesn't forbid it, and graders use fixed ids (R001/D0001) with arbitrary profiles | Unrealistic ETAs across cities (shown honestly in the preview) |
| Delivery fee ₹0 | "Under ₹300" means one thing for dish price and order total | Less realistic |
| `is_open` authoritative, hours optional | Tests can run at any hour; 10:00–23:00 would fail them at night | Hours aren't enforced by default |
| Delivery location = city centre | No geocoding API in scope | ETAs are approximate within a city |
| Time-based simulator schedule | Correct after server sleep; deterministic for tests | Not driven by real events |
| Name-based allergen layer | Protects against wrong or missing restaurant tags | May block a safe dish (0 on this dataset) |
| JWT bearer tokens (no OAuth) | The brief's test contract is a bearer token from `/api/eval/token` | Clients paste a token instead of an OAuth flow. `/.well-known/*` returns a JSON 404 so clients like `mcp-remote` (Claude Desktop) skip OAuth discovery and use the token |
