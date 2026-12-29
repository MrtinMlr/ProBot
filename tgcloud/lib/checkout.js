import { createOrder, listOrders, lifetimeSpentToman, updateOrder, getOrder, getPromoAppliedRecord, normalizeTonWallet, orderLabel } from './orders.js';
import { ADMIN_CHAT_ID, SUPPORT_USERNAME } from './config.js';
import { getWallet, debitWallet, refundWallet, dailyWalletUsage, DAILY_DEBIT_LIMIT_TOMAN, randomId } from './wallet.js';
import { shopProduct, isProductAvailable, finalPriceUsd, finalPriceTon, priceTomanFor, normalizeRates, isTelegramProduct, isStarsProduct, isGramProduct, isFixedTomanProduct, validateDiscountForUser, cappedDiscountForProduct } from './shop.js';
import { loyaltyFor } from './extras.js';
import { grantOrderRewards, revokeOrderRewards, auditLog, spinDiscountPercent, vipDiscountPercent, featureOn } from './features.js';
import { journal, enqueueNotification, withLock } from './reliability.js';

// Shared checkout/refund/activation logic for bot + Mini App.
// KV has no transactions, so every multi-step money flow validates ALL
// inputs first, moves money exactly once, and compensates (refund/cancel)
// if a later step fails. Success is only reported after the money moved.

export async function spentToman(userId){return lifetimeSpentToman(userId)}
export async function loyaltyDiscountPercent(userId) {
  return loyaltyFor(await spentToman(userId)).bonusPercent;
}
// Promo / loyalty / daily spin / VIP never stack; the best one wins.
// The promo code is attached only when the promo itself wins, so its
// quota is consumed on payment only for a discount actually given.
export async function effectiveDiscountInfo(userId, productId, { excludePromo = false } = {}) {
  const spent = await spentToman(userId);
  const [promoRaw, spin, vip] = await Promise.all([
    getPromoAppliedRecord(userId, productId),
    spinDiscountPercent(userId).catch(() => 0),
    vipDiscountPercent(userId, spent).catch(() => 0),
  ]);
  // Re-validate an applied code at checkout: a personal referral code
  // that was used/reserved/expired since applying must not discount again.
  let promo = excludePromo ? { percent: 0, code: null } : promoRaw;
  if (promo.code) {
    const check = await validateDiscountForUser(promo.code, userId, { productId }).catch(() => ({ ok: false }));
    if (!check.ok) promo = { percent: 0, code: null };
    else promo = { percent: check.percent, code: promo.code };
  }
  // Loyalty/spin/VIP/promo all capped on fixed-price Gram/Stars/Premium.
  const percent = cappedDiscountForProduct(shopProduct(productId),
    Math.max(promo.percent, loyaltyFor(spent).bonusPercent, spin, vip));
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
      `🧾 شماره سفارش: ${orderLabel(order)}`,
      `🛍 محصول: ${order.nameFa}`,
      ...(order.targetWallet?[`👛 کیف پول مقصد: ${order.targetWallet}`]:order.targetUsername?[`👤 اکانت مقصد: @${order.targetUsername}`]:[]),
      `💵 مبلغ: ${order.priceTon ? `${order.priceTon} TON · ` : ''}$${order.priceUsd}${order.priceToman ? ` · ${order.priceToman.toLocaleString('en-US')} تومان` : ''}`,
      `💳 روش پرداخت: ${order.paymentMethod ?? '—'}`,
      `👤 مشتری: ${user.username ? '@' + user.username : (order.username ? '@' + order.username : (user.first_name ?? '—'))}`,
      `🆔 شناسه مشتری: ${order.userId}`,
      '', `بعد از دریافت پول: /paid ${orderLabel(order)}`,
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
const priceWithDiscount = (product, discount, tonUsd = null) => {
  const f = finalPriceUsd(product, tonUsd);
  return f == null ? null : Math.round(f * (1 - discount / 100) * 100) / 100;
};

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
export async function checkoutWallet(user, productIds, rate, opts={}) {
  const locked = await withLock(`wallet-checkout:${user.id}`, () => checkoutWalletInner(user, productIds, rate, opts));
  return locked.ok ? locked.value : { ok: false, code: 'LOCKED', orders: [] };
}
async function checkoutWalletInner(user, productIds, rateInput, opts={}) {
  if(!await featureOn('shop'))return{ok:false,code:'SHOP_DISABLED',orders:[]};
  const rate = normalizeRates(rateInput);
  if (!Array.isArray(productIds) || !productIds.length) return { ok: false, code: 'EMPTY', orders: [] };
  const products = productIds.map((id) => shopProduct(id));
  if (products.some((p) => !isProductAvailable(p))) return { ok: false, code: 'UNAVAILABLE', orders: [] };
  if (products.some((p) => isTelegramProduct(p) && !isGramProduct(p)) && !/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(String(opts.targetUsername ?? '').replace(/^@/, '')))
    return { ok: false, code: 'TARGET_REQUIRED', orders: [] };
  if (products.some((p) => isGramProduct(p)) && !/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(String(opts.targetUsername ?? '').replace(/^@/, '')) && !normalizeTonWallet(opts.targetWallet))
    return { ok: false, code: 'TARGET_REQUIRED', orders: [] };
  // Fixed-Toman Stars never need a live rate; only rate-priced items do.
  if (!rate.usdToman && products.some((p) => !isFixedTomanProduct(p))) return { ok: false, code: 'NO_RATE', orders: [] };

  // Promo + loyalty per product (better wins, no stacking) — wallet
  // checkout must honour an applied discount code exactly like Stars/card.
  const lines = [];
  const usedCodes = new Set();
  for (const p of products) {
    let { percent: discount, code } = await effectiveDiscountInfo(user.id, p.id);
    if (code && usedCodes.has(code)) ({ percent: discount, code } = await effectiveDiscountInfo(user.id, p.id, { excludePromo: true }));
    if (code) usedCodes.add(code);
    const usd = priceWithDiscount(p, discount, rate.tonUsd);
    const toman = priceTomanFor(p, rate, discount);
    if ((usd == null && !isFixedTomanProduct(p)) || toman == null) return { ok: false, code: 'NO_RATE', orders: [] };
    lines.push({ product: p, usd, toman, discount, code });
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
  const jr=await journal({ id: checkoutId, type: 'wallet_checkout', status: 'started', userId: user.id, totalToman, steps: [{ at: Date.now(), step: 'validated' }] });
  if(!jr.ok) return { ok: false, code: 'JOURNAL_ERROR', orders: [] };
  const created = [];
  for (let i = 0; i < lines.length; i++) {
    const order = await createOrder(user, lines[i].product, rate, {
      paymentMethod: 'wallet', discount: lines[i].discount, discountCode: lines[i].code, allowDuplicate: true,
      checkoutId, checkoutIndex: i, targetUsername: opts.targetUsername ?? null, targetWallet: opts.targetWallet ?? null,
    });
    if (!order || order.status !== 'pending_payment' || order.priceToman !== lines[i].toman) {
      await cancelOrders(user.id, created);
      return { ok: false, code: lines[i].code ? 'PROMO_RESERVED' : 'ORDER_FAILED', orders: [] };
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
  await journal({ id: checkoutId, status: 'done', steps: [{ at: Date.now(), step: 'paid', orderIds: paid.map(o=>o.id) }] }).catch(()=>{});
  return { ok: true, orders: paid, totalToman, balance, checkoutId, discount };
}

// Create pending orders for support/manual payment (validate all first).
// Locked per user + signature idempotency: a double-tap (same products,
// still pending, <60s) returns the same orders instead of a second set.
export async function checkoutSupport(user, productIds, rate, opts={}) {
 const l=await withLock(`support-checkout:${user.id}`,()=>checkoutSupportInner(user,productIds,rate,opts));
 return l.ok?l.value:{ok:false,code:'LOCKED',orders:[]};
}
async function checkoutSupportInner(user, productIds, rateInput, opts={}) {
  if(!await featureOn('shop'))return{ok:false,code:'SHOP_DISABLED',orders:[]};
  const rate = normalizeRates(rateInput);
  const products = (productIds ?? []).map((id) => shopProduct(id));
  if (!products.length || products.some((p) => !isProductAvailable(p)))
    return { ok: false, code: 'UNAVAILABLE', orders: [] };
  if (products.some((p) => isTelegramProduct(p) && !isGramProduct(p)) && !/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(String(opts.targetUsername ?? '').replace(/^@/, '')))
    return { ok: false, code: 'TARGET_REQUIRED', orders: [] };
  if (products.some((p) => isGramProduct(p)) && !/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(String(opts.targetUsername ?? '').replace(/^@/, '')) && !normalizeTonWallet(opts.targetWallet))
    return { ok: false, code: 'TARGET_REQUIRED', orders: [] };
  if ((!Number.isFinite(rate.usdToman) || rate.usdToman <= 0) && products.some((p) => !isFixedTomanProduct(p)))
    return { ok: false, code: 'NO_RATE', orders: [] };
  const lines=[]; const usedCodes=new Set(); let discount=0;
  for (const prod of products){let {percent:lineDiscount,code}=await effectiveDiscountInfo(user.id,prod.id);
   if(code&&usedCodes.has(code))({percent:lineDiscount,code}=await effectiveDiscountInfo(user.id,prod.id,{excludePromo:true}));
   if(code)usedCodes.add(code); discount=Math.max(discount,lineDiscount);
   const toman=priceTomanFor(prod,rate,lineDiscount); if(toman==null||(finalPriceUsd(prod,rate.tonUsd)==null&&!isFixedTomanProduct(prod))) return {ok:false,code:'NO_RATE',orders:[]}; lines.push({product:prod,discount:lineDiscount,code,toman});}
  const totalToman=lines.reduce((s,l)=>s+l.toman,0);
  const signature=productIds.join(',')+'|'+String(opts.targetUsername??'')+'|'+String(opts.targetWallet??'');
  const recent=(await listOrders(user.id)).filter(o=>o.checkoutSignature===signature&&o.status==='pending_payment'&&Date.now()-o.createdAt<60000);
  if(recent.length===lines.length&&recent.every(o=>o.checkoutId===recent[0].checkoutId))
    return{ok:true,orders:recent.slice().reverse(),checkoutId:recent[0].checkoutId,discount,totalToman,duplicate:true};
  const checkoutId = randomId('CO');
  const jr=await journal({ id: checkoutId, type: 'support_checkout', status: 'started', userId: user.id, totalToman, steps: [{ at: Date.now(), step: 'validated' }] });
  if(!jr.ok) return {ok:false,code:'JOURNAL_ERROR',orders:[]};
  const created = [];
  for (let i = 0; i < lines.length; i++) {
    const order = await createOrder(user, lines[i].product, rate, {
      paymentMethod: 'card', discount: lines[i].discount, discountCode: lines[i].code, allowDuplicate: true, checkoutId, checkoutIndex: i, checkoutSignature: signature, targetUsername: opts.targetUsername ?? null, targetWallet: opts.targetWallet ?? null,
    });
    if (!order) { await cancelOrders(user.id, created); return { ok: false, code: lines[i].code ? 'PROMO_RESERVED' : 'ORDER_FAILED', orders: [] }; }
    created.push(order);
  }
  await journal({id:checkoutId,status:'done',steps:[{at:Date.now(),step:'created',orderIds:created.map(o=>o.id)}]}); return { ok: true, orders: created, checkoutId, discount, totalToman };
}

// Idempotent activation: notify only on the first transition.
export async function activateOrder(api,userId,order,deliveryNote=null){const l=await withLock(`order:${order?.id}`,()=>activateOrderInner(api,userId,order,deliveryNote),{ttlMs:20000,staleMs:7000,retries:25});return l.ok?l.value:{ok:false,code:l.code??'LOCKED',order};}
async function activateOrderInner(api, userId, order, deliveryNote = null) {
  if (!order) return { ok: false, code: 'NOT_FOUND' };
  order = (await getOrder(userId, order.id)) ?? order; // never act on a stale copy
  if (order.activationStatus === 'activated') {
    // Rewards recovery (#9): a crash/failure after activation used to
    // strand cashback/referral forever. Granting is idempotent by order
    // ref, so re-running on every activate tap is safe.
    if (order.status === 'paid' && order.rewardsStatus !== 'done') {
      const rewards = await grantOrderRewards(order).catch(() => null);
      if (rewards) { const u = await updateOrder(userId, order.id, { rewardsStatus: 'done', rewardsGrantedAt: Date.now() }).catch(() => null); return { ok: true, order: u ?? order, already: true, rewards }; }
    }
    return { ok: true, order, already: true };
  }
  // Repair a manual-paid record whose status write was lost/stale:
  // manualPaidAt is only set by the audited admin override.
  if (order.status === 'pending_payment' && order.manualPaidAt) {
    const repaired = await updateOrder(userId, order.id, { status: 'paid', paidAt: order.paidAt ?? order.manualPaidAt });
    if (repaired?.status === 'paid') order = repaired;
  }
  if (order.status !== 'paid') return { ok: false, code: 'NOT_PAID', order };
  const patch = { activationStatus: 'activated', activatedAt: Date.now(), deactivatedAt: null, deactivatedBy: null, deliveryEvidence: { note: deliveryNote ? String(deliveryNote).slice(0,500) : 'Activated on customer account by operator', at: Date.now(), by: 'admin' } };
  let updated = await updateOrder(userId, order.id, patch);
  if (!updated || updated.activationStatus !== 'activated') {
    // A null update can mean the write landed but a later index step
    // failed; re-read before failing, then retry the write once.
    const fresh = await getOrder(userId, order.id).catch(() => null);
    if (fresh?.activationStatus === 'activated') updated = fresh;
    else updated = await updateOrder(userId, order.id, patch);
  }
  if (!updated || updated.activationStatus !== 'activated') return { ok: false, code: 'UPDATE_FAILED', order };
  const rewards = await grantOrderRewards(updated).catch(() => null);
  if (rewards) updated = await updateOrder(userId, order.id, { rewardsStatus: 'done', rewardsGrantedAt: Date.now() }).catch(() => updated) ?? updated;
  else await updateOrder(userId, order.id, { rewardsStatus: 'pending' }).catch(() => null);
  await auditLog('order.activate', userId, { orderId: order.id, cashback: rewards?.cashback ?? 0 }).catch(() => {});
  try {
    await enqueueNotification(userId, `✅ سفارشت فعال شد!\n🧾 ${orderLabel(order)}\n🛍 ${order.nameFa}${rewards?.cashback ? `\n🎁 کش‌بک ${rewards.cashback.toLocaleString('en-US')} تومان به کیف پولت اضافه شد.` : ''}`, `activate:${order.id}`);
    if (rewards?.referrerId && rewards.referralCode && !rewards.referralAlreadyIssued)
      await api.sendMessage({ chat_id: rewards.referrerId, text: `🎁 پاداش معرفی!\nیکی از رفرال‌هات خرید کرد و کد تخفیف ${rewards.referralPercent}٪ گرفتی:\n\n🏷️ ${rewards.referralCode}\n\nاین کد فقط برای خودته، یک‌بار قابل استفاده‌ست و 90 روز اعتبار داره. موقع خرید توی بخش «ثبت کد تخفیف» واردش کن.` });
  } catch { /* customer unreachable; activation itself succeeded */ }
  return { ok: true, order: updated, already: false, rewards };
}

// Idempotent refund with explicit refund states. The order only becomes
// 'refunded' AFTER the money actually moved (Stars API or wallet credit).
// A failed attempt leaves refundStatus='failed' and can be retried safely:
// wallet credit is idempotent by order-id ref, Stars refund is attempted
// only while refundStatus is not 'succeeded'.
export async function refundOrder(api,userId,order){const l=await withLock(`order:${order?.id}`,()=>refundOrderInner(api,userId,order));return l.ok?l.value:{ok:false,code:'LOCKED',order};}
async function refundOrderInner(api, userId, order) {
  if (!order) return { ok: false, code: 'NOT_FOUND' };
  order = (await getOrder(userId, order.id)) ?? order; // never act on a stale copy
  if (order.status === 'refunded' || order.refundStatus === 'succeeded')
    return { ok: true, order, already: true };
  if (order.status !== 'paid') return { ok: false, code: 'NOT_PAID', order };
  // A prior attempt that started but recorded no outcome (crash between
  // the external call and saving its result) has an UNKNOWN outcome:
  // never auto-retry it and never claim success/failure. Admin must check
  // the rail manually; reconciliation flags refund_processing_stuck.
  const attempts = order.refundAttempts ?? [];
  if (attempts.some((a) => a.status === 'started' || a.status === 'unknown'))
    return { ok: false, code: 'REFUND_OUTCOME_UNKNOWN', order };
  const attempt = { id: randomId('RF'), at: Date.now(), method: order.paymentMethod ?? null, status: 'started' };
  const started = await updateOrder(userId, order.id, { refundStatus: 'processing', refundAttemptAt: attempt.at, refundAttempts: [...attempts, attempt].slice(-20) });
  if (!started) return { ok: false, code: 'UPDATE_FAILED', order };
  const finishAttempt = async (status, patch = {}) => {
    const fresh = (await getOrder(userId, order.id)) ?? started;
    const list = (fresh.refundAttempts ?? []).map((a) => a.id === attempt.id ? { ...a, status, finishedAt: Date.now() } : a);
    return updateOrder(userId, order.id, { ...patch, refundAttempts: list });
  };

  let method = null;
  if (order.paymentMethod === 'stars' && !order.telegramPaymentChargeId) {
    // Stars order without a charge id: explicit error, never silently
    // convert to a wallet refund (that would pay out twice / wrong rail).
    const failed = await finishAttempt('failed', { refundStatus: 'failed', refundFailedAt: Date.now() });
    return { ok: false, code: 'STARS_CHARGE_MISSING', order: failed ?? order };
  }
  if (order.paymentMethod === 'stars' && order.telegramPaymentChargeId) {
    try {
      await api.refundStarPayment({ user_id: userId, telegram_payment_charge_id: order.telegramPaymentChargeId });
      method = 'stars';
    } catch (e) {
      // Definite provider rejection (4xx except 429 handled below as
      // not-processed) = failed, retryable. Network loss / 5xx / no
      // error_code = outcome UNKNOWN: Telegram may have refunded while
      // the response was lost, so never auto-retry (double refund risk).
      const code = Number(e?.error_code ?? e?.status ?? 0);
      if (code === 429 || (code >= 400 && code < 500)) {
        const failed = await finishAttempt('failed', { refundStatus: 'failed', refundFailedAt: Date.now() });
        return { ok: false, code: 'STARS_REFUND_FAILED', order: failed ?? order };
      }
      const unknown = await finishAttempt('unknown', { refundStatus: 'unknown', refundUnknownAt: Date.now() });
      return { ok: false, code: 'REFUND_OUTCOME_UNKNOWN', order: unknown ?? order };
    }
  } else if (order.priceToman) {
    const balance = await refundWallet(userId, order.priceToman, order.id);
    if (balance == null) {
      const failed = await finishAttempt('failed', { refundStatus: 'failed', refundFailedAt: Date.now() });
      return { ok: false, code: 'WALLET_REFUND_FAILED', order: failed ?? order };
    }
    method = 'wallet';
  } else {
    const failed = await finishAttempt('failed', { refundStatus: 'failed', refundFailedAt: Date.now() });
    return { ok: false, code: 'NO_REFUND_PATH', order: failed ?? order };
  }

  const updated = await finishAttempt('succeeded', {
    status: 'refunded', refundStatus: 'succeeded', refundMethod: method,
    refundedAt: Date.now(), activationStatus: 'failed',
  });
  if (!updated || updated.status !== 'refunded')
    return { ok: false, code: 'UPDATE_FAILED', order: updated ?? order, method };
  const clawback=await revokeOrderRewards(updated).catch(()=>null);
  if(clawback&&(clawback.cashbackClawed||clawback.referralRevoked||clawback.referralClawed))
    await auditLog('order.rewards.revoked',userId,{orderId:order.id,...clawback}).catch(()=>{});
  try {
    await api.sendMessage({
      chat_id: userId,
      text: method === 'stars'
        ? `↩️ استارز سفارشت برگشت.\n🧾 ${orderLabel(order)}\n🛍 ${order.nameFa}`
        : `↩️ مبلغ سفارشت به کیف پولت برگشت.\n🧾 ${orderLabel(order)}\n🛍 ${order.nameFa}`,
    });
  } catch { /* customer unreachable; refund itself succeeded */ }
  await auditLog('order.refund', userId, { orderId: order.id, method }).catch(() => {});
  return { ok: true, order: updated, already: false, method };
}

export async function notifyPaidOrder(api,order,user={}){if(!order||order.status!=='paid')return;try{await api.sendMessage({chat_id:ADMIN_CHAT_ID,text:[
 '✅ پرداخت موفق سفارش','',`🧾 شماره سفارش: ${orderLabel(order)}`,`🛍 محصول: ${order.nameFa}`,
 ...(order.targetWallet?[`👛 کیف پول مقصد: ${order.targetWallet}`]:order.targetUsername?[`👤 اکانت مقصد: @${order.targetUsername}`]:[]),
 `💵 مبلغ: ${order.priceToman?order.priceToman.toLocaleString('en-US')+' تومان':''}${order.priceUsd?' · $'+order.priceUsd:''}`,
 `💳 روش پرداخت: ${order.paymentMethod??'—'}`,
 `👤 مشتری: ${user.username?'@'+user.username:(order.username?'@'+order.username:'—')}`,
 `🆔 شناسه مشتری: ${order.userId}`,'','فعال‌سازی رو انجام بده و بعد در پنل ادمین فعالش کن.'].join('\n')});}catch{}}
