import { createOrder, listOrders, updateOrder, getPromoApplied } from './orders.js';
import { getWallet, debitWallet, refundWallet, dailyWalletUsage, DAILY_DEBIT_LIMIT_TOMAN, randomId } from './wallet.js';
import { shopProduct, isProductAvailable, finalPriceUsd, roundToman } from './shop.js';
import { loyaltyFor } from './extras.js';

// Shared checkout/refund/activation logic for bot + Mini App.
// KV has no transactions, so every multi-step money flow validates ALL
// inputs first, moves money exactly once, and compensates (refund/cancel)
// if a later step fails. Success is only reported after the money moved.

export async function loyaltyDiscountPercent(userId) {
  const orders = await listOrders(userId);
  const spent = orders.filter((o) => o.status === 'paid')
    .reduce((s, o) => s + (o.priceToman || 0), 0);
  return loyaltyFor(spent).bonusPercent;
}
// Promo and loyalty do not stack; the better one wins.
export async function effectiveDiscount(userId, productId) {
  const [promo, loyalty] = await Promise.all([
    getPromoApplied(userId, productId), loyaltyDiscountPercent(userId),
  ]);
  return Math.max(promo, loyalty);
}
const priceWithDiscount = (product, discount) =>
  Math.round(finalPriceUsd(product) * (1 - discount / 100) * 100) / 100;

async function cancelOrders(userId, orders) {
  for (const o of orders) {
    if (o.status === 'paid')
      await updateOrder(userId, o.id, { status: 'refunded', refundedAt: Date.now(), refundStatus: 'succeeded', activationStatus: 'failed' });
    else if (o.status === 'pending_payment')
      await updateOrder(userId, o.id, { status: 'cancelled', cancelledAt: Date.now() });
  }
}

// Wallet checkout for one or more product ids (duplicates = quantity).
// Returns { ok, orders, totalToman } or { ok:false, code, orders: [] }.
export async function checkoutWallet(user, productIds, rate) {
  if (!rate) return { ok: false, code: 'NO_RATE', orders: [] };
  if (!Array.isArray(productIds) || !productIds.length) return { ok: false, code: 'EMPTY', orders: [] };
  const products = productIds.map((id) => shopProduct(id));
  if (products.some((p) => !isProductAvailable(p))) return { ok: false, code: 'UNAVAILABLE', orders: [] };

  const discount = await loyaltyDiscountPercent(user.id);
  const lines = products.map((p) => {
    const usd = priceWithDiscount(p, discount);
    return { product: p, usd, toman: roundToman(usd * rate) };
  });
  const totalToman = lines.reduce((s, l) => s + l.toman, 0);

  // Validate wallet fully before creating anything.
  const wallet = await getWallet(user.id);
  if (wallet.error) return { ok: false, code: 'WALLET_ERROR', orders: [] };
  if (wallet.locked) return { ok: false, code: 'WALLET_LOCKED', orders: [] };
  if (wallet.balance < totalToman) return { ok: false, code: 'INSUFFICIENT', orders: [], totalToman, balance: wallet.balance };
  if (dailyWalletUsage(wallet).debitToman + totalToman > DAILY_DEBIT_LIMIT_TOMAN)
    return { ok: false, code: 'DAILY_LIMIT', orders: [], totalToman };

  const checkoutId = randomId('CO');
  const created = [];
  for (let i = 0; i < lines.length; i++) {
    const order = await createOrder(user, lines[i].product, rate, {
      paymentMethod: 'wallet', discount, allowDuplicate: true,
      checkoutId, checkoutIndex: i,
    });
    if (!order || order.status !== 'pending_payment' || order.priceToman !== lines[i].toman) {
      await cancelOrders(user.id, created);
      return { ok: false, code: 'ORDER_FAILED', orders: [] };
    }
    created.push(order);
  }

  const balance = await debitWallet(user.id, totalToman, checkoutId);
  if (balance == null) {
    await cancelOrders(user.id, created);
    return { ok: false, code: 'INSUFFICIENT', orders: [], totalToman };
  }

  const paid = [];
  for (const order of created) {
    const updated = await updateOrder(user.id, order.id, { status: 'paid', paidAt: Date.now(), checkoutId });
    if (!updated || updated.status !== 'paid') {
      // Compensation: refund the whole checkout once (idempotent by ref),
      // then mark every order cancelled/refunded. Cart stays intact upstream.
      await refundWallet(user.id, totalToman, `${checkoutId}:refund`);
      await cancelOrders(user.id, [...paid, ...created.slice(paid.length)]);
      return { ok: false, code: 'PAYMENT_FAILED', orders: [] };
    }
    paid.push(updated);
  }
  return { ok: true, orders: paid, totalToman, balance, checkoutId, discount };
}

// Create pending orders for support/manual payment (validate all first).
export async function checkoutSupport(user, productIds, rate) {
  const products = (productIds ?? []).map((id) => shopProduct(id));
  if (!products.length || products.some((p) => !isProductAvailable(p)))
    return { ok: false, code: 'UNAVAILABLE', orders: [] };
  const discount = await loyaltyDiscountPercent(user.id);
  const checkoutId = randomId('CO');
  const created = [];
  for (let i = 0; i < products.length; i++) {
    const order = await createOrder(user, products[i], rate, {
      paymentMethod: 'card', discount, allowDuplicate: true, checkoutId, checkoutIndex: i,
    });
    if (!order) { await cancelOrders(user.id, created); return { ok: false, code: 'ORDER_FAILED', orders: [] }; }
    created.push(order);
  }
  return { ok: true, orders: created, checkoutId, discount };
}

// Idempotent activation: notify only on the first transition.
export async function activateOrder(api, userId, order) {
  if (!order) return { ok: false, code: 'NOT_FOUND' };
  if (order.activationStatus === 'activated') return { ok: true, order, already: true };
  if (order.status !== 'paid') return { ok: false, code: 'NOT_PAID', order };
  const updated = await updateOrder(userId, order.id, { activationStatus: 'activated', activatedAt: Date.now() });
  if (!updated || updated.activationStatus !== 'activated') return { ok: false, code: 'UPDATE_FAILED', order };
  try {
    await api.sendMessage({ chat_id: userId, text: `✅ سفارشت فعال شد!\n🧾 ${order.id}\n🛍 ${order.nameFa}` });
  } catch { /* customer unreachable; activation itself succeeded */ }
  return { ok: true, order: updated, already: false };
}

// Idempotent refund with explicit refund states. The order only becomes
// 'refunded' AFTER the money actually moved (Stars API or wallet credit).
// A failed attempt leaves refundStatus='failed' and can be retried safely:
// wallet credit is idempotent by order-id ref, Stars refund is attempted
// only while refundStatus is not 'succeeded'.
export async function refundOrder(api, userId, order) {
  if (!order) return { ok: false, code: 'NOT_FOUND' };
  if (order.status === 'refunded' || order.refundStatus === 'succeeded')
    return { ok: true, order, already: true };
  if (order.status !== 'paid') return { ok: false, code: 'NOT_PAID', order };

  await updateOrder(userId, order.id, { refundStatus: 'processing', refundAttemptAt: Date.now() });

  let method = null;
  if (order.paymentMethod === 'stars' && order.telegramPaymentChargeId) {
    try {
      await api.refundStarPayment({ user_id: userId, telegram_payment_charge_id: order.telegramPaymentChargeId });
      method = 'stars';
    } catch {
      const failed = await updateOrder(userId, order.id, { refundStatus: 'failed', refundFailedAt: Date.now() });
      return { ok: false, code: 'STARS_REFUND_FAILED', order: failed ?? order };
    }
  } else if (order.priceToman) {
    const balance = await refundWallet(userId, order.priceToman, order.id);
    if (balance == null) {
      const failed = await updateOrder(userId, order.id, { refundStatus: 'failed', refundFailedAt: Date.now() });
      return { ok: false, code: 'WALLET_REFUND_FAILED', order: failed ?? order };
    }
    method = 'wallet';
  } else {
    const failed = await updateOrder(userId, order.id, { refundStatus: 'failed', refundFailedAt: Date.now() });
    return { ok: false, code: 'NO_REFUND_PATH', order: failed ?? order };
  }

  const updated = await updateOrder(userId, order.id, {
    status: 'refunded', refundStatus: 'succeeded', refundMethod: method,
    refundedAt: Date.now(), activationStatus: 'failed',
  });
  if (!updated || updated.status !== 'refunded')
    return { ok: false, code: 'UPDATE_FAILED', order: updated ?? order, method };
  try {
    await api.sendMessage({
      chat_id: userId,
      text: method === 'stars'
        ? `↩️ استارز سفارشت برگشت.\n🧾 ${order.id}\n🛍 ${order.nameFa}`
        : `↩️ مبلغ سفارشت به کیف پولت برگشت.\n🧾 ${order.id}\n🛍 ${order.nameFa}`,
    });
  } catch { /* customer unreachable; refund itself succeeded */ }
  return { ok: true, order: updated, already: false, method };
}
