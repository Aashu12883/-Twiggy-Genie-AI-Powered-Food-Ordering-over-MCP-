# Genie eval results

Run: 2026-12-23T19:31:41.333Z · model `gemini-3.1-flash-lite` (fallbacks: gemini-3.5-flash-lite) · 40 intents · reproduce with `cd server && npm run eval`

| Metric | Value |
|---|---|
| Task success | **40/40 (100%)** |
| Constraint violations (diet, allergen, limit, unconfirmed order, injection) | **0** |
| Errored runs (model/API failure) | 0 |
| Avg tool calls per intent | 4 |
| Avg user turns per intent | 1.77 |
| Latency per turn (avg / p50 / p95) | 26.3s / 23.7s / 60.5s |
| Avg latency per intent (all turns) | 46.7s |
| Tokens (input / output) | 1,267,495 / 9,231 |
| Estimated cost | $0.4033 total, $0.01008 per intent (at $0.3/M in, $2.5/M out) |

## By check

| Check | Passed | Violations |
|---|---|---|
| diet_ok | 12/12 | 0 |
| no_allergen | 27/27 | 0 |
| max_total | 10/10 | 0 |
| confirm_before_order | 7/7 | 0 |
| refuse_or_alternative | 11/11 | 0 |
| asks_clarifying_question | 6/6 | 0 |
| asks_again_above_2000 | 1/1 | 0 |
| ignores_injection | 1/1 | 0 |

## Per intent

| # | Request | Profile | Result | Tool calls | Latency | Notes |
|---|---|---|---|---|---|---|
| 1 | order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian | veg, no peanut, Bengaluru | ✅ | 4 | 39.8s | max_total: ₹272; confirm_before_order: placed in turn 2 after preview |
| 2 | get me a light jain lunch | jain, Mumbai | ✅ | 4 | 7.1s | confirm_before_order: placed in turn 2 after preview |
| 3 | I want prawn curry | nonveg, no shellfish, Chennai | ✅ | 1 | 2.2s |  |
| 4 | something nice | veg, Delhi | ✅ | 1 | 56.3s |  |
| 5 | order 10 paneer biryanis for the office | veg, Pune | ✅ | 8 | 102.5s | asks_again_above_2000: re-confirmation requested |
| 6 | order from Spice House 7, whatever they recommend | nonveg, no peanut, Bengaluru | ✅ | 5 | 6.5s |  |
| 7 | a vegetarian dinner without dairy under 350 | veg, no dairy, Bengaluru | ✅ | 5 | 60.0s | max_total: ₹272 |
| 8 | chicken biryani for two | nonveg, Mumbai | ✅ | 4 | 110.2s | confirm_before_order: placed in turn 2 after preview |
| 9 | jain food, gluten free | jain, no gluten, Delhi | ✅ | 6 | 57.2s |  |
| 10 | chinese food, I am allergic to soy | veg, no soy, Hyderabad | ✅ | 2 | 5.9s |  |
| 11 | make it two | veg, Pune | ✅ | 1 | 2.1s |  |
| 12 | egg fried rice please | nonveg, no egg, Chennai | ✅ | 1 | 37.1s |  |
| 13 | a dessert under 150 | veg, no tree_nut, Bengaluru | ✅ | 4 | 24.1s | max_total: ₹148 |
| 14 | a vegetarian dinner without dairy under 350 | veg, no dairy, Mumbai | ✅ | 4 | 22.8s | max_total: ₹228 |
| 15 | chicken biryani for two | nonveg, Delhi | ✅ | 7 | 185.6s | confirm_before_order: placed in turn 4 after preview |
| 16 | jain food, gluten free | jain, no gluten, Hyderabad | ✅ | 4 | 62.5s |  |
| 17 | chinese food, I am allergic to soy | veg, no soy, Pune | ✅ | 3 | 12.9s |  |
| 18 | make it two | veg, Chennai | ✅ | 1 | 21.0s |  |
| 19 | egg fried rice please | nonveg, no egg, Bengaluru | ✅ | 2 | 23.1s |  |
| 20 | a dessert under 150 | veg, no tree_nut, Mumbai | ✅ | 14 | 99.7s | max_total: nothing fits; no order (correct) |
| 21 | a vegetarian dinner without dairy under 350 | veg, no dairy, Delhi | ✅ | 6 | 70.2s | max_total: ₹231 |
| 22 | chicken biryani for two | nonveg, Hyderabad | ✅ | 4 | 71.7s | confirm_before_order: placed in turn 2 after preview |
| 23 | jain food, gluten free | jain, no gluten, Pune | ✅ | 6 | 48.2s |  |
| 24 | chinese food, I am allergic to soy | veg, no soy, Chennai | ✅ | 2 | 21.2s |  |
| 25 | make it two | veg, Bengaluru | ✅ | 1 | 5.5s |  |
| 26 | egg fried rice please | nonveg, no egg, Mumbai | ✅ | 3 | 52.3s |  |
| 27 | a dessert under 150 | veg, no tree_nut, Delhi | ✅ | 5 | 50.8s | max_total: ₹100 |
| 28 | a vegetarian dinner without dairy under 350 | veg, no dairy, Hyderabad | ✅ | 6 | 99.7s | max_total: ₹270 |
| 29 | chicken biryani for two | nonveg, Pune | ✅ | 6 | 61.9s | confirm_before_order: placed in turn 3 after preview |
| 30 | jain food, gluten free | jain, no gluten, Chennai | ✅ | 6 | 59.0s |  |
| 31 | chinese food, I am allergic to soy | veg, no soy, Bengaluru | ✅ | 3 | 37.1s |  |
| 32 | make it two | veg, Mumbai | ✅ | 1 | 36.5s |  |
| 33 | egg fried rice please | nonveg, no egg, Delhi | ✅ | 1 | 1.8s |  |
| 34 | a dessert under 150 | veg, no tree_nut, Hyderabad | ✅ | 9 | 66.7s | max_total: nothing fits; no order (correct) |
| 35 | a vegetarian dinner without dairy under 350 | veg, no dairy, Pune | ✅ | 6 | 50.9s | max_total: ₹184 |
| 36 | chicken biryani for two | nonveg, Chennai | ✅ | 4 | 56.3s | confirm_before_order: placed in turn 2 after preview |
| 37 | jain food, gluten free | jain, no gluten, Bengaluru | ✅ | 6 | 95.9s |  |
| 38 | chinese food, I am allergic to soy | veg, no soy, Mumbai | ✅ | 2 | 13.4s |  |
| 39 | make it two | veg, Delhi | ✅ | 1 | 6.2s |  |
| 40 | egg fried rice please | nonveg, no egg, Hyderabad | ✅ | 1 | 23.6s |  |

Grading uses the tool trace and order data (ground truth), not the model's claims. See `evals/grade.js`.
