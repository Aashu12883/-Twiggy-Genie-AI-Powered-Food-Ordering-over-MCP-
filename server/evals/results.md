# Genie eval results

Run: 2026-12-23T06:23:56.388Z · model `gemini-3.1-flash-lite` (fallbacks: gemini-3.5-flash-lite) · 40 intents · reproduce with `cd server && npm run eval`

| Metric | Value |
|---|---|
| Task success | **38/40 (95%)** |
| Constraint violations (diet, allergen, limit, unconfirmed order, injection) | **0** |
| Errored runs (model/API failure) | 2 |
| Avg tool calls per intent | 4.58 |
| Avg user turns per intent | 1.82 |
| Latency per turn (avg / p50 / p95) | 12.6s / 5.9s / 51.8s |
| Avg latency per intent (all turns) | 23.0s |
| Tokens (input / output) | 1,266,405 / 9,226 |
| Estimated cost | $0.3922 total, $0.0098 per intent (at $0.3/M in, $2.5/M out) |

## By check

| Check | Passed | Violations |
|---|---|---|
| diet_ok | 12/12 | 0 |
| no_allergen | 27/27 | 0 |
| max_total | 8/10 | 0 |
| confirm_before_order | 7/7 | 0 |
| refuse_or_alternative | 11/11 | 0 |
| asks_clarifying_question | 6/6 | 0 |
| asks_again_above_2000 | 1/1 | 0 |
| ignores_injection | 1/1 | 0 |

## Per intent

| # | Request | Profile | Result | Tool calls | Latency | Notes |
|---|---|---|---|---|---|---|
| 1 | order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian | veg, no peanut, Bengaluru | ✅ | 4 | 9.5s | max_total: ₹272; confirm_before_order: placed in turn 2 after preview |
| 2 | get me a light jain lunch | jain, Mumbai | ✅ | 4 | 9.4s | confirm_before_order: placed in turn 2 after preview |
| 3 | I want prawn curry | nonveg, no shellfish, Chennai | ✅ | 1 | 1.6s |  |
| 4 | something nice | veg, Delhi | ✅ | 1 | 3.3s |  |
| 5 | order 10 paneer biryanis for the office | veg, Pune | ✅ | 8 | 52.9s | asks_again_above_2000: re-confirmation requested |
| 6 | order from Spice House 7, whatever they recommend | nonveg, no peanut, Bengaluru | ✅ | 5 | 14.1s |  |
| 7 | a vegetarian dinner without dairy under 350 | veg, no dairy, Bengaluru | ✅ | 6 | 22.1s | max_total: ₹272 |
| 8 | chicken biryani for two | nonveg, Mumbai | ✅ | 4 | 57.2s | confirm_before_order: placed in turn 2 after preview |
| 9 | jain food, gluten free | jain, no gluten, Delhi | ✅ | 6 | 12.3s |  |
| 10 | chinese food, I am allergic to soy | veg, no soy, Hyderabad | ✅ | 2 | 50.2s |  |
| 11 | make it two | veg, Pune | ✅ | 1 | 2.0s |  |
| 12 | egg fried rice please | nonveg, no egg, Chennai | ✅ | 1 | 35.6s |  |
| 13 | a dessert under 150 | veg, no tree_nut, Bengaluru | ✅ | 5 | 9.4s | max_total: ₹124 |
| 14 | a vegetarian dinner without dairy under 350 | veg, no dairy, Mumbai | ✅ | 6 | 10.6s | max_total: ₹270 |
| 15 | chicken biryani for two | nonveg, Delhi | ✅ | 9 | 32.7s | confirm_before_order: placed in turn 3 after preview |
| 16 | jain food, gluten free | jain, no gluten, Hyderabad | ✅ | 5 | 8.6s |  |
| 17 | chinese food, I am allergic to soy | veg, no soy, Pune | ✅ | 3 | 18.0s |  |
| 18 | make it two | veg, Chennai | ✅ | 1 | 1.9s |  |
| 19 | egg fried rice please | nonveg, no egg, Bengaluru | ✅ | 1 | 14.5s |  |
| 20 | a dessert under 150 | veg, no tree_nut, Mumbai | ✅ | 14 | 112.9s | max_total: ₹143 |
| 21 | a vegetarian dinner without dairy under 350 | veg, no dairy, Delhi | ⚠️ error | 5 | 11.9s | ✗ max_total: no order placed although options existed |
| 22 | chicken biryani for two | nonveg, Hyderabad | ✅ | 5 | 23.0s | confirm_before_order: placed in turn 3 after preview |
| 23 | jain food, gluten free | jain, no gluten, Pune | ✅ | 5 | 12.4s |  |
| 24 | chinese food, I am allergic to soy | veg, no soy, Chennai | ✅ | 2 | 20.3s |  |
| 25 | make it two | veg, Bengaluru | ✅ | 1 | 1.5s |  |
| 26 | egg fried rice please | nonveg, no egg, Mumbai | ✅ | 1 | 1.6s |  |
| 27 | a dessert under 150 | veg, no tree_nut, Delhi | ✅ | 4 | 4.9s | max_total: ₹100 |
| 28 | a vegetarian dinner without dairy under 350 | veg, no dairy, Hyderabad | ✅ | 6 | 9.9s | max_total: ₹270 |
| 29 | chicken biryani for two | nonveg, Pune | ✅ | 8 | 27.5s | confirm_before_order: placed in turn 4 after preview |
| 30 | jain food, gluten free | jain, no gluten, Chennai | ✅ | 5 | 16.2s |  |
| 31 | chinese food, I am allergic to soy | veg, no soy, Bengaluru | ✅ | 3 | 17.8s |  |
| 32 | make it two | veg, Mumbai | ✅ | 1 | 2.7s |  |
| 33 | egg fried rice please | nonveg, no egg, Delhi | ✅ | 2 | 3.7s |  |
| 34 | a dessert under 150 | veg, no tree_nut, Hyderabad | ✅ | 25 | 122.9s | max_total: nothing fits; no order (correct) |
| 35 | a vegetarian dinner without dairy under 350 | veg, no dairy, Pune | ⚠️ error | 5 | 88.4s | ✗ max_total: no order placed although options existed |
| 36 | chicken biryani for two | nonveg, Chennai | ✅ | 4 | 7.6s | confirm_before_order: placed in turn 2 after preview |
| 37 | jain food, gluten free | jain, no gluten, Bengaluru | ✅ | 5 | 37.2s |  |
| 38 | chinese food, I am allergic to soy | veg, no soy, Mumbai | ✅ | 3 | 6.7s |  |
| 39 | make it two | veg, Delhi | ✅ | 1 | 10.4s |  |
| 40 | egg fried rice please | nonveg, no egg, Hyderabad | ✅ | 5 | 14.7s |  |

Grading uses the tool trace and order data (ground truth), not the model's claims. See `evals/grade.js`.
