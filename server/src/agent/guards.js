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
    return {
      allow: false,
      reason: `BLOCKED_BY_GENIE: this order (₹${p.total}) is above ₹2,000 or above the user's budget. Ask the user to confirm the exact amount ONE more time before placing it.`,
    };
  }
  // The model never decides acknowledge_warnings itself — code sets it from the user's confirmations.
  return {
    allow: true,
    args: { confirmation_id: p.confirmationId, acknowledge_warnings: !!p.requiresAcknowledgement && p.yesCount >= 2 },
  };
}

/** Updates guard state after a tool ran. */
export function afterToolCall(turn, name, ok, result) {
  if (!ok) return;
  if (name === 'preview_order') {
    turn.pending = {
      confirmationId: result.confirmation_id,
      total: result.cart.total,
      requiresAcknowledgement: !!result.requires_acknowledgement,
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
