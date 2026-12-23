import { createOrder, listOrders, updateOrder, getPromoAppliedRecord } from './orders.js';
import { ADMIN_CHAT_ID, SUPPORT_USERNAME } from './config.js';
import { getWallet, debitWallet, refundWallet, dailyWalletUsage, DAILY_DEBIT_LIMIT_TOMAN, randomId } from './wallet.js';
import { shopProduct, isProductAvailable, finalPriceUsd, roundToman } from './shop.js';
import { loyaltyFor } from './extras.js';
import { grantOrderRewards, auditLog, spinDiscountPercent, vipDiscountPercent } from './features.js';

// Shared checkout/refund/activation logic for bot + Mini App.
// KV has no transactions, so every multi-step money flow validates ALL
// inputs first, moves money exactly once, and compensates (refund/cancel)
// if a later step fails. Success is only reported after the money moved.

export async function spentToman(userId) {
  const orders = await listOrders(userId);
  return orders.filter((o) => o.status === 'paid')
    .reduce((s, o) => s + (o.priceToman || 0), 0);
}
export async function loyaltyDiscountPercent(userId) {
  return loyaltyFor(await spentToman(userId)).bonusPercent;
}
// Promo / loyalty / daily spin / VIP never stack; the best one wins.
// The promo code is attached only when the promo itself wins, so its
// quota is consumed on payment only for a discount actually given.
export async function effectiveDiscountInfo(userId, productId) {
  const spent = await spentToman(userId);
  const [promo, spin, vip] = await Promise.all([
    getPromoAppliedRecord(userId, productId),
    spinDiscountPercent(userId).catch(() => 0),
    vipDiscountPercent(userId, spent).catch(() => 0),
  ]);
  const percent = Math.max(promo.percent, loyaltyFor(spent).bonusPercent, spin, vip);
  return { percent, code: promo.code && promo.percent >= percent && percent > 0 ? promo.code : null };
}
export async function effectiveDiscount(userId, productId) {
  return (await effectiveDiscountInfo(userId, productId)).percent;
}

// Admin must see every manual-payment order/top-up waiting for /paid;
// Stars and wallet payments notify through their own success paths.
export async function notifyPendingOrder(api, order, user = {}) {
  if (!order || order.status !== 'pending_payment') return;
  if (Date.now() - (order.createdAt ?? 0) > 10000) return; // duplicate-tap return, already notified
  try {
    await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: [
      '🧾 سفارش جدید در انتظار پرداخت دستی', '',
      `🧾 شماره سفارش: ${order.id}`,
      `🛍 محصول: ${order.nameFa}`,
      `💵 مبلغ: $${order.priceUsd}${order.priceToman ? ` · ${order.priceToman.toLocaleString('en-US')} تومان` : ''}`,
      `💳 روش پرداخت: ${order.paymentMethod ?? '—'}`,
      `👤 مشتری: ${user.username ? '@' + user.username : (order.username ? '@' + order.username : (user.first_name ?? '—'))}`,
      `🆔 شناسه مشتری: ${order.userId}`,
      '', `بعد از دریافت پول: /paid ${order.id}`,
    ].join('\n') });
  } catch { /* admin unreachable must not break checkout */ }
}
export async function notifyPendingTopup(api, topup, user = {}) {
  if (!topup || topup.status !== 'pending_payment') return;
  if (Date.now() - (topup.createdAt ?? 0) > 10000) return;
  try {
    await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: [
      '👛 شارژ جدید در انتظار پرداخت دستی', '',
      `🧾 شماره شارژ: ${topup.id}`,
      `💵 مبلغ شارژ: ${topup.amountToman.toLocaleString('en-US')} تومان`,
      `💳 روش پرداخت: ${topup.paymentMethod ?? '—'}`,
      `👤 مشتری: ${user.username ? '@' + user.username : (topup.username ? '@' + topup.username : (user.first_name ?? '—'))}`,
      `🆔 شناسه مشتری: ${topup.userId}`,
      '', `بعد از دریافت پول: /paid ${topup.id}`,
    ].join('\n') });
  } catch { /* admin unreachable must not break checkout */ }
}
const priceWithDiscount = (product, discount) =>
  Math.round(finalPriceUsd(product) * (1 - discount / 100) * 100) / 100;

async function cancelOrders(userId, orders, compensationOk = true) {
  for (const o of orders) {
    if (o.status === 'paid' && compensationOk)
      await updateOrder(userId, o.id, { status: 'refunded', refundedAt: Date.now(), refundStatus: 'succeeded', activationStatus: 'failed' });
    else if (o.status === 'paid')
      // Compensation refund did NOT move: never claim refunded. Stay paid
      // with refundStatus failed so admin can retry the refund.
      await updateOrder(userId, o.id, { refundStatus: 'failed', refundFailedAt: Date.now(), activationStatus: 'failed' });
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

  // Promo + loyalty per product (better wins, no stacking) — wallet
  // checkout must honour an applied discount code exactly like Stars/card.
  const lines = [];
  for (const p of products) {
    const { percent: discount, code } = await effectiveDiscountInfo(user.id, p.id);
    const usd = priceWithDiscount(p, discount);
    lines.push({ product: p, usd, toman: roundToman(usd * rate), discount, code });
  }
  const discount = Math.max(...lines.map((l) => l.discount));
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
      paymentMethod: 'wallet', discount: lines[i].discount, discountCode: lines[i].code, allowDuplicate: true,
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
      const refundedBalance = await refundWallet(user.id, totalToman, `${checkoutId}:refund`);
      await cancelOrders(user.id, [...paid, ...created.slice(paid.length)], refundedBalance != null);
      return { ok: false, code: 'PAYMENT_FAILED', orders: [], compensationFailed: refundedBalance == null };
    }
    paid.push(updated);
  }
  return { ok: true, orders: paid, totalToman, balance, checkoutId, discount };
}

// Create pending orders for support/manual payment (validate all first).
export async function checkoutSupport(user, productIds, rate) {
  if (!Number.isFinite(rate) || rate <= 0) return { ok: false, code: 'NO_RATE', orders: [] };
  const products = (productIds ?? []).map((id) => shopProduct(id));
  if (!products.length || products.some((p) => !isProductAvailable(p)))
    return { ok: false, code: 'UNAVAILABLE', orders: [] };
  const checkoutId = randomId('CO');
  const created = [];
  let discount = 0;
  for (let i = 0; i < products.length; i++) {
    const { percent: lineDiscount, code } = await effectiveDiscountInfo(user.id, products[i].id);
    discount = Math.max(discount, lineDiscount);
    const order = await createOrder(user, products[i], rate, {
      paymentMethod: 'card', discount: lineDiscount, discountCode: code, allowDuplicate: true, checkoutId, checkoutIndex: i,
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
  const rewards = await grantOrderRewards(updated).catch(() => ({ cashback: 0, referralReward: 0 }));
  await auditLog('order.activate', userId, { orderId: order.id, cashback: rewards.cashback }).catch(() => {});
  try {
    await api.sendMessage({ chat_id: userId, text: `✅ سفارشت فعال شد!\n🧾 ${order.id}\n🛍 ${order.nameFa}${rewards.cashback ? `\n🎁 کش‌بک ${rewards.cashback.toLocaleString('en-US')} تومان به کیف پولت اضافه شد.` : ''}` });
    if (rewards.referrerId && rewards.referralReward)
      await api.sendMessage({ chat_id: rewards.referrerId, text: `🎁 پاداش معرفی: ${rewards.referralReward.toLocaleString('en-US')} تومان به کیف پولت اضافه شد.` });
  } catch { /* customer unreachable; activation itself succeeded */ }
  return { ok: true, order: updated, already: false, rewards };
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
  if (order.paymentMethod === 'stars' && !order.telegramPaymentChargeId) {
    // Stars order without a charge id: explicit error, never silently
    // convert to a wallet refund (that would pay out twice / wrong rail).
    const failed = await updateOrder(userId, order.id, { refundStatus: 'failed', refundFailedAt: Date.now() });
    return { ok: false, code: 'STARS_CHARGE_MISSING', order: failed ?? order };
  }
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
  await auditLog('order.refund', userId, { orderId: order.id, method }).catch(() => {});
  return { ok: true, order: updated, already: false, method };
}
