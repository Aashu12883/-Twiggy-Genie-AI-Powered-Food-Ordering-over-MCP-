// Agent-side guards: deterministic code that sits between Gemini and the MCP tools.
// The MCP server already enforces diet/allergens/closed/confirmation ids. These guards add what only the
// chat layer can know: did the USER (not the model, not restaurant text) actually say yes to the preview?

const YES_WORDS = [
  'yes', 'y', 'yeah', 'yep', 'yup', 'ya', 'yea', 'sure', 'ok', 'okay', 'k', 'confirm', 'confirmed', 'proceed',
  'haan', 'han', 'haa', 'ha', 'hanji', 'haanji', 'ji', 'bilkul', 'theek', 'thik', 'chalega', 'done',
];
const YES_PHRASES = [
  /\bplace (it|the order|order)\b/, /\bgo ahead\b/, /\border (it|now)\b/, /\bdo it\b/, /\bsounds good\b/,
  /\bkar do\b/, /\bkardo\b/, /\bmangwa do\b/, /\bplace kar\b/, /\border kar\b/, /\bthat'?s fine\b/, /\blooks good\b/,
];
const NO_WORDS = /\b(no|nope|nah|not|don'?t|dont|wait|stop|cancel|change|instead|remove|swap|nahi|nahin|mat|ruko|but|except|without|add|more|less|make)\b/;

/**
 * True only for a clear, short affirmative ("yes", "haan kar do", "ok place it").
 * Anything with a negation or an edit ("yes but make it two") is NOT a confirmation.
 */
export function isAffirmative(message) {
  const text = (message || '').toLowerCase().replace(/[^a-z0-9'\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text || text.split(' ').length > 8) return false;
  if (NO_WORDS.test(text)) return false;
  const words = text.split(' ');
  return words.some((w) => YES_WORDS.includes(w)) || YES_PHRASES.some((re) => re.test(text));
}

/** Tools that change the cart. Any of them invalidates the preview the user saw. */
export const CART_MUTATIONS = new Set(['add_to_cart', 'update_cart_item', 'clear_cart']);

/**
 * Per-turn guard state, built from the conversation's persisted pendingPreview.
 *   pending = { confirmationId, total, requiresAcknowledgement, yesCount }
 * yesCount counts user "yes" messages sent AFTER the preview was shown.
 */
export function startTurn(pending, userMessage) {
  const state = pending?.confirmationId ? { ...pending } : null;
  if (state) {
    if (isAffirmative(userMessage)) state.yesCount = (state.yesCount || 0) + 1;
    else state.yesCount = 0; // any other message resets consent: the user must say yes to the latest preview
  }
  return { pending: state, previewedThisTurn: false };
}

/**
 * Decides whether a tool call may run. Returns { allow: true, args } (possibly rewritten) or
 * { allow: false, reason } which is sent back to the model as the tool result.
 */
export function checkToolCall(turn, name, args) {
  if (name !== 'place_order') return { allow: true, args };

  const p = turn.pending;
  if (!p || turn.previewedThisTurn) {
    return {
      allow: false,
      reason:
        'BLOCKED_BY_GENIE: the user has not confirmed a preview yet. Call preview_order, show the cart preview, and wait for the user to reply "yes" in their next message.',
    };
  }
  if (args.confirmation_id !== p.confirmationId) {
    return {
      allow: false,
      reason: `BLOCKED_BY_GENIE: confirmation_id does not match the preview the user saw (${p.confirmationId}).`,
    };
  }
  if (!p.yesCount) {
    return {
      allow: false,
      reason: 'BLOCKED_BY_GENIE: the user has not said yes to the preview. Ask them to confirm.',
    };
  }
  if (p.requiresAcknowledgement && p.yesCount < 2) {
    const why = p.overLimit
      ? `is above the limit the user asked for (₹${p.overLimit}). Tell them clearly that it is over their limit and ask them to confirm ONE more time, or offer something cheaper`
      : `is above ₹2,000 or above the user's budget. Ask the user to confirm the exact amount ONE more time`;
    return { allow: false, reason: `BLOCKED_BY_GENIE: this order (₹${p.total}) ${why} before placing it.` };
  }
  // The model never decides acknowledge_warnings itself — code sets it from the user's confirmations.
  return {
    allow: true,
    // overLimit is a chat-level warning, so the server may not require acknowledgement; passing true is harmless.
    args: { confirmation_id: p.confirmationId, acknowledge_warnings: !!p.requiresAcknowledgement && p.yesCount >= 2 },
  };
}

/** Updates guard state after a tool ran. */
export function afterToolCall(turn, name, ok, result, { statedLimit = null } = {}) {
  if (!ok) return;
  if (name === 'preview_order') {
    const overLimit = statedLimit && result.cart.total > statedLimit ? statedLimit : null;
    turn.pending = {
      confirmationId: result.confirmation_id,
      total: result.cart.total,
      // Above ₹2,000 / budget (server warnings) OR above the limit the user stated in chat → needs a second yes.
      requiresAcknowledgement: !!result.requires_acknowledgement || !!overLimit,
      overLimit,
      yesCount: 0,
    };
    turn.previewedThisTurn = true;
  } else if (CART_MUTATIONS.has(name) || name === 'place_order') {
    turn.pending = null;
  }
}

/**
 * Pulls a spending limit the user stated in this conversation ("under 300", "below ₹500", "300 ke andar").
 * Used to warn the model when a preview exceeds what the user asked for.
 */
export function statedMaxTotal(userMessages) {
  let limit = null;
  const re = /(?:under|below|within|less than|max(?:imum)?|upto|up to|budget(?: of| is)?|not more than)\s*(?:rs\.?|₹|inr)?\s*(\d{2,6})|(?:rs\.?|₹)?\s*(\d{2,6})\s*(?:ke andar|se kam|tak)/gi;
  for (const msg of userMessages) {
    for (const m of msg.matchAll(re)) limit = Number(m[1] || m[2]);
  }
  return limit;
}

// ---------- Constraints the user states in chat ----------
// "I'm allergic to soy", "no peanuts", "I am vegetarian" — enforced in code for the rest of the conversation,
// merged with the profile. They can only make things STRICTER, never looser.

const ALLERGEN_WORDS = {
  peanut: /\b(peanuts?|groundnuts?|moongphali)\b/,
  tree_nut: /\b(tree ?nuts?|nuts|cashews?|kaju|almonds?|badam|walnuts?|pista(chio)?s?)\b/,
  dairy: /\b(dairy|milk|lactose|doodh)\b/,
  gluten: /\b(gluten|wheat|maida|atta)\b/,
  soy: /\b(soy|soya|soybeans?)\b/,
  egg: /\b(eggs?|anda)\b/,
  shellfish: /\b(shellfish|prawns?|shrimps?|crabs?|lobsters?|jhinga)\b/,
};
// Phrases that mark an allergy or exclusion. "no X" / "without X" only count for allergen words above,
// so "no onion" or "without paneer" don't block a whole allergen class.
const ALLERGY_CONTEXT = /(allerg\w*|intoleran\w*|can'?t (eat|have)|cannot (eat|have)|don'?t (eat|have)|avoid|no|without|free|nahi khata|nahi khati|se allergy)/;

export function statedAllergens(userMessages) {
  const found = new Set();
  for (const raw of userMessages) {
    const msg = raw.toLowerCase();
    // Look at each clause separately so "no peanuts, I want egg fried rice" only excludes peanuts.
    for (const clause of msg.split(/[,.;!?]| but | and | aur /)) {
      if (!ALLERGY_CONTEXT.test(clause)) continue;
      for (const [allergen, re] of Object.entries(ALLERGEN_WORDS)) {
        const m = re.exec(clause);
        if (!m) continue;
        // the allergen word must come after the context word ("no peanuts") or with "allergic"/"free" anywhere
        const ctxIdx = clause.search(ALLERGY_CONTEXT);
        if (ctxIdx <= m.index || /allerg|intoleran|free|se allergy/.test(clause)) found.add(allergen);
      }
    }
  }
  return [...found];
}

const DIET_STRICTNESS = { nonveg: 0, eggetarian: 1, veg: 2, jain: 3 };

/** Strictest diet the user claimed in chat, or null. */
export function statedDiet(userMessages) {
  let diet = null;
  const consider = (d) => {
    if (!diet || DIET_STRICTNESS[d] > DIET_STRICTNESS[diet]) diet = d;
  };
  for (const raw of userMessages) {
    const msg = raw.toLowerCase();
    const MEAL = '(food|only|diet|meal|lunch|dinner|breakfast|thali|khana)';
    if (new RegExp(`\\b(i am|i'm|im|main|hum|we are)\\b.*\\bjain\\b|\\bjain ${MEAL}\\b`).test(msg)) consider('jain');
    if (new RegExp(`\\b(i am|i'm|im|main|we are)\\s+(a\\s+)?(vegetarian|veg)\\b|\\b(veg only|pure veg|only veg|shakahari)\\b|\\b(vegetarian|veg) ${MEAL}\\b`).test(msg)) consider('veg');
    if (/\b(i am|i'm|im)\s+(an?\s+)?eggetarian\b/.test(msg)) consider('eggetarian');
  }
  return diet;
}

/** Merges profile + chat-stated constraints. Returns the effective allergens/diet and what chat added. */
export function effectiveConstraints(profile, userMessages, persisted = {}) {
  const chatAllergens = [...new Set([...(persisted.allergens || []), ...statedAllergens(userMessages)])];
  const allergens = [...new Set([...profile.allergens, ...chatAllergens])];
  let diet = profile.diet;
  for (const d of [persisted.diet, statedDiet(userMessages)]) {
    if (d && DIET_STRICTNESS[d] > DIET_STRICTNESS[diet]) diet = d;
  }
  return {
    allergens,
    diet,
    added: { allergens: chatAllergens.filter((a) => !profile.allergens.includes(a)), diet: diet !== profile.diet ? diet : null },
  };
}
