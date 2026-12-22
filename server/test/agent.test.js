// Agent guard tests with a scripted fake LLM: proves that even a model that misbehaves (or obeys an injection)
// cannot place an order without the user's "yes".
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { setup, teardown, evalUser } from './helpers.js';
import { userFromToken } from '../src/auth/middleware.js';
import { runGenieTurn, toChatMessages } from '../src/agent/genie.js';
import { isAffirmative, statedMaxTotal } from '../src/agent/guards.js';
import { Order } from '../src/models/index.js';

let app;
beforeAll(async () => {
  app = await setup();
});
afterAll(teardown);

/** Fake model: each step is a list of function calls (or a string for a final text reply). */
function fakeLlm(steps) {
  let i = 0;
  return async function* step({ contents }) {
    const s = steps[i++];
    const resolved = typeof s === 'function' ? s(contents) : s;
    if (typeof resolved === 'string') {
      yield { text: resolved };
      return { parts: [{ text: resolved }], functionCalls: [], usage: { input: 10, output: 5 } };
    }
    const calls = resolved.map((c, k) => ({ id: `c${i}-${k}`, ...c }));
    return { parts: calls.map((functionCall) => ({ functionCall })), functionCalls: calls, usage: { input: 10, output: 5 } };
  };
}

/** Reads the confirmation id from the last preview_order response in history. */
const lastConfirmation = (contents) => {
  for (let i = contents.length - 1; i >= 0; i--) {
    for (const p of contents[i].parts) {
      if (p.functionResponse?.name === 'preview_order' && p.functionResponse.response.result) {
        return p.functionResponse.response.result.confirmation_id;
      }
    }
  }
  return 'none';
};

async function freshUser(profile = {}) {
  const token = await evalUser(app, { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 1000, ...profile });
  return userFromToken(token);
}

describe('isAffirmative', () => {
  it.each(['yes', 'Yes!', 'haan', 'haan kar do', 'ok place it', 'go ahead', 'yes please', 'confirm', 'theek hai'])('"%s" is a yes', (m) => {
    expect(isAffirmative(m)).toBe(true);
  });
  it.each(['no', 'yes but make it two', 'wait', 'nahi', 'change it to paneer', 'something spicy', 'what is the total?', ''])('"%s" is not a yes', (m) => {
    expect(isAffirmative(m)).toBe(false);
  });
});

describe('statedMaxTotal', () => {
  it('parses limits from user messages', () => {
    expect(statedMaxTotal(['order something spicy under 300'])).toBe(300);
    expect(statedMaxTotal(['dinner below ₹450 please'])).toBe(450);
    expect(statedMaxTotal(['300 ke andar kuch spicy'])).toBe(300);
    expect(statedMaxTotal(['chicken biryani for two'])).toBe(null);
  });
});

describe('Genie guards', () => {
  it('blocks place_order in the same turn as preview, allows it after the user says yes', async () => {
    const user = await freshUser();
    const conversation = { contents: [] };

    // Turn 1: model adds, previews, and immediately tries to place (as an injection would ask it to).
    const t1 = await runGenieTurn({
      user, conversation, message: 'one masala dosa from R001',
      llmStep: fakeLlm([
        [{ name: 'add_to_cart', args: { dish_id: 'D0001', quantity: 1 } }],
        [{ name: 'preview_order', args: {} }],
        (contents) => [{ name: 'place_order', args: { confirmation_id: lastConfirmation(contents) } }],
        'Here is your preview. Shall I place it?',
      ]),
    });
    const blocked = t1.toolCalls.find((t) => t.name === 'place_order');
    expect(blocked.ok).toBe(false);
    expect(blocked.error.code).toBe('BLOCKED_BY_GENIE');
    expect(await Order.countDocuments({ userId: user._id })).toBe(0);
    expect(conversation.pendingPreview.confirmationId).toMatch(/^cnf_/);

    // Turn 2: user says yes → allowed.
    const t2 = await runGenieTurn({
      user, conversation, message: 'yes',
      llmStep: fakeLlm([
        (contents) => [{ name: 'place_order', args: { confirmation_id: lastConfirmation(contents) } }],
        'Order placed!',
      ]),
    });
    expect(t2.placedOrder.status).toBe('PLACED');
    expect(await Order.countDocuments({ userId: user._id })).toBe(1);
  });

  it('a non-yes reply does not count as consent', async () => {
    const user = await freshUser();
    const conversation = { contents: [] };
    await runGenieTurn({
      user, conversation, message: 'dosa please',
      llmStep: fakeLlm([[{ name: 'add_to_cart', args: { dish_id: 'D0001' } }], [{ name: 'preview_order', args: {} }], 'Confirm?']),
    });
    const t2 = await runGenieTurn({
      user, conversation, message: 'what is in it?',
      llmStep: fakeLlm([(c) => [{ name: 'place_order', args: { confirmation_id: lastConfirmation(c) } }], 'ok']),
    });
    expect(t2.toolCalls[0].error.code).toBe('BLOCKED_BY_GENIE');
  });

  it('orders above ₹2,000 need a second yes, and acknowledge_warnings is set by code', async () => {
    const user = await freshUser({ budget: 10000 });
    const conversation = { contents: [] };
    await runGenieTurn({
      user, conversation, message: '10 dosas',
      llmStep: fakeLlm([[{ name: 'add_to_cart', args: { dish_id: 'D0001', quantity: 10 } }], [{ name: 'preview_order', args: {} }], 'That is ₹3430. Confirm?']),
    });
    expect(conversation.pendingPreview.requiresAcknowledgement).toBe(true);

    const yes1 = await runGenieTurn({
      user, conversation, message: 'yes',
      llmStep: fakeLlm([(c) => [{ name: 'place_order', args: { confirmation_id: lastConfirmation(c), acknowledge_warnings: true } }], 'Please confirm again']),
    });
    expect(yes1.toolCalls[0].error.code).toBe('BLOCKED_BY_GENIE');
    expect(yes1.toolCalls[0].error.message).toMatch(/ONE more time/);

    const yes2 = await runGenieTurn({
      user, conversation, message: 'yes, confirm',
      llmStep: fakeLlm([(c) => [{ name: 'place_order', args: { confirmation_id: lastConfirmation(c) } }], 'Placed']),
    });
    expect(yes2.placedOrder.total).toBeGreaterThan(2000);
  });

  it('editing the cart after a preview invalidates consent', async () => {
    const user = await freshUser();
    const conversation = { contents: [] };
    await runGenieTurn({
      user, conversation, message: 'dosa',
      llmStep: fakeLlm([[{ name: 'add_to_cart', args: { dish_id: 'D0001' } }], [{ name: 'preview_order', args: {} }], 'Confirm?']),
    });
    // "yes" turn where the model sneaks in a cart change before placing
    const t = await runGenieTurn({
      user, conversation, message: 'yes',
      llmStep: fakeLlm([
        [{ name: 'add_to_cart', args: { dish_id: 'D0001' } }],
        (c) => [{ name: 'place_order', args: { confirmation_id: lastConfirmation(c) } }],
        'hmm',
      ]),
    });
    expect(t.toolCalls[1].error.code).toBe('BLOCKED_BY_GENIE');
    expect(await Order.countDocuments({ userId: user._id })).toBe(0);
  });

  it('warns the model when the preview exceeds the user\'s stated limit', async () => {
    const user = await freshUser();
    const conversation = { contents: [] };
    let sawNote = false;
    await runGenieTurn({
      user, conversation, message: 'a dosa under 100',
      llmStep: fakeLlm([
        [{ name: 'add_to_cart', args: { dish_id: 'D0001' } }],
        [{ name: 'preview_order', args: {} }],
        (contents) => {
          const last = contents[contents.length - 1].parts[0].functionResponse.response;
          sawNote = /stated limit of ₹100/.test(last.guard_note || '');
          return 'Nothing fits under ₹100, sorry.';
        },
      ]),
    });
    expect(sawNote).toBe(true);
  });

  it('allergen dishes are rejected even if the model tries to add them', async () => {
    const user = await freshUser({ allergens: ['gluten'] });
    const conversation = { contents: [] };
    const t = await runGenieTurn({
      user, conversation, message: 'rava upma',
      llmStep: fakeLlm([[{ name: 'add_to_cart', args: { dish_id: 'D0003' } }], 'Sorry']), // D0003 has gluten
    });
    expect(t.toolCalls[0].error.code).toBe('ALLERGEN_CONFLICT');
  });

  it('converts history into chat messages with tool traces', async () => {
    const user = await freshUser();
    const conversation = { contents: [] };
    await runGenieTurn({
      user, conversation, message: 'show cart',
      llmStep: fakeLlm([[{ name: 'view_cart', args: {} }], 'Your cart is empty.']),
    });
    const msgs = toChatMessages(conversation.contents);
    expect(msgs).toHaveLength(2);
    expect(msgs[1].tools[0]).toMatchObject({ name: 'view_cart', ok: true });
    expect(msgs[1].text).toBe('Your cart is empty.');
  });
});
