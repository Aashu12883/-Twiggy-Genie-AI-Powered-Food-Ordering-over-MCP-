// REST mirror of the MCP tools (used by the web app's cart panel, orders page and tests).
import { Router } from 'express';
import { requireAuth } from '../auth/middleware.js';
import { searchRestaurants, getMenu } from '../services/catalog.js';
import { addToCart, updateCartItem, viewCart, clearCart } from '../services/cart.js';
import { previewOrder, placeOrder, publicOrder } from '../services/checkout.js';
import { trackOrder, cancelOrder, listOrders } from '../services/orders.js';
import { orderEvents } from '../services/simulator.js';
import { searchInput, menuInput, addToCartInput, updateCartInput, previewInput, placeOrderInput } from '../schemas.js';
import { getContext } from '../services/context.js';
import { z } from 'zod';
import { wrap, parse } from './util.js';

const router = Router();
router.use(requireAuth);

// Query strings are strings; coerce the numeric/boolean search params.
function coerceQuery(q) {
  const out = { ...q };
  for (const k of ['max_price', 'min_rating', 'max_eta_minutes', 'min_spice', 'max_spice', 'limit']) {
    if (out[k] !== undefined) out[k] = Number(out[k]);
  }
  for (const k of ['veg_only', 'include_closed', 'only_safe']) {
    if (out[k] !== undefined) out[k] = out[k] === 'true';
  }
  return out;
}

router.get('/restaurants', wrap(async (req, res) => {
  res.json(await searchRestaurants(req.user, parse(searchInput, coerceQuery(req.query))));
}));

router.get('/restaurants/:id/menu', wrap(async (req, res) => {
  const f = parse(menuInput, { ...coerceQuery(req.query), restaurant_id: req.params.id });
  res.json(await getMenu(req.user, f.restaurant_id, f));
}));

router.get('/cart', wrap(async (req, res) => res.json(await viewCart(req.user))));
router.post('/cart/items', wrap(async (req, res) => res.json(await addToCart(req.user, parse(addToCartInput, req.body)))));
router.patch('/cart/items/:dishId', wrap(async (req, res) => {
  res.json(await updateCartItem(req.user, parse(updateCartInput, { ...req.body, dish_id: req.params.dishId })));
}));
router.delete('/cart', wrap(async (req, res) => res.json(await clearCart(req.user))));

router.post('/checkout/preview', wrap(async (req, res) => res.json(await previewOrder(req.user, parse(previewInput, req.body || {})))));

// Time-of-day + weather for suggestions (web chip; same data as the get_context MCP tool).
router.get('/context', wrap(async (req, res) => res.json(await getContext(req.user))));
router.post('/checkout/place', wrap(async (req, res) => {
  res.status(201).json(await placeOrder(req.user, parse(placeOrderInput, req.body), { source: 'web' }));
}));

router.get('/orders', wrap(async (req, res) => res.json({ orders: await listOrders(req.user) })));
router.get('/orders/:id', wrap(async (req, res) => res.json(await trackOrder(req.user, { order_id: req.params.id }))));
router.post('/orders/:id/cancel', wrap(async (req, res) => {
  res.json(await cancelOrder(req.user, parse({ order_id: z.string() }, { order_id: req.params.id })));
}));

/**
 * Live order tracking (G3): Server-Sent Events stream of status changes for all of this user's orders.
 * The client uses fetch() with the Authorization header (EventSource can't send headers).
 */
router.get('/orders-stream', (req, res) => {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();
  const userId = req.user._id.toString();
  const onUpdate = (order) => {
    if (order.userId.toString() !== userId) return;
    res.write(`event: order\ndata: ${JSON.stringify(publicOrder(order))}\n\n`);
  };
  orderEvents.on('update', onUpdate);
  const ping = setInterval(() => res.write(': ping\n\n'), 20000);
  req.on('close', () => {
    clearInterval(ping);
    orderEvents.off('update', onUpdate);
  });
});

export default router;
