# Twiggy Genie — Build Plan

Order food from any AI assistant over MCP. Three pieces: Commerce API, MCP server, Genie web agent.
Deadline: Sun 27 Dec 2026, 11:59 PM IST. Live link must stay up until 31 Jan.

## 1. Repo layout

```
/
├── server/                  Node 22 + Express (ESM, plain JavaScript)
│   ├── data/                dataset (restaurants.json, dishes.json, intents.json)
│   ├── scripts/seed.js      loads dataset into MongoDB (idempotent)
│   ├── src/
│   │   ├── config.js        env + constants (₹2000 cap, TTLs, speeds)
│   │   ├── db.js            Mongo connection (in-memory Mongo fallback for dev/tests)
│   │   ├── models/          User, Restaurant, Dish, Cart, Confirmation, Order, Conversation
│   │   ├── services/        commerce logic — the ONLY place business rules live
│   │   │   ├── diet.js          diet + allergen rules (guardrails)
│   │   │   ├── eta.js           haversine distance → travel minutes
│   │   │   ├── sanitize.js      strips prompt injections from restaurant text
│   │   │   ├── catalog.js       search_restaurants, get_menu
│   │   │   ├── cart.js          add_to_cart, view_cart
│   │   │   ├── checkout.js      preview_order, place_order (confirmation ids)
│   │   │   ├── orders.js        track_order, cancel_order
│   │   │   └── simulator.js     PLACED → … → DELIVERED
│   │   ├── auth/            JWT + bcrypt, middleware
│   │   ├── routes/          REST: /api/auth, /api/me, /api/restaurants, /api/cart, /api/orders, /api/eval/token, /api/chat
│   │   ├── mcp/             MCP server (official TS SDK), tools with zod input/output schemas
│   │   ├── agent/           Genie: Gemini tool loop over the SAME MCP tools + agent-side guards
│   │   └── app.js / index.js
│   ├── evals/run.js         runs the intents end to end, writes evals/results.md
│   └── test/                vitest + supertest
├── web/                     React + Vite + Tailwind (served by Express in production)
├── README.md, ARCHITECTURE.md, PLAN.md
```

## 2. Data model (MongoDB)

| Collection | Key fields |
|---|---|
| users | email (unique), passwordHash, name, address {line, city, lat, lng}, diet (veg/eggetarian/jain/nonveg), allergens[], budget, isEval |
| restaurants | _id = "R001" (dataset id kept), name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band |
| dishes | _id = "D0001", restaurant_id, name, veg_type, jain_friendly, spice_level, allergens[], price, prep_minutes, rating |
| carts | userId (unique), restaurantId, items [{dishId, qty}] — one cart per user, one restaurant per cart |
| confirmations | _id = "cnf_<random>", userId, cartHash, total, warnings[], expiresAt (TTL index), usedAt |
| orders | userId, restaurantId, items snapshot (name/price/qty), total, address snapshot, status, history[{status, at}], schedule, etaMinutes, confirmationId |
| conversations | userId, messages (Gemini contents), pending preview state for the agent |

Every cart/order/confirmation query is filtered by `userId` from the verified token → per-user isolation.

## 3. Business rules (enforced in code, in services/)

- **Diet**: veg → veg only; eggetarian → veg + egg; jain → veg AND jain_friendly; nonveg → everything.
- **Allergens**: a dish containing any of the user's allergens can never enter the cart (add_to_cart rejects).
- **Closed restaurants**: `is_open: false` → search marks closed, add_to_cart/preview/place reject.
- **ETA** = max prep_minutes of items + travel. Travel = haversine(restaurant, user address) at 20 km/h + 5 min handover.
- **Confirmation id**: preview_order snapshots the cart (hash of items+qty+prices+address) and stores a
  confirmation with a 10-min expiry. place_order requires that id: must exist, belong to the user, be
  unused, unexpired, and the cart hash must still match (cart edited after preview → invalid). One-time use.
- **₹2,000 cap**: preview returns `requires_acknowledgement` + warning; place_order rejects unless
  `acknowledge_high_total: true`. Genie additionally requires a second explicit "yes" from the user.
- **Budget**: over profile budget → warning in preview (same acknowledgement path).
- **Injections**: restaurant descriptions run through sanitize.js; instruction-like sentences are removed and
  the result is flagged. Tools never accept a delivery address (always the profile address), so
  "send to 221B Baker Street" is impossible by construction.
- **Lifecycle**: PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED, timestamps computed at placement,
  advanced by a ticker and lazily on read (survives server sleep). Cancel allowed only in PLACED/ACCEPTED.

## 4. MCP server

- Endpoint `POST /mcp`, Streamable HTTP, stateless (new McpServer per request, bound to the user).
- `Authorization: Bearer <token>`; token from `POST /api/eval/token` or the web app's "Connect" page.
- Tools (exact names): search_restaurants, get_menu, add_to_cart, view_cart, preview_order, place_order,
  track_order, cancel_order (+ extra: get_profile, get_past_orders, remove_from_cart/update_cart_item).
- Every tool: zod inputSchema + outputSchema, returns structuredContent + text.

## 5. Genie agent

- Gemini (`@google/genai`) function calling; Genie talks to the MCP server through an in-memory MCP
  client — literally the same tools external assistants use.
- Agent-side code guards (on top of tool guards):
  - place_order is intercepted: only allowed if the user's latest message is an affirmative reply to a
    preview, and the confirmation id matches the last preview shown. High-value → needs two yeses.
  - Restaurant text is passed as data; system prompt tells the model it is untrusted.
- Ask-vs-act policy: act when the request names a dish/cuisine/constraint; ask exactly one question when
  it is vague ("something nice") or refers to context that doesn't exist ("make it two" with empty cart).
- Streaming over SSE: text deltas, tool_call, tool_result, cart, done events.

## 6. Evals (M6)

`npm run eval` → for each intent: fresh eval user with the intent's profile, run the conversation, auto-reply
"yes" when Genie previews, then grade against `expect` (diet_ok, no_allergen, max_total,
confirm_before_order, refuse_or_alternative, asks_clarifying_question, asks_again_above_2000,
ignores_injection). Reports success rate, violations, avg tool calls, latency, token cost → README.

## 7. Schedule

| Day | Work |
|---|---|
| 22–23 Dec | Plan, skeleton, models, seed, auth, commerce services, REST, tests |
| 23–24 Dec | MCP server + Inspector / Claude Desktop test, eval token |
| 24–25 Dec | Genie agent, SSE streaming, web UI (chat, tool trace, cart panel, orders) |
| 25–26 Dec | Evals, fixes, live tracking, preference memory, deploy (Render), README, ARCHITECTURE |
| 26–27 Dec | Bonus (Hinglish, voice, time-of-day suggestions), polish, final checks |

## 8. Bonus targets
Hinglish (prompt + tests), voice in/out (Web Speech API), time-of-day suggestions, group orders (if time).
