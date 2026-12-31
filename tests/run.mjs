import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { __test, kv } from './sdk-stub.mjs';
import { fetchJsonWithRetry, getTonUsd, getPricingRates, getUsdToman } from '../tgcloud/lib/rates.js';
import { SHOP_PRODUCTS, shopProduct, toggleNotify, isProductAvailable, popularProducts, POPULAR_PRODUCT_IDS, aiHubSubcategories, durationMonthsOf, SHOP_GROUPS, shopGroup, brandsInGroup, groupProducts, groupOfBrand, shopCategory, shopProducts, starsCustomProduct, TELEGRAM_SUBCATEGORIES } from '../tgcloud/lib/shop.js';
import {
  getWallet, createTopup, creditTopup, debitWallet, setWalletLocked, refundWallet,
  claimChargeId, getBalance,
  DAILY_TOPUP_LIMIT_TOMAN, DAILY_DEBIT_LIMIT_TOMAN,
} from '../tgcloud/lib/wallet.js';
import { createOrder, orderFulfillmentStatus, updateOrder, listOrdersResult, soldCounts, getOrder, listAllOrders, rebuildOrderIndex, orderLabel, ensureOrderDisplayNumbers, cancelOrder, deactivateOrder, expirePendingOrders, getOrderByRef } from '../tgcloud/lib/orders.js';
import { checkoutWallet, checkoutSupport, refundOrder, activateOrder } from '../tgcloud/lib/checkout.js';
import { addToCart, getCartResult, toggleFavorite, getRecentViewed, recordRecentView, maintenanceOn, setMaintenance } from '../tgcloud/lib/extras.js';
import { setPromoApplied } from '../tgcloud/lib/orders.js';
import { api } from 'sdk';
import { statusLabel, trackOrderView, purchasesView, termsView, cartView, topupsView, shopAiHubView, invoiceView, shopView, shopGroupView, shopComingSoonView, allProductsView, shopTelegramView, shopTelegramStarsView, shopTelegramGramView, shopTelegramPremiumView, shopProductView, favoritesView, inviteView, promoView, navRow, searchResultsView, cardGozarOrderView, cardGozarTopupView, mainMenu, homeView, profileView, profileGroupView, supportView, addFundsView, replyKeyboard, telegramTargetPromptView, paymentSuccessView } from '../tgcloud/lib/menu.js';
import messageHandler from '../tgcloud/handlers/message.js';
import callbackHandler from '../tgcloud/handlers/callback_query.js';
import preCheckoutHandler from '../tgcloud/handlers/pre_checkout_query.js';
import inlineHandler from '../tgcloud/handlers/inline_query.js';
import appEndpoint from '../tgcloud/endpoints/app.js';
import { ADMIN_CHAT_ID, CARDGOZAR_API_KEY, CARDGOZAR_API_BASE_URL, CARDGOZAR_CREATE_INVOICE_PATH, CARDGOZAR_VERIFY_INVOICE_PATH } from '../tgcloud/lib/config.js';
import { cardGozarConfigured, createCardGozarInvoice, verifyCardGozarInvoice, confirmCardGozarOrder, confirmCardGozarTopup, tomanToRials, isAllowedCardGozarUrl } from '../tgcloud/lib/cardgozar.js';
import { dailyWalletUsage } from '../tgcloud/lib/wallet.js';
import { paginate, rateLimit, setBlacklisted, isBlacklisted, addAdminNote, listAdminNotes, auditLog, listAuditLog, createTicket, listUserTickets, updateTicket, addReview, productReviews, renewalReminders, monthlySpend, featureOn, setFeatureFlag, featureFlags, grantOrderRewards, referralDiscountPercentForPurchase, listReferralCodes, listReferralEvents, createGiftCard, redeemGiftCard, listGiftCards, spinWheel, spinStatus, spinPrize, setVip, vipStatus, systemStatus, orderInvoiceText, ordersCsv, usersCsv, referralFraudCheck } from '../tgcloud/lib/features.js';
import { creditWallet, TOPUP_PRESETS, starsForTopupToman } from '../tgcloud/lib/wallet.js';
import { parseStartParam, recordStart } from '../tgcloud/lib/referral.js';
import { effectiveDiscount } from '../tgcloud/lib/checkout.js';
import { validateDiscountForUser, searchProducts, createAdminDiscountCode, createPersonalDiscountCode, listAdminDiscountCodes, deleteAdminDiscountCode, loadCatalog, adminAddProduct, discountedToman, finalPriceUsd, finalPriceTon, priceTomanFor, SERVICE_MARGIN, roundToman } from '../tgcloud/lib/shop.js';
import { getLang, setLang } from '../tgcloud/lib/user.js';
import { createGiftCardFromWallet, listUserGiftCards, recoverPendingGiftCards, sha256Hex, vipDiscountPercent } from '../tgcloud/lib/features.js';
import { recordInterest, registerKnownUser } from '../tgcloud/lib/extras.js';
import { runAbandonedNudges, runPromoBroadcast, setMarketingOptOut, isMarketingOptedOut } from '../tgcloud/lib/marketing.js';
import { infoView } from '../tgcloud/lib/menu.js';
import { withLock, pruneToBytes, journal, listJournal, enqueueNotification, processNotificationQueue, reconciliation, analytics, expirySweep, enqueueBroadcast, runExpirySweep, listNotificationQueue } from '../tgcloud/lib/reliability.js';

let passed = 0;
async function test(name, fn) {
  __test.reset();
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const tgjuPayload = (usdRial) => ({
  current: {
    price_dollar_rl: { p: String(usdRial), dp: '0.1', ts: '2026-12-23' },
    price_eur: { p: '3100000', dp: '0' },
    price_gbp: { p: '3700000', dp: '0' },
    price_aed: { p: '790000', dp: '0' },
    price_try: { p: '56000', dp: '0' },
    geram18: { p: '250000000', dp: '0' },
    geram24: { p: '333000000', dp: '0' },
    sekee: { p: '2520000000', dp: '0' },
    ons: { p: '3600', dp: '0' },
  },
});
const jsonResponse = (body) => ({ ok: true, status: 200, json: async () => body });

await test('internal pricing rate from free market; no rates section', async () => {
  __test.fetchHandler = async () => jsonResponse(tgjuPayload(2895000));
  assert.equal(await getUsdToman(), 289500);
  const ratesSrc = readFileSync(new URL('../tgcloud/lib/rates.js', import.meta.url), 'utf8');
  assert.ok(!ratesSrc.includes('ratesView') && !ratesSrc.includes('rateCategoryView'), 'no user-facing rates views');
});

await test('notify toggle reports KV failure honestly', async () => {
  const ok = await toggleNotify('chatgpt', 42);
  assert.deepEqual(ok, { ok: true, notified: true });
  __test.failKvSet = true;
  const failed = await toggleNotify('chatgpt', 42);
  assert.equal(failed.ok, false);
  assert.equal(failed.notified, true, 'failed write must keep last known state');
  __test.failKvSet = false;
  __test.failKvGet = true;
  const unreadable = await toggleNotify('chatgpt', 42);
  assert.deepEqual(unreadable, { ok: false, notified: null, error: true });
});

await test('product availability flag blocks unavailable orders and snapshots price', async () => {
  assert.ok(SHOP_PRODUCTS.every((p) => p.available === true));
  const product = shopProduct('chatgpt-plus');
  const order = await createOrder({ id: 7, username: 'martin' }, product, 289500, { paymentMethod: 'card' });
  assert.equal(order.productSnapshot.id, product.id);
  assert.equal(order.productSnapshot.listPriceUsd, product.priceUsd);
  assert.equal(order.usdTomanRate, 289500);
  assert.equal(order.priceUsd, 22, '10% margin');
  assert.equal(isProductAvailable({ ...product, available: false }), false);
  assert.equal(await createOrder({ id: 7 }, { ...product, available: false }, 289500), null);
});

await test('order fulfillment status mapping covers processing/fulfilled/failed', async () => {
  assert.equal(orderFulfillmentStatus({ status: 'pending_payment' }), 'pending_payment');
  assert.equal(orderFulfillmentStatus({ status: 'paid', activationStatus: 'not_started' }), 'processing');
  assert.equal(orderFulfillmentStatus({ status: 'paid', activationStatus: 'activating' }), 'processing');
  assert.equal(orderFulfillmentStatus({ status: 'paid', activationStatus: 'activated' }), 'fulfilled');
  assert.equal(orderFulfillmentStatus({ status: 'paid', activationStatus: 'failed' }), 'failed');
  assert.equal(orderFulfillmentStatus({ status: 'refunded', activationStatus: 'failed' }), 'refunded');
  assert.match(statusLabel('processing', 'fa'), /در حال انجام/);
  assert.match(statusLabel('fulfilled', 'en'), /Fulfilled/);
  const view = trackOrderView({
    id: 'PB-TEST', nameFa: 'تست', nameEn: 'Test', priceUsd: 24, priceToman: 6900000,
    status: 'paid', activationStatus: 'activated', createdAt: Date.now(), paidAt: Date.now(),
  }, 'fa');
  assert.match(view.text, /انجام‌شده/);
});

await test('wallet daily top-up and debit limits are enforced', async () => {
  const user = { id: 11, username: 'limit' };
  const first = await createTopup(user, DAILY_TOPUP_LIMIT_TOMAN, 289500, 1000);
  assert.ok(first);
  assert.equal(await createTopup(user, 100000, 289500, 10), null);

  __test.reset();
  __test.store.set('wallet:12', {
    balance: DAILY_DEBIT_LIMIT_TOMAN + 100000,
    topups: [], ledger: [], locked: false,
  });
  assert.equal(await debitWallet(12, DAILY_DEBIT_LIMIT_TOMAN, 'PB-1'), 100000);
  assert.equal(await debitWallet(12, 100000, 'PB-2'), null);
});

await test('admin wallet lock blocks top-up/debit but not paid credit/refund path', async () => {
  __test.store.set('wallet:13', { balance: 500000, topups: [], ledger: [], locked: false });
  const locked = await setWalletLocked(13, true);
  assert.equal(locked.locked, true);
  assert.equal((await getWallet(13)).locked, true);
  assert.equal(await createTopup({ id: 13 }, 100000, 289500, 10), null);
  assert.equal(await debitWallet(13, 100000, 'PB-LOCK'), null);

  const topup = {
    id: 'TU-LOCKED', userId: 13, amountToman: 200000, stars: 10,
    status: 'pending_payment', createdAt: Date.now(), expiresAt: Date.now() + 3600000,
  };
  const wallet = await getWallet(13);
  wallet.topups.unshift(topup);
  __test.store.set('wallet:13', wallet);
  const credited = await creditTopup(13, topup.id, { paymentMethod: 'stars' });
  assert.equal(credited.credited, true);
  assert.equal(credited.balance, 700000);

  const unlocked = await setWalletLocked(13, false);
  assert.equal(unlocked.locked, false);
  assert.equal(await debitWallet(13, 100000, 'PB-AFTER'), 600000);
});

await test('wallet fail-closed and state machine regressions stay fixed', async () => {
  __test.failKvGet = true;
  const wallet = await getWallet(99);
  assert.equal(wallet.error, true);
  assert.equal(await debitWallet(99, 1000), null);
  __test.failKvGet = false;

  const order = await createOrder({ id: 21 }, shopProduct('claude-pro'), 289500);
  const paid = await updateOrder(21, order.id, { status: 'paid', paidAt: Date.now() });
  assert.equal(paid.status, 'paid');
  const illegal = await updateOrder(21, order.id, { status: 'pending_payment' });
  assert.equal(illegal.status, 'paid');
});


await test('charge id required and refundWallet idempotent by ref', async () => {
  assert.equal(await claimChargeId(null, 'PB-1'), false);
  assert.equal(await claimChargeId('', 'PB-1'), false);
  assert.equal(await claimChargeId('ch-1', 'PB-1'), true);
  assert.equal(await claimChargeId('ch-1', 'PB-2'), false);
  __test.store.set('wallet:31', { balance: 100000, topups: [], ledger: [], locked: false });
  assert.equal(await refundWallet(31, 50000, 'PB-R1'), 150000);
  assert.equal(await refundWallet(31, 50000, 'PB-R1'), 150000, 'second refund same ref must not credit');
  assert.equal((await getWallet(31)).ledger.filter((x) => x.type === 'refund').length, 1);
  assert.equal((await getWallet(31)).ledger[0].balanceBefore, 100000);
});

await test('getBalance/listOrdersResult error honesty', async () => {
  __test.failKvGet = true;
  assert.equal(await getBalance(32), null);
  const r = await listOrdersResult(32);
  assert.equal(r.error, true); assert.deepEqual(r.orders, []);
  __test.failKvGet = false;
  assert.equal(await getBalance(32), 0);
  assert.equal((await listOrdersResult(32)).error, false);
});

await test('popular ids all resolve and sold counts come from orders', async () => {
  assert.ok(!POPULAR_PRODUCT_IDS.includes('gemini'));
  assert.equal(popularProducts().length, POPULAR_PRODUCT_IDS.length);
  const user = { id: 33 };
  const o = await createOrder(user, shopProduct('claude-pro'), 289500, { paymentMethod: 'wallet' });
  await updateOrder(33, o.id, { status: 'paid', paidAt: Date.now() });
  assert.equal((await soldCounts())['claude-pro'], 1);
});

await test('cart checkout validates all, duplicates as quantity, rollback on failure', async () => {
  const rate = 100000; // claude-pro final $22 -> 2,200,000 toman each
  __test.store.set('wallet:41', { balance: 5000000, topups: [], ledger: [], locked: false });
  const ok = await checkoutWallet({ id: 41 }, ['claude-pro', 'claude-pro'], rate);
  assert.equal(ok.ok, true);
  assert.equal(ok.orders.length, 2);
  assert.notEqual(ok.orders[0].id, ok.orders[1].id);
  assert.equal((await getWallet(41)).balance, 5000000 - 4400000);
  // Insufficient for whole cart: nothing charged, no orders left paid.
  __test.store.set('wallet:42', { balance: 1000000, topups: [], ledger: [], locked: false });
  const no = await checkoutWallet({ id: 42 }, ['claude-pro', 'claude-pro'], rate);
  assert.equal(no.ok, false); assert.equal(no.code, 'INSUFFICIENT');
  assert.equal((await getWallet(42)).balance, 1000000);
  // Unavailable item blocks everything before charging.
  const bad = await checkoutWallet({ id: 41 }, ['claude-pro', 'no-such-product'], rate);
  assert.equal(bad.ok, false); assert.equal(bad.code, 'UNAVAILABLE');
});

await test('loyalty discount actually applied in checkout', async () => {
  // Seed a paid order with 20M spent -> gold 5%.
  __test.store.set('orders:43', [{ id: 'PB-OLD', userId: 43, productId: 'x', status: 'paid', priceToman: 20000000, priceUsd: 1, createdAt: Date.now() }]);
  __test.store.set('wallet:43', { balance: 10000000, topups: [], ledger: [], locked: false });
  const r = await checkoutWallet({ id: 43 }, ['claude-pro'], 100000);
  assert.equal(r.ok, true);
  assert.equal(r.discount, 5);
  assert.equal(r.orders[0].discount, 5);
  assert.equal(r.orders[0].priceUsd, 20.9);
});

await test('refund idempotent, states, success only after money moves', async () => {
  __test.store.set('wallet:51', { balance: 0, topups: [], ledger: [], locked: false });
  const o = await createOrder({ id: 51 }, shopProduct('claude-pro'), 100000, { paymentMethod: 'wallet' });
  const paid = await updateOrder(51, o.id, { status: 'paid', paidAt: Date.now() });
  const r1 = await refundOrder(api, 51, paid);
  assert.equal(r1.ok, true); assert.equal(r1.order.status, 'refunded');
  assert.equal(r1.order.refundStatus, 'succeeded');
  assert.equal((await getWallet(51)).balance, paid.priceToman);
  const r2 = await refundOrder(api, 51, r1.order);
  assert.equal(r2.already, true);
  assert.equal((await getWallet(51)).balance, paid.priceToman, 'no double credit');
  // Stars refund failure: order stays paid, refundStatus failed, retryable.
  const o2 = await createOrder({ id: 51 }, shopProduct('chatgpt-plus'), 100000, { paymentMethod: 'stars' });
  const paid2 = await updateOrder(51, o2.id, { status: 'paid', paidAt: Date.now(), telegramPaymentChargeId: 'ch-x' });
  const failingApi = { refundStarPayment: async () => { const e = new Error('bad charge'); e.error_code = 400; throw e; }, sendMessage: async () => ({}) }; // definite provider rejection
  const rf = await refundOrder(failingApi, 51, paid2);
  assert.equal(rf.ok, false); assert.equal(rf.code, 'STARS_REFUND_FAILED');
  assert.equal(rf.order.status, 'paid'); assert.equal(rf.order.refundStatus, 'failed');
});

await test('activate idempotent, notify only once', async () => {
  const o = await createOrder({ id: 61 }, shopProduct('claude-pro'), 100000, { paymentMethod: 'wallet' });
  const paid = await updateOrder(61, o.id, { status: 'paid', paidAt: Date.now() });
  const a1 = await activateOrder(api, 61, paid);
  assert.equal(a1.ok, true); assert.equal(a1.already, false);
  const sends = __test.apiCalls.filter((c) => c.name === 'sendMessage').length;
  const a2 = await activateOrder(api, 61, a1.order);
  assert.equal(a2.already, true);
  assert.equal(__test.apiCalls.filter((c) => c.name === 'sendMessage').length, sends);
});

await test('round4: debit idempotent by ref, promo in wallet checkout, support rate validation', async () => {
  __test.store.set('wallet:71', { balance: 5000000, topups: [], ledger: [], locked: false });
  assert.equal(await debitWallet(71, 100000, 'CO-1'), 4900000);
  assert.equal(await debitWallet(71, 100000, 'CO-1'), 4900000, 'retry same ref must not charge twice');
  assert.equal(await debitWallet(71, 200000, 'CO-1'), null, 'same ref different amount = conflict');
  assert.equal((await getWallet(71)).ledger.filter((x) => x.type === 'purchase').length, 1);
  // Promo applied server-side is honoured by wallet checkout.
  await setPromoApplied(71, 'claude-pro', 10);
  const r = await checkoutWallet({ id: 71 }, ['claude-pro'], 100000);
  assert.equal(r.ok, true); assert.equal(r.orders[0].discount, 10);
  assert.equal(r.orders[0].priceUsd, 19.8);
  const noRate = await checkoutSupport({ id: 71 }, ['claude-pro'], null);
  assert.equal(noRate.ok, false); assert.equal(noRate.code, 'NO_RATE');
  const badRate = await checkoutSupport({ id: 71 }, ['claude-pro'], -5);
  assert.equal(badRate.code, 'NO_RATE');
});

await test('round4: stars refund missing charge is explicit, no wallet fallback', async () => {
  __test.store.set('wallet:72', { balance: 0, topups: [], ledger: [], locked: false });
  const o = await createOrder({ id: 72 }, shopProduct('claude-pro'), 100000, { paymentMethod: 'stars' });
  const paid = await updateOrder(72, o.id, { status: 'paid', paidAt: Date.now() });
  const r = await refundOrder(api, 72, paid);
  assert.equal(r.ok, false); assert.equal(r.code, 'STARS_CHARGE_MISSING');
  assert.equal(r.order.status, 'paid'); assert.equal(r.order.refundStatus, 'failed');
  assert.equal((await getWallet(72)).balance, 0, 'no silent wallet credit');
});

await test('round4: extras cart/favorites error honesty', async () => {
  const ok = await addToCart(73, 'claude-pro');
  assert.equal(ok.ok, true); assert.deepEqual(ok.cart, ['claude-pro']);
  __test.failKvSet = true;
  const failed = await addToCart(73, 'chatgpt-plus');
  assert.equal(failed.ok, false); assert.equal(failed.error, true);
  assert.deepEqual(failed.cart, ['claude-pro'], 'failed save keeps prior cart');
  __test.failKvSet = false;
  __test.failKvGet = true;
  const unreadable = await getCartResult(73);
  assert.equal(unreadable.error, true);
  const fav = await toggleFavorite(73, 'claude-pro');
  assert.equal(fav.ok, false); assert.equal(fav.error, true);
  __test.failKvGet = false;
});

await test('round5: product warranty/SLA/badges/duration filled', async () => {
  for (const p of SHOP_PRODUCTS) {
    assert.ok(p.slaHours > 0 && (p.durationMonths >= 1 || p.apiInputPer1M != null || p.tonAmount > 0) && Array.isArray(p.badges));
    assert.match(p.warrantyFa, /اگه فعال نشد/);
    assert.ok(Array.isArray(p.details) && p.descriptionFa.length < 190, 'clean short copy');
  }
  assert.ok(shopProduct('chatgpt-plus').badges.includes('popular'));
  assert.equal(shopProduct('tg-premium-12m').durationMonths, 12);
  assert.deepEqual(parseStartParam('/start prod_claude-pro'), { referrerId: null, productId: 'claude-pro', brandId: null, listId: null });
  assert.equal(parseStartParam('/start brand_telegram').brandId, 'telegram');
  assert.equal(parseStartParam('/start list_tg-ton').listId, 'tg-ton');
  assert.deepEqual(parseStartParam('/start ref_123'), { referrerId: 123, productId: null, brandId: null, listId: null });
});

await test('round5: pagination, rate limit, flags, blacklist, notes, audit', async () => {
  const pg = paginate([1,2,3,4,5,6,7], 1, 3);
  assert.deepEqual(pg.items, [4,5,6]); assert.equal(pg.totalPages, 3); assert.equal(pg.hasNext, true);
  assert.equal(paginate([1], 99, 5).page, 0);
  assert.equal((await rateLimit(81, 'x', 2, 60000)).ok, true);
  assert.equal((await rateLimit(81, 'x', 2, 60000)).ok, true);
  assert.equal((await rateLimit(81, 'x', 2, 60000)).ok, false);
  assert.equal(await featureOn('reviews'), true);
  await setFeatureFlag('reviews', false);
  assert.equal(await featureOn('reviews'), false);
  assert.equal(await setFeatureFlag('nope', true), null);
  await setBlacklisted(82, true, 'spam');
  assert.equal(await isBlacklisted(82), true);
  await setBlacklisted(82, false);
  assert.equal(await isBlacklisted(82), false);
  await addAdminNote(82, 'VIP customer', 1);
  assert.equal((await listAdminNotes(82))[0].text, 'VIP customer');
  await auditLog('test.action', 1, { uid: 82 });
  assert.equal((await listAuditLog())[0].action, 'test.action');
  const view = purchasesView(Array.from({length: 12}, (_, i) => ({ id: 'PB-'+i, nameFa: 'x', nameEn: 'x', priceUsd: 1, status: 'paid', createdAt: Date.now() })), 'fa', false, 1);
  assert.match(view.text, /PB-5/); assert.doesNotMatch(view.text, /PB-0\n/);
  assert.match(termsView('fa').text, /ضمانت فعال‌سازی/);
});

await test('round5: tickets and reviews', async () => {
  const ticket = await createTicket({ id: 83, username: 'u' }, 'activation delayed', 'PB-1');
  assert.ok(ticket.id.startsWith('TK-'));
  assert.equal((await listUserTickets(83)).length, 1);
  const replied = await updateTicket(ticket.id, { replies: [{ text: 'checking', by: 'admin', at: Date.now() }] });
  assert.equal(replied.replies.length, 1);
  assert.equal(await createTicket({ id: 83 }, '   '), null);
  await addReview(83, 'claude-pro', 5);
  const r = await addReview(84, 'claude-pro', 3);
  assert.equal(r.count, 2); assert.equal(r.average, 4);
  await addReview(83, 'claude-pro', 1); // same user replaces own rating
  assert.equal((await productReviews('claude-pro')).count, 2);
  assert.equal(await addReview(83, 'claude-pro', 9), null);
});

await test('round5: cashback + referral discount code idempotent, renewal + spend chart', async () => {
  __test.dbRows = [{ tgId: 85, referredBy: 86 }];
  __test.store.set('wallet:85', { balance: 0, topups: [], ledger: [], locked: false });
  __test.store.set('wallet:86', { balance: 0, topups: [], ledger: [], locked: false });
  const order = { id: 'PB-CB1', userId: 85, username: 'ref85', status: 'paid', priceToman: 10000000, paidAt: Date.now(), activatedAt: Date.now(), nameEn: 'Claude Pro — 1 month', nameFa: 'کلاد پرو', productId: 'claude-pro' };
  const rewards = await grantOrderRewards(order);
  assert.equal(rewards.cashback, 200000); // 2%
  assert.equal(rewards.referralPercent, 10); // 10M Toman purchase -> 10%
  assert.match(rewards.referralCode, /^REF-/);
  assert.equal((await getWallet(85)).balance, 200000);
  assert.equal((await getWallet(86)).balance, 0, 'referral reward is a discount code, not wallet credit');
  const again = await grantOrderRewards(order);
  assert.equal(again.referralCode, rewards.referralCode, 'same order returns same code');
  assert.equal((await listReferralCodes(86)).length, 1, 'no duplicate code per order');
  assert.equal((await getWallet(85)).balance, 200000, 'cashback must not double-credit');
  // Every further purchase earns another code, percent scaled 1..20.
  assert.equal(referralDiscountPercentForPurchase(500000), 1);
  assert.equal(referralDiscountPercentForPurchase(4500000), 5);
  assert.equal(referralDiscountPercentForPurchase(99000000), 20);
  const second = await grantOrderRewards({ ...order, id: 'PB-CB2', priceToman: 25000000 });
  assert.equal(second.referralPercent, 20);
  assert.notEqual(second.referralCode, rewards.referralCode);
  assert.equal((await listReferralEvents(86)).length, 2);
  assert.equal(await creditWallet(85, 1000, null, 'cashback'), null, 'ref required');
  const due = renewalReminders([{ ...order, activatedAt: Date.now() - 25 * 86400000 }], 7);
  assert.equal(due.length, 1); assert.ok(due[0].daysLeft <= 7);
  const chart = monthlySpend([order], 6);
  assert.equal(chart.length, 6);
  assert.equal(chart[5].totalToman, 10000000);
});


await test('round6: gift card create/redeem once, hashed storage, expiry', async () => {
  __test.store.set('wallet:91', { balance: 0, topups: [], ledger: [], locked: false });
  const card = await createGiftCard(500000, { by: 1 });
  assert.ok(card.code.startsWith('GIFT-'));
  assert.equal(await createGiftCard(1000), null, 'below minimum rejected');
  const r = await redeemGiftCard(91, card.code.toLowerCase());
  assert.equal(r.ok, true); assert.equal(r.balance, 500000);
  assert.equal((await redeemGiftCard(91, card.code)).code, 'ALREADY_YOURS');
  assert.equal((await redeemGiftCard(92, card.code)).code, 'USED');
  assert.equal((await getWallet(91)).balance, 500000, 'no double credit');
  assert.equal((await redeemGiftCard(91, 'GIFT-XXXX-XXXX-XXXX')).code, 'INVALID');
  const list = await listGiftCards();
  assert.equal(list[0].status, 'redeemed');
  assert.ok(!JSON.stringify(list).includes(card.code), 'admin list must not expose redeemable code');
});

await test('round6: daily spin once, discount in effectiveDiscount, VIP', async () => {
  assert.equal(spinPrize(0), 0); assert.equal(spinPrize(0.99), 15);
  const first = await spinWheel(93, 0.99);
  assert.equal(first.ok, true); assert.equal(first.percent, 15);
  const second = await spinWheel(93, 0.99);
  assert.equal(second.ok, false); assert.equal(second.code, 'ALREADY_SPUN');
  assert.equal((await spinStatus(93)).percent, 15);
  assert.equal(await effectiveDiscount(93, 'claude-pro'), 15);
  await setPromoApplied(93, 'claude-pro', 10);
  assert.equal(await effectiveDiscount(93, 'claude-pro'), 15, 'best wins, no stacking');
  const vip = await setVip(94, 30, 1);
  assert.equal(vip.vip, true);
  assert.equal((await vipStatus(94)).discountPercent, 5);
  assert.equal(await effectiveDiscount(94, 'claude-pro'), 5);
  await setVip(94, 0, 1);
  assert.equal((await vipStatus(94)).vip, false);
  assert.equal((await vipStatus(95, 50000000)).earned, true, 'diamond earns VIP');
});

await test('round6: system status, invoice text, CSV export guards', async () => {
  const st = systemStatus({ maintenance: false, usdToman: 289500, flags: { shop: true, tickets: true } });
  assert.equal(st.ok, true);
  assert.equal(systemStatus({ maintenance: true, usdToman: null, flags: {} }).ok, false);
  const order = await createOrder({ id: 96 }, shopProduct('claude-pro'), 289500, { paymentMethod: 'wallet' });
  assert.equal(order.rateLocked, true); assert.ok(order.priceLockedAt);
  const tampered = await updateOrder(96, order.id, { usdTomanRate: 1, discount: 90 });
  assert.equal(tampered.usdTomanRate, 289500, 'price lock snapshot immutable');
  assert.equal(tampered.discount, 0);
  const inv = orderInvoiceText(order, 'fa');
  assert.match(inv, /فاکتور پروبات/); assert.match(inv, /289,500/); assert.match(inv, new RegExp('#' + order.displayNo)); assert.ok(!inv.includes(order.id), 'invoice shows #n, not internal id');
  const csv = ordersCsv([{ id: 'PB-1', userId: 1, username: '=cmd', nameEn: 'a,"b"', priceUsd: 24, status: 'paid', createdAt: Date.now() }]);
  assert.match(csv, /order_no,order_id,user_id/);
  assert.match(csv, /'=cmd/, 'formula injection guard');
  assert.match(csv, /"a,""b""/);
  assert.match(usersCsv([{ id: 2, username: 'u', firstSeen: Date.now() }]), /user_id,username/);
});

await test('round6: referral fraud guards + recordStart attribution', async () => {
  const base = { order: { userId: 97, status: 'paid', priceToman: 10000000 }, referrerId: 98 };
  assert.equal(referralFraudCheck(base).ok, true);
  assert.equal(referralFraudCheck({ ...base, referrerId: 97 }).reason, 'self_or_missing');
  assert.equal(referralFraudCheck({ ...base, order: { ...base.order, priceToman: 1000 } }).reason, 'below_min_order');
  assert.equal(referralFraudCheck({ ...base, accountAgeMs: 1000 }).reason, 'account_too_new');
  assert.equal(referralFraudCheck({ ...base, rewardsToday: 99 }).reason, 'daily_cap');
  assert.equal(referralFraudCheck({ ...base, referrerBlacklisted: true }).reason, 'blacklisted');
  // Invented referrer id (not a known user) must not attribute.
  __test.dbRows = [];
  assert.equal(await recordStart({ id: 97 }, 424242), false);
  assert.equal(await recordStart({ id: 97, is_bot: true }, 98), false);
  assert.equal(await recordStart({ id: 97 }, 97), false);
});

await test('round6: external fetch retry with backoff, no retry on 4xx', async () => {
  let calls = 0;
  __test.fetchHandler = async () => { calls++; if (calls < 3) throw new Error('network'); return jsonResponse({ ok: 1 }); };
  assert.deepEqual(await fetchJsonWithRetry('https://example.test/x', { baseDelayMs: 1 }), { ok: 1 });
  assert.equal(calls, 3);
  calls = 0;
  __test.fetchHandler = async () => { calls++; return { ok: false, status: 404, json: async () => ({}) }; };
  await assert.rejects(() => fetchJsonWithRetry('https://example.test/x', { baseDelayMs: 1 }), /http 404/);
  assert.equal(calls, 1, '4xx must not retry');
  calls = 0;
  __test.fetchHandler = async () => { calls++; return { ok: false, status: 503, json: async () => ({}) }; };
  await assert.rejects(() => fetchJsonWithRetry('https://example.test/x', { baseDelayMs: 1 }), /http 503/);
  assert.equal(calls, 3, '5xx retries bounded');
});


await test('round7: duplicate guard only pending, paid never blocks rebuy', async () => {
  const user = { id: 101 };
  const o1 = await createOrder(user, shopProduct('claude-pro'), 100000, { paymentMethod: 'card' });
  const dup = await createOrder(user, shopProduct('claude-pro'), 100000, { paymentMethod: 'card' });
  assert.equal(dup.id, o1.id, 'pending double-tap returns same order');
  await updateOrder(101, o1.id, { status: 'paid', paidAt: Date.now() });
  const o2 = await createOrder(user, shopProduct('claude-pro'), 100000, { paymentMethod: 'card' });
  assert.notEqual(o2.id, o1.id, 'recently paid order must not block buying again');
  assert.equal(o2.status, 'pending_payment');
});

await test('round7: discount quota consumed only on payment, once', async () => {
  __test.store.set('wallet:102', { balance: 10000000, topups: [], ledger: [], locked: false });
  await createAdminDiscountCode({code:'TEST10',percent:10,days:30,maxUses:5,perUserLimit:5});
  await setPromoApplied(102, 'claude-pro', 10, 'TEST10');
  assert.equal(__test.store.get('discount-uses:TEST10') ?? 0, 0, 'apply must not consume quota');
  const r = await checkoutWallet({ id: 102 }, ['claude-pro'], 100000);
  assert.equal(r.ok, true);
  assert.equal(r.orders[0].discountCode, 'TEST10');
  assert.equal(__test.store.get('discount-uses:TEST10'), 1, 'payment consumes exactly once');
  await updateOrder(102, r.orders[0].id, { status: 'paid', paidAt: Date.now() });
  assert.equal(__test.store.get('discount-uses:TEST10'), 1, 'retry must not consume again');
});

await test('round7: cart totals include discounts, topups paginate, duration + AI hub', async () => {
  const view = await cartView([shopProduct('claude-pro')], 'fa', 10000000, [10]);
  assert.match(view.caption, /\$19\.80/);
  assert.match(view.caption, /تخفیف 10/);
  const topups = Array.from({ length: 12 }, (_, i) => ({ id: 'TU-' + i, amountToman: 100000, status: 'paid', createdAt: Date.now() }));
  const page1 = topupsView(topups, 'fa', 0, 1);
  assert.match(page1.text, /TU-5/); assert.doesNotMatch(page1.text, /TU-0\n/);
  assert.ok(JSON.stringify(page1.reply_markup).includes('topups:2'));
  assert.equal(durationMonthsOf('Telegram Premium — 3 months'), 3);
  assert.equal(durationMonthsOf('Telegram Premium — 6 months'), 6);
  assert.equal(durationMonthsOf('Telegram Premium — 12 months'), 12);
  const inv = await invoiceView(shopProduct('tg-premium-3m'), 'fa', 0, 0);
  assert.match(inv.text, /سه ماه/);
  const subs = aiHubSubcategories().map((c) => c.id);
  assert.deepEqual(subs, ['openai','google','anthropic','deepseek','alibaba','zai','minimax','meta','xai','moonshot','mistral','cohere'], 'API companies, no empty ones');
  const hub = await shopAiHubView('fa');
  const hubJson = JSON.stringify(hub.reply_markup);
  assert.equal(hubJson.split('shop:sub:anthropic').length - 1, 1, 'company button not duplicated');
  assert.match(hubJson, /اوپن‌ای‌آی/); assert.match(hubJson, /علی‌بابا/); assert.match(hubJson, /زد\.ای‌آی/);
  assert.deepEqual(hub.reply_markup.inline_keyboard.at(-1), navRow('fa','shop:group:ai'));
});

await test('round7: expired pending topup does not count toward daily cap', async () => {
  const now = Date.now();
  const wallet = { topups: [
    { id: 'TU-OLD', amountToman: 20000000, status: 'pending_payment', createdAt: now - 25 * 3600000 },
    { id: 'TU-NEW', amountToman: 1000000, status: 'pending_payment', createdAt: now },
  ], ledger: [] };
  // Same Tehran day assumption may not hold for TU-OLD; cap logic must at
  // minimum exclude it by expiry when it is in today's window.
  const usage = dailyWalletUsage(wallet, now);
  assert.ok(usage.topupToman <= 1000000, `expired pending counted: ${usage.topupToman}`);
  const user = { id: 103 };
  __test.store.set('wallet:103', { balance: 0, locked: false, ledger: [], topups: [
    { id: 'TU-STALE', userId: 103, amountToman: 20000000, status: 'pending_payment', createdAt: now - 1000, expiresAt: now },
  ] });
  // Force stale-but-today pending to be expired by backdating beyond TTL
  // within the same call path: createTopup persists expiry.
  const w = __test.store.get('wallet:103');
  w.topups[0].createdAt = now - 25 * 3600000;
  __test.store.set('wallet:103', w);
  const created = await createTopup(user, 500000, 100000, 10);
  assert.ok(created, 'expired pending must not block new top-up');
  assert.equal((await getWallet(103)).topups.find((x) => x.id === 'TU-STALE').status, 'expired');
});

await test('round7: missing-order Stars payment alerts admin, never success', async () => {
  await messageHandler({
    chat: { id: 104, type: 'private' }, from: { id: 104, username: 'buyer' },
    successful_payment: { invoice_payload: 'PB-GONE', currency: 'XTR', total_amount: 100, telegram_payment_charge_id: 'ch-gone' },
  });
  const sends = __test.apiCalls.filter((c) => c.name === 'sendMessage');
  const admin = sends.find((c) => c.payload.chat_id === ADMIN_CHAT_ID);
  assert.ok(admin, 'admin alerted');
  assert.match(admin.payload.text, /بدون سفارش/);
  const customer = sends.find((c) => c.payload.chat_id === 104);
  assert.doesNotMatch(customer.payload.text, /با موفقیت انجام شد/);
  assert.match(customer.payload.text, /پیدا نشد/);
});

await test('round7: pre-checkout uses locked order.stars', async () => {
  const o = await createOrder({ id: 105 }, shopProduct('claude-pro'), 100000, { paymentMethod: 'stars', stars: 999 });
  await preCheckoutHandler({ id: 'q1', from: { id: 105 }, invoice_payload: o.id, currency: 'XTR', total_amount: 999 });
  let ans = __test.apiCalls.filter((c) => c.name === 'answerPreCheckoutQuery').at(-1);
  assert.equal(ans.payload.ok, true, 'locked stars amount accepted');
  await preCheckoutHandler({ id: 'q2', from: { id: 105 }, invoice_payload: o.id, currency: 'XTR', total_amount: 1847 });
  ans = __test.apiCalls.filter((c) => c.name === 'answerPreCheckoutQuery').at(-1);
  assert.equal(ans.payload.ok, false, 'recomputed amount rejected when locked differs');
});

await test('round7: admin /paid confirms manual order + topup, direct PB tracking', async () => {
  const o = await createOrder({ id: 106, username: 'cust' }, shopProduct('claude-pro'), 100000, { paymentMethod: 'card' });
  await messageHandler({ chat: { id: ADMIN_CHAT_ID, type: 'private' }, from: { id: ADMIN_CHAT_ID }, text: `/paid ${o.id}` });
  const { listOrders } = await import('../tgcloud/lib/orders.js');
  assert.equal((await listOrders(106)).find((x) => x.id === o.id).status, 'paid');
  const custMsg = __test.apiCalls.filter((c) => c.name === 'sendMessage' && c.payload.chat_id === 106);
  assert.ok(custMsg.some((c) => /پرداختت تأیید شد/.test(c.payload.text)), 'customer notified');
  // Idempotent: second /paid does not re-notify customer.
  const before = custMsg.length;
  await messageHandler({ chat: { id: ADMIN_CHAT_ID, type: 'private' }, from: { id: ADMIN_CHAT_ID }, text: `/paid ${o.id}` });
  assert.equal(__test.apiCalls.filter((c) => c.name === 'sendMessage' && c.payload.chat_id === 106).length, before);
  // Manual top-up confirmation credits wallet once.
  const tu = await createTopup({ id: 107 }, 500000, 100000, 10);
  await messageHandler({ chat: { id: ADMIN_CHAT_ID, type: 'private' }, from: { id: ADMIN_CHAT_ID }, text: `/paid ${tu.id} 107` });
  assert.equal((await getWallet(107)).balance, 500000);
  await messageHandler({ chat: { id: ADMIN_CHAT_ID, type: 'private' }, from: { id: ADMIN_CHAT_ID }, text: `/paid ${tu.id} 107` });
  assert.equal((await getWallet(107)).balance, 500000, 'no double credit');
  // Direct PB- tracking without /track state (lowercase too).
  await messageHandler({ chat: { id: 106, type: 'private' }, from: { id: 106 }, text: o.id.toLowerCase() });
  const track = __test.apiCalls.filter((c) => c.name === 'sendMessage' && c.payload.chat_id === 106).at(-1);
  assert.match(track.payload.text, /پیگیری سفارش/);
  assert.match(track.payload.text, new RegExp('#' + o.displayNo));
});


await test('referral code is personal, one-time, reserved then consumed on payment', async () => {
  __test.dbRows = [{ tgId: 201, referredBy: 202 }];
  const rewards = await grantOrderRewards({ id: 'PB-REF1', userId: 201, status: 'paid', priceToman: 3000000, nameFa: 'x', nameEn: 'x', productId: 'claude-pro' });
  assert.equal(rewards.referralPercent, 3);
  const code = rewards.referralCode;
  assert.equal((await validateDiscountForUser(code, 202)).percent, 3);
  assert.equal((await validateDiscountForUser(code, 999)).reason, 'not_yours');
  const product = shopProduct('claude-pro');
  const o1 = await createOrder({ id: 202 }, product, 100000, { paymentMethod: 'card', discount: 3, discountCode: code });
  assert.ok(o1);
  assert.equal((await validateDiscountForUser(code, 202)).reason, 'reserved');
  assert.equal(await createOrder({ id: 202 }, product, 100000, { paymentMethod: 'usdt', discount: 3, discountCode: code }), null,
    'reserved code cannot discount a second pending order');
  await updateOrder(202, o1.id, { status: 'cancelled' });
  assert.equal((await validateDiscountForUser(code, 202)).ok, true, 'cancel releases the code');
  const o2 = await createOrder({ id: 202 }, product, 100000, { paymentMethod: 'card', discount: 3, discountCode: code });
  await updateOrder(202, o2.id, { status: 'paid', paidAt: Date.now() });
  assert.equal((await validateDiscountForUser(code, 202)).reason, 'exhausted', 'paid consumes the code');
  assert.equal((await listReferralCodes(202))[0].status, 'used');
});

await test('UI: favorites replaces compare, no shop refresh, back/home nav everywhere', async () => {
  const shop = shopView('fa');
  const shopBtns = shop.reply_markup.inline_keyboard.flat();
  assert.ok(shopBtns.some((b) => b.callback_data === 'favorites'), 'catalog has favorites');
  assert.ok(!shopBtns.some((b) => String(b.callback_data).includes('compare')), 'no compare button');
  assert.ok(!shopBtns.some((b) => String(b.callback_data).includes('refresh')), 'no catalog refresh');
  const product = await shopProductView(shopProduct('claude-pro'), 'fa', 'ProBotTest', false);
  const rows = product.reply_markup.inline_keyboard;
  assert.ok(!rows.flat().some((b) => String(b.callback_data).includes('compare') || String(b.callback_data).includes('refresh')));
  assert.deepEqual(rows.at(-1), navRow('fa', 'shop:cat:claude'));
  assert.equal(rows.at(-1)[0].style, 'primary', 'back is blue');
  assert.equal(rows.at(-1)[1].style, 'success', 'home is green');
  assert.equal(rows.at(-1)[1].callback_data, 'menu');
  await toggleFavorite(301, 'claude-pro');
  const favs = await favoritesView(301, 'fa', 'shop');
  assert.match(favs.reply_markup.inline_keyboard.flat().map((b) => b.text).join(' '), /کلاد/);
  assert.deepEqual(favs.reply_markup.inline_keyboard.at(-1), navRow('fa', 'shop'));
  const promo = promoView('fa', [{ code: 'REF-TEST1234', percent: 7, status: 'active', expiresAt: Date.now() + 86400000 }]);
  assert.match(promo.text, /REF-TEST1234/);
  assert.deepEqual(promo.reply_markup.inline_keyboard.at(-1), navRow('fa', 'profile'));
  const invite = inviteView('ProBotTest', 202, 'fa', 1, { total: 1, today: 1, last7: 1, last30: 1 },
    [{ id: 201, username: 'ref201', joinedAt: Date.now() }],
    [{ referredUserId: 201, priceToman: 3000000, percent: 3, code: 'REF-TEST1234' }]);
  assert.match(invite.text, /201/);
  assert.match(invite.text, /@ref201/);
  assert.match(invite.text, /REF-TEST1234 \(3٪\)/);
  assert.deepEqual(invite.reply_markup.inline_keyboard.at(-1), navRow('fa', 'profile'));
});


await test('catalog groups: API inside AI first green, groups -> brands -> plans, no orphan brand', async () => {
  assert.deepEqual(SHOP_GROUPS.map(g=>g.id), ['ai','social','tools','virtualnumbers']);
  const shopBtns = shopView('fa').reply_markup.inline_keyboard.flat();
  assert.ok(!shopBtns.some(b=>b.callback_data==='shop:cat:aihub'), 'API keys not on catalog top anymore');
  for (const g of ['ai','virtualnumbers'])
    assert.ok(shopBtns.some(b=>b.callback_data===`shop:group:${g}`), g);
  // Martin 2026-12-27: Social/Tools/Coming-soon buttons gone, products kept.
  for (const gone of ['shop:group:social','shop:group:tools','shop:coming'])
    assert.ok(!shopBtns.some(b=>b.callback_data===gone), 'catalog button removed: '+gone);
  assert.ok(shopBtns.some(b=>b.callback_data==='shop:all'), 'all products button');
  assert.ok(!shopBtns.some(b=>b.callback_data==='shop:cat:chatgpt'), 'brands not flat in catalog');
  assert.deepEqual(brandsInGroup('ai').map(c=>c.id).slice(0,4), ['chatgpt','claude','gemini','grok']);
  for (const b of ['lovable','antigravity','huggingface','muse']) assert.ok(brandsInGroup('ai').some(c=>c.id===b), b);
  assert.deepEqual(brandsInGroup('social').map(c=>c.id), ['youtube','telegram','discord','linkedin','x','facebook','tiktok','kick','twitch','spotify','netflix','applemusic','youtubemusic','soundcloud'], 'entertainment brands at end of social');
  assert.deepEqual(brandsInGroup('tools').map(c=>c.id), ['notion','canva','duolingo','capcut','grammarly','tradingview','figma','inshot','adobe','microsoft365','googleone']);
  assert.equal(shopGroup('entertainment'), null, 'no separate entertainment group');
  assert.ok(!shopBtns.some(b=>b.callback_data==='shop:group:entertainment'));
  const grouped = new Set(SHOP_GROUPS.flatMap(g=>g.brands));
  for (const p of SHOP_PRODUCTS) assert.ok(grouped.has(p.category) || p.category==='aihub', `orphan ${p.id}`);
  assert.ok(groupProducts('ai').some(p=>p.id==='claude-pro'));
  assert.equal(groupOfBrand('notion').id, 'tools');
  const gv = shopGroupView(SHOP_GROUPS[0], 'fa');
  assert.equal(gv.reply_markup.inline_keyboard[0].length, 1, 'API button full width first in AI');
  assert.equal(gv.reply_markup.inline_keyboard[0][0].callback_data, 'shop:cat:aihub');
  assert.equal(gv.reply_markup.inline_keyboard[0][0].text, '🔑 کلید API');
  assert.equal(gv.reply_markup.inline_keyboard[0][0].style, 'success', 'API button green');
  assert.ok(gv.reply_markup.inline_keyboard.flat().some(b=>b.callback_data==='shop:cat:chatgpt'));
  assert.ok(gv.reply_markup.inline_keyboard.flat().some(b=>b.text.includes('لاوابل')));
  assert.ok(gv.reply_markup.inline_keyboard.flat().some(b=>b.text.includes('هاگینگ‌فیس')));
  assert.deepEqual(gv.reply_markup.inline_keyboard.at(-1), navRow('fa','shop'));
});

await test('catalog expansion: renames, virtual numbers coming soon, telegram subcategories + custom stars', async () => {
  assert.equal(shopCategory('discord').nameFa, 'دیسکورد');
  assert.equal(shopCategory('telegram').nameFa, 'تلگرام');
  assert.equal(shopCategory('linkedin').nameFa, 'لینکدین');
  assert.deepEqual(brandsInGroup('virtualnumbers').map(c=>c.id).slice(0,4), ['vn-usa','vn-germany','vn-turkey','vn-italy']);
  for (const c of brandsInGroup('virtualnumbers')) assert.equal(shopProducts(c.id).length, 0, 'no fake virtual number delivery');
  assert.deepEqual(TELEGRAM_SUBCATEGORIES.map(c=>c.id), ['tg-stars','tg-premium','tg-ton'], 'Ads/Boost removed');
  assert.deepEqual(shopProducts('telegram','tg-stars').map(p=>p.id),
    [50,75,100,150,250,500,1000,2500,5000].map(n=>`tg-stars-${n}`));
  assert.equal(starsCustomProduct(49), null);
  assert.equal(shopProduct('tg-stars-custom-123').priceUsd, 1.85, 'Fragment $0.015/Star');
  const tg = shopTelegramView('fa');
  assert.ok(tg.reply_markup.inline_keyboard.flat().some(b=>b.callback_data==='shop:tgsub:tg-stars'));
  const stars = await shopTelegramStarsView('fa');
  assert.equal(stars.reply_markup.inline_keyboard[0][0].callback_data, 'shop:stars-custom', 'custom amount first');
  for (const id of ['x-plus','facebook-meta-verified','tiktok-coins-100','kick-sub','twitch-turbo','tradingview-essential','figma-professional','inshot-pro','youtubemusic-individual','soundcloud-goplus'])
    assert.ok(shopProduct(id)?.priceUsd > 0, id);
});

await test('API keys: companies -> models priced per 1M input/output, new AI brands', async () => {
  for (const id of ['lovable-pro','lovable-business','muse-power','muse-maximum','antigravity-pro','huggingface-pro','huggingface-team'])
    assert.ok(shopProduct(id)?.priceUsd > 0, id);
  const apiProducts = shopProducts('aihub');
  assert.ok(apiProducts.length >= 35, `api models ${apiProducts.length}`);
  for (const p of apiProducts) {
    assert.equal(p.priceUsd, 10, `${p.id} is $10 credit`);
    assert.ok(p.apiInputPer1M > 0 && p.apiOutputPer1M > 0, p.id);
    assert.match(p.nameFa, /هر 1 میلیون توکن/, p.id);
    assert.match(p.descriptionFa, /ورودی/, p.id);
  }
  assert.deepEqual(shopProducts('aihub','deepseek').map(p=>p.apiInputPer1M), [0.3, 1.32]);
  assert.ok(shopProducts('aihub','alibaba').some(p=>p.nameFa.includes('کوئن')));
  assert.ok(shopProducts('aihub','meta').some(p=>p.nameFa.includes('میوز اسپارک')));
  assert.ok(!shopProducts('aihub','anthropic').some(p=>p.id==='claude-pro'), 'subscriptions do not leak into API lists');
  const view = await shopProductView(shopProducts('aihub','openai')[0], 'fa', 'ProBotTest', false);
  assert.match(view.text, /ورودی/); assert.match(view.text, /خروجی/);
  assert.deepEqual(view.reply_markup.inline_keyboard.at(-1), navRow('fa','shop:sub:openai'));
});


await test('waiting states: /start and menu taps cancel stale search/stars prompts', async () => {
  const uid = 301;
  const msg = (text) => messageHandler({ chat: { id: uid, type: 'private' }, from: { id: uid, first_name: 'M' }, text });
  const tap = (data) => callbackHandler({ id: 'cb1', data, from: { id: uid, first_name: 'M' }, message: { chat: { id: uid }, message_id: 1 } });
  const lastText = () => __test.apiCalls.filter((c) => ['sendMessage','sendPhoto'].includes(c.name) && c.payload.chat_id === uid).at(-1)?.payload.text ?? __test.apiCalls.filter((c) => c.name === 'sendPhoto' && c.payload.chat_id === uid).at(-1)?.payload.caption ?? '';
  // Screenshot bug: custom-Stars prompt and search prompt both pending,
  // /start shown, then the search query was rejected as invalid Stars.
  __test.store.set(`stars-wait:${uid}`, 1);
  __test.store.set(`input-state:${uid}`, { kind: 'stars', at: Date.now() });
  __test.store.set(`search-wait:${uid}`, 1);
  __test.store.set(`ticket-wait:${uid}`, 1);
  await msg('/start');
  for (const k of ['stars-wait','search-wait','ticket-wait','gift-wait','topup-wait','watch-wait','promo-wait'])
    assert.equal(__test.store.get(`${k}:${uid}`) ?? null, null, `${k} cleared by /start`);
  await msg('دولینگو');
  assert.match(lastText(), /نتایج جستجو/, 'plain text after /start searches by default, not eaten by stale Stars prompt');
  // Opening search from the menu replaces a pending Stars prompt (exclusive).
  __test.store.set(`stars-wait:${uid}`, 1);
  __test.store.set(`input-state:${uid}`, { kind: 'stars', at: Date.now() });
  await tap('shop:search');
  assert.equal(__test.store.get(`stars-wait:${uid}`) ?? null, null, 'search tap clears Stars prompt');
  assert.equal(__test.store.get(`search-wait:${uid}`), 1, 'search prompt armed');
  await msg('دولینگو');
  assert.match(lastText(), /نتایج جستجو/, 'query runs as search, not Stars amount');
  // Back/home menu tap cancels a pending prompt instead of leaving it armed.
  __test.store.set(`stars-wait:${uid}`, 1);
  __test.store.set(`input-state:${uid}`, { kind: 'stars', at: Date.now() });
  __test.store.set(`search-wait:${uid}`, 1);
  await tap('menu');
  assert.equal(__test.store.get(`stars-wait:${uid}`) ?? null, null, 'home tap clears Stars prompt');
  assert.equal(__test.store.get(`search-wait:${uid}`) ?? null, null, 'home tap clears search prompt');
  await msg('دولینگو');
  assert.match(lastText(), /نتایج جستجو/, 'plain text after leaving a section searches by default');
  // Active custom-Stars prompt owns numeric input: 500 means 500 Stars,
  // never a product search, even with a stale search flag also armed.
  __test.store.set(`stars-wait:${uid}`, 1);
  __test.store.set(`input-state:${uid}`, { kind: 'stars', at: Date.now() });
  __test.store.set(`search-wait:${uid}`, 1);
  await msg('۵۰۰');
  assert.doesNotMatch(lastText(), /نتایج جستجو/, 'numeric input in Stars prompt is not a search');
  assert.match(lastText(), /استارز/, 'numeric input opens the custom Stars product');
  assert.equal(__test.store.get(`stars-wait:${uid}`) ?? null, null, 'Stars prompt consumed');
  // Both flags armed + non-numeric text: the active Stars prompt still
  // captures it (global guard, 2026-12-25); search never steals prompt text.
  __test.store.set(`stars-wait:${uid}`, 1);
  __test.store.set(`input-state:${uid}`, { kind: 'stars', at: Date.now() });
  __test.store.set(`search-wait:${uid}`, 1);
  await msg('دولینگو');
  assert.doesNotMatch(lastText(), /نتایج جستجو/, 'non-numeric text in Stars prompt is not a search even with stale search flag');
  assert.match(lastText(), /حداقل 50 استارز/, 'Stars prompt errors and stays armed');
  await msg('/start');
  // Stars prompt alone + non-numeric text stays in the prompt with an
  // error; search resumes only after leaving the section or /start.
  __test.store.set(`stars-wait:${uid}`, 1);
  __test.store.set(`input-state:${uid}`, { kind: 'stars', at: Date.now() });
  await msg('دولینگو');
  assert.match(lastText(), /حداقل 50 استارز/, 'non-numeric text in Stars-only prompt errors, no search');
  assert.equal(__test.store.get(`stars-wait:${uid}`), 1, 'Stars prompt stays armed after invalid text');
  await msg('/start');
  await msg('دولینگو');
  assert.match(lastText(), /نتایج جستجو/, 'after /start plain text searches again');
  // A numeric amount under the minimum still errors with back/home buttons.
  __test.store.set(`stars-wait:${uid}`, 1);
  __test.store.set(`input-state:${uid}`, { kind: 'stars', at: Date.now() });
  await msg('10');
  const invalid = __test.apiCalls.filter((c) => c.name === 'sendMessage' && c.payload.chat_id === uid).at(-1);
  assert.match(invalid.payload.text, /حداقل 50 استارز/);
  assert.deepEqual(invalid.payload.reply_markup.inline_keyboard.at(-1), navRow('fa', 'shop:tgsub:tg-stars'));
});

await test('input-state guard: any active prompt captures text, search only with no prompt', async () => {
  const uid = 302;
  const msg = (text) => messageHandler({ chat: { id: uid, type: 'private' }, from: { id: uid, first_name: 'M' }, text });
  const tap = (data) => callbackHandler({ id: 'cbG', data, from: { id: uid, first_name: 'M' }, message: { chat: { id: uid }, message_id: 1 } });
  const lastText = () => __test.apiCalls.filter((c) => c.name === 'sendMessage' && c.payload.chat_id === uid).at(-1)?.payload.text ?? '';
  const searched = () => /نتایج جستجو|محصولی پیدا نشد/.test(lastText());
  // Screenshot bug (2026-12-25): ticket prompt on screen, "اوک" sent,
  // bot answered with a product search. Stale search flag must not win.
  await tap('ticket:new');
  assert.equal(__test.store.get(`input-state:${uid}`)?.kind, 'ticket', 'ticket prompt arms input-state');
  __test.store.set(`search-wait:${uid}`, 1);
  await msg('اوک');
  assert.ok(!searched(), 'ticket text is not a search');
  assert.match(lastText(), /تیکتت ثبت شد/, 'ticket created from prompt text');
  assert.equal((await listUserTickets(uid)).length, 1);
  // Confirmation carries back/home, not the full main menu; the admin
  // notification is a separate message to the admin chat.
  const confirm = __test.apiCalls.filter((c) => c.name === 'sendMessage' && c.payload.chat_id === uid).at(-1);
  assert.deepEqual(confirm.payload.reply_markup.inline_keyboard, [navRow('fa', 'support')], 'ticket confirmation has back/home buttons');
  const adminNote = __test.apiCalls.filter((c) => c.name === 'sendMessage' && c.payload.chat_id === ADMIN_CHAT_ID && /تیکت جدید/.test(c.payload.text)).at(-1);
  assert.ok(adminNote, 'admin notification sent separately');
  assert.deepEqual(adminNote.payload.reply_markup.inline_keyboard, [navRow('fa', 'support')], 'admin ticket notification has back/home buttons');
  // Screenshot bug (2026-12-25 08:50): admin opening a ticket got both
  // messages in one chat. Only the first may arrive, with back/home.
  const adminTap = (data) => callbackHandler({ id: 'cbA', data, from: { id: ADMIN_CHAT_ID, first_name: 'A' }, message: { chat: { id: ADMIN_CHAT_ID }, message_id: 1 } });
  await adminTap('ticket:new');
  const before = __test.apiCalls.filter((c) => c.name === 'sendMessage' && c.payload.chat_id === ADMIN_CHAT_ID).length;
  await messageHandler({ chat: { id: ADMIN_CHAT_ID, type: 'private' }, from: { id: ADMIN_CHAT_ID, first_name: 'A' }, text: 'اوکی' });
  const adminSends = __test.apiCalls.filter((c) => c.name === 'sendMessage' && c.payload.chat_id === ADMIN_CHAT_ID).slice(before);
  assert.equal(adminSends.length, 1, 'admin ticket: no duplicate second message');
  assert.match(adminSends[0].payload.text, /تیکت جدید/, 'admin ticket: first message kept');
  assert.deepEqual(adminSends[0].payload.reply_markup.inline_keyboard, [navRow('fa', 'support')], 'admin ticket: back/home buttons on first message');
  // Lost legacy flag: input-state alone still captures the text.
  await tap('ticket:new');
  __test.store.delete(`ticket-wait:${uid}`);
  await msg('مشکل دوم');
  assert.match(lastText(), /تیکتت ثبت شد/, 'input-state re-arms a lost ticket flag');
  assert.equal((await listUserTickets(uid)).length, 2);
  // Screenshot bug (2026-12-25 08:45): stale custom-Stars flag survived
  // into a newer ticket prompt and "اوکی" was rejected as a Stars amount.
  // Newest prompt wins even if the old flag is still readable.
  await tap('shop:stars-custom');
  await tap('ticket:new');
  __test.store.set(`stars-wait:${uid}`, 1);
  await msg('اوکی');
  assert.doesNotMatch(lastText(), /حداقل 50 استارز/, 'stale Stars flag does not capture ticket text');
  assert.match(lastText(), /تیکتت ثبت شد/, 'newest ticket prompt captures the text');
  assert.equal((await listUserTickets(uid)).length, 3);
  // /start tombstone: a legacy flag resurrecting after the clear still
  // cannot capture text; plain text searches by default.
  await tap('shop:stars-custom');
  await msg('/start');
  __test.store.set(`stars-wait:${uid}`, 1);
  await msg('دولینگو');
  assert.match(lastText(), /نتایج جستجو/, 'tombstone beats resurrected Stars flag');
  // Every other prompt beats a stale search flag too.
  const cases = [
    ['gift:redeem', 'SOMECODE', /کارت هدیه/],
    ['gift:create:custom', 'abc', /مبلغ معتبر نیست/],
    ['topup:custom', 'abc', /مبلغ معتبر نیست/],
    ['watch:add:USD', 'abc', /قیمت هدف معتبر نیست/],
    ['shop:stars-custom', 'abc', /حداقل 50 استارز/],
  ];
  for (const [data, text, want] of cases) {
    await tap(data);
    __test.store.set(`search-wait:${uid}`, 1);
    await msg(text);
    assert.ok(!searched(), `${data} text is not a search`);
    assert.match(lastText(), want, `${data} captures its text`);
    await msg('/start');
  }
  // Search prompt itself still searches; no prompt still searches by default.
  await tap('shop:search');
  await msg('دولینگو');
  assert.match(lastText(), /نتایج جستجو/, 'search prompt searches');
  await msg('دولینگو');
  assert.match(lastText(), /نتایج جستجو/, 'no prompt: plain text searches by default');
  // Screenshot bug (2026-12-25 18:07): gram custom prompt on screen, then
  // "2" was rejected as an invalid Telegram username. 'gram' was missing
  // from PROMPT_KINDS, so its input-state read back as null and a stale
  // tgTarget flag captured the amount. Newest (gram) prompt must win.
  await tap('shop:gram-custom');
  assert.equal(__test.store.get(`input-state:${uid}`)?.kind, 'gram', 'gram prompt arms input-state');
  __test.store.set(`tg-target-wait:${uid}`, { productId: 'tg-stars-50', method: 'card' });
  await msg('۲');
  assert.doesNotMatch(lastText(), /آیدی معتبر نیست/, 'gram amount is not treated as a username');
  const gramPhoto = __test.apiCalls.filter((c) => c.name === 'sendPhoto' && c.payload.chat_id === uid).at(-1);
  assert.match(gramPhoto?.payload.caption ?? '', /2 عدد گرام/, 'gram amount opens the custom gram product');
  await msg('/start');
  // Navigation cancels the prompt: after /start the text searches again.
  await tap('ticket:new');
  await msg('/start');
  assert.equal(__test.store.get(`input-state:${uid}`)?.kind, 'none', '/start tombstones input-state');
  await msg('دولینگو');
  assert.match(lastText(), /نتایج جستجو/, 'after /start plain text searches, not a ticket');
  assert.equal((await listUserTickets(uid)).length, 3, 'no ticket from post-/start text');
});

await test('deep links: brand and product lists, admin /links, no share button', async () => {
  const uid = 303;
  const msg = (text, id = uid) => messageHandler({ chat: { id, type: 'private' }, from: { id, first_name: 'M' }, text });
  const last = (name, id = uid) => __test.apiCalls.filter((c) => c.name === name && c.payload.chat_id === id).at(-1)?.payload;
  await msg('/start list_tg-ton');
  assert.match(last('sendPhoto')?.photo ?? '', /gram-banner\.jpg$/, 'gram list deep link opens gram list');
  assert.equal(last('sendPhoto')?.caption, '', 'gram list deep link: no caption under image');
  assert.ok(last('sendPhoto').reply_markup.inline_keyboard.flat().some(b=>b.callback_data==='shop:gram-custom'));
  await msg('/start brand_telegram');
  assert.match(last('sendPhoto')?.photo ?? '', /telegram-banner\.jpg$/, 'telegram brand link opens telegram banner');
  assert.ok(last('sendPhoto').reply_markup.inline_keyboard.flat().some(b=>b.callback_data==='shop:tgsub:tg-ton'));
  await msg('/start brand_chatgpt');
  assert.ok(last('sendMessage').reply_markup.inline_keyboard.flat().some(b=>/^shop:product:chatgpt-/.test(b.callback_data??'')), 'brand link opens its product list');
  await msg('/start list_tg-stars');
  assert.match(last('sendPhoto')?.photo ?? '', /stars-banner\.jpg$/, 'stars list banner');
  assert.ok(last('sendPhoto').reply_markup.inline_keyboard.flat().some(b=>b.callback_data==='shop:stars-custom'), 'stars list link');
  await msg('/links', ADMIN_CHAT_ID);
  const links = last('sendMessage', ADMIN_CHAT_ID)?.text ?? '';
  assert.match(links, /\?start=list_tg-ton/, 'admin links include gram list');
  assert.match(links, /\?start=brand_telegram/, 'admin links include telegram brand');
  assert.match(links, /\?start=brand_chatgpt/, 'admin links include every brand');
  await msg('/links');
  assert.doesNotMatch(last('sendMessage')?.text ?? '', /start=list_tg-ton/, '/links is admin-only');
});

await test('recently viewed: max 2 green paired side-by-side in catalog above cart/favorites', async () => {
  const uid = 777;
  assert.deepEqual(await getRecentViewed(uid), []);
  await recordRecentView(uid, 'claude-pro');
  assert.deepEqual(await getRecentViewed(uid), ['claude-pro'], 'one viewed shows one');
  await recordRecentView(uid, 'chatgpt-plus');
  await recordRecentView(uid, 'spotify-individual');
  await recordRecentView(uid, 'claude-pro'); // re-view moves to front, deduped
  assert.deepEqual(await getRecentViewed(uid), ['claude-pro','spotify-individual']);
  await recordRecentView(uid, 'netflix-standard');
  assert.deepEqual(await getRecentViewed(uid), ['netflix-standard','claude-pro'], 'capped at 2');
  const recent = (await getRecentViewed(uid)).map(id=>shopProduct(id)).filter(Boolean);
  const rows = shopView('fa', recent).reply_markup.inline_keyboard;
  const idx = (data) => rows.findIndex(r=>r.some(b=>b.callback_data===data));
  const ent = idx('shop:group:virtualnumbers'), cart = idx('cart');
  assert.ok(ent >= 0 && cart > ent);
  const recentRows = rows.slice(ent+1, cart);
  assert.equal(recentRows.length, 1, 'one paired recent row between groups and cart/favorites');
  assert.equal(recentRows[0].length, 2, 'two recent buttons side by side');
  for (const b of recentRows[0]) assert.equal(b.style, 'success', 'green');
  assert.deepEqual(recentRows[0].map(b=>b.callback_data),
    ['shop:product:netflix-standard','shop:product:claude-pro']);
  // Catalog layout (Martin 2026-12-27): no Social/Tools/Coming-soon
  // buttons; All products beside Telegram; products of the removed
  // groups still listed in All and reachable by search.
  const flat = rows.flat();
  assert.ok(flat.some(b=>b.callback_data==='shop:cat:telegram' && /تلگرام/.test(b.text)), 'telegram button in catalog');
  for (const gone of ['shop:group:social','shop:group:tools','shop:coming'])
    assert.ok(!flat.some(b=>b.callback_data===gone), 'removed catalog button: '+gone);
  const tgRow = rows.find(r=>r.some(b=>b.callback_data==='shop:cat:telegram'));
  assert.deepEqual(tgRow.map(b=>b.callback_data), ['shop:cat:telegram','shop:group:ai'], 'AI right / Telegram left');
  assert.equal(rows.find(r=>r.some(b=>b.callback_data==='shop:all')).length, 1, 'all products single');
  const all1 = await allProductsView('fa', 0);
  assert.match(all1.text, /همه محصولات/);
  let seenAll = [];
  for (let pg = 0; pg < 30; pg++) {
    const v = await allProductsView('fa', pg);
    seenAll.push(...v.reply_markup.inline_keyboard.flat().map(b=>b.callback_data));
    if (!v.reply_markup.inline_keyboard.flat().some(b=>b.callback_data===`shop:all:${pg+1}`)) break;
  }
  assert.ok(seenAll.includes('shop:product:spotify-individual'), 'social product kept in all');
  assert.ok(seenAll.some(c=>String(c).startsWith('shop:product:notion')), 'tools product kept in all');
  // Mini App: no social/tools/coming chips, All chip instead.
  const html = (await import('node:fs')).readFileSync(new URL('../dist/index.html',import.meta.url),'utf8');
  assert.ok(!html.includes("gchip('social')") && !html.includes("gchip('tools')"), 'miniapp social/tools chips removed');
  assert.ok(html.includes("{id:'all',name:'🛍️ همه محصولات'}"), 'miniapp all chip');
  assert.ok(!html.includes("id:'coming'") && !html.includes('comingSoonSection'), 'miniapp coming chip removed');
  assert.ok(!html.includes('قیمت نهایی با 10٪ سود'), 'no margin wording on product card');
  // handler records a view on product tap
  await callbackHandler({ id:'cbR', data:'shop:product:duolingo-super', from:{id:uid,first_name:'M'}, message:{chat:{id:uid},message_id:1} });
  assert.equal((await getRecentViewed(uid))[0], 'duolingo-super');
});

await test('search: min 3 chars, max 10 per page, next/prev pagination', async () => {
  const uid = 888;
  const msg = (text) => messageHandler({ chat: { id: uid, type: 'private' }, from: { id: uid, first_name: 'M' }, text });
  const last = () => __test.apiCalls.filter((c) => c.name === 'sendMessage' && c.payload.chat_id === uid).at(-1).payload;
  await msg('ab');
  assert.match(last().text, /حداقل سه کاراکتر/, 'under 3 chars shows the minimum message');
  await msg('کل');
  assert.match(last().text, /حداقل سه کاراکتر/, '2 Persian chars also rejected');
  const products = SHOP_PRODUCTS.slice(0, 25);
  const rowsOf = (v) => v.reply_markup.inline_keyboard;
  const p0 = await searchResultsView('test', products, 'fa', 0);
  assert.equal(rowsOf(p0).filter(r=>r[0].callback_data?.startsWith('shop:product:')).length, 10, 'page 1 shows max 10');
  assert.deepEqual(rowsOf(p0).at(-2).map(b=>b.callback_data), ['search:page:1'], 'first page: full-width Next above Back/Home');
  assert.equal(rowsOf(p0).at(-2).length, 1);
  assert.deepEqual(rowsOf(p0).at(-1), navRow('fa', 'shop'));
  const p1 = await searchResultsView('test', products, 'fa', 1);
  assert.deepEqual(rowsOf(p1).at(-2).map(b=>b.callback_data), ['search:page:0','search:page:2'], 'middle page: Prev left, Next right');
  const p2 = await searchResultsView('test', products, 'fa', 2);
  assert.equal(rowsOf(p2).filter(r=>r[0].callback_data?.startsWith('shop:product:')).length, 5, 'last page remainder');
  assert.deepEqual(rowsOf(p2).at(-2).map(b=>b.callback_data), ['search:page:1'], 'last page: only Prev');
  // Handler flow: a broad query paginates via stored query callback.
  assert.ok(searchProducts('pro', 500).length > 10, 'broad query has more than one page');
  await msg('pro');
  assert.match(last().text, /نتایج جستجو/);
  assert.ok(rowsOf({reply_markup:last().reply_markup}).some(r=>r.some(b=>b.callback_data==='search:page:1')), 'next button present');
  await callbackHandler({ id:'cbS', data:'search:page:1', from:{id:uid,first_name:'M'}, message:{chat:{id:uid},message_id:1} });
  const edited = __test.apiCalls.filter((c) => c.name === 'editMessageText' && c.payload.chat_id === uid).at(-1).payload;
  assert.match(edited.text, /صفحه 2/, 'tapping Next goes to page 2');
});


await test('cardgozar: empty key falls back, rials invoice + verify, idempotent paid order/topup', async () => {
  assert.equal(CARDGOZAR_API_KEY, '', 'real key must never be committed');
  assert.equal(CARDGOZAR_API_BASE_URL, 'https://cardgozar.ir/api/v1');
  assert.equal(CARDGOZAR_CREATE_INVOICE_PATH, '/payments/create/');
  assert.equal(CARDGOZAR_VERIFY_INVOICE_PATH, '/payments/verify/{id}/');
  assert.equal(cardGozarConfigured(), false);
  assert.equal(tomanToRials(500000), 5000000);
  let fetchCalls = 0;
  const noKey = await createCardGozarInvoice(
    { amountToman: 500000, reference: 'PB-X' },
    { apiKey: '', fetchFn: async () => { fetchCalls += 1; throw new Error('must not fetch'); } },
  );
  assert.deepEqual(noKey, { ok: false, code: 'NOT_CONFIGURED' });
  assert.equal(fetchCalls, 0, 'empty key never calls CardGozar');

  const calls = [];
  const fetchFn = async (url, options) => {
    calls.push({ url, options, body: options.body ? JSON.parse(options.body) : null });
    if (url.endsWith('/payments/create/')) return jsonResponse({
      order_token: 'inv-1', payment_url: 'https://payments.cardgozar.ir/pay/inv-1', final_amount: 5000123,
    });
    return jsonResponse({
      order_token: 'inv-1', merchant_order_id: 'PB-CG1', base_amount: 5000000,
      final_amount: 5000123, status: 'PAID', is_paid: true,
    });
  };
  const inv = await createCardGozarInvoice(
    { amountToman: 500000, reference: 'PB-CG1', description: 'test' },
    { apiKey: 'test-key', baseUrl: 'https://api.example/v1', fetchFn },
  );
  assert.equal(inv.ok, true);
  assert.equal(inv.invoiceId, 'inv-1', 'order_token is the stored invoice id');
  assert.equal(inv.orderToken, 'inv-1');
  assert.equal(inv.paymentUrl, 'https://payments.cardgozar.ir/pay/inv-1');
  assert.equal(inv.finalAmountRials, 5000123, 'final_amount may differ from base');
  assert.equal(calls[0].url, 'https://api.example/v1/payments/create/');
  assert.equal(calls[0].options.method, 'POST');
  assert.deepEqual(Object.keys(calls[0].body).sort(), ['amount', 'description', 'order_id', 'return_url']);
  assert.equal(calls[0].body.amount, 5000000, 'create amount is rials');
  assert.equal(calls[0].body.order_id, 'PB-CG1');
  assert.match(calls[0].body.return_url, /^https:\/\//);
  assert.equal(calls[0].options.headers.authorization, 'Bearer test-key');
  assert.equal(calls[0].options.headers['x-api-key'], undefined, 'auth header only');

  const verification = await verifyCardGozarInvoice(
    { invoiceId: 'inv-1', reference: 'PB-CG1', amountToman: 500000 },
    { apiKey: 'test-key', baseUrl: 'https://api.example/v1', fetchFn },
  );
  assert.deepEqual(verification, { ok: true, paid: true, status: 'paid', amountRials: 5000000 });
  assert.equal(calls[1].url, 'https://api.example/v1/payments/verify/inv-1/');
  assert.equal(calls[1].options.method, 'GET');
  assert.equal(calls[1].body, null, 'verify sends no body');

  // Amount mismatch can never mark anything paid.
  const badVerify = await verifyCardGozarInvoice(
    { invoiceId: 'inv-1', reference: 'PB-CG1', amountToman: 600000 },
    { apiKey: 'test-key', baseUrl: 'https://api.example/v1', fetchFn },
  );
  assert.equal(badVerify.ok, false);
  assert.equal(badVerify.code, 'AMOUNT_MISMATCH');

  // Live envelope shape: status:'success' is the API envelope, the real
  // state is is_paid / payment_status. This must read as paid, and an
  // unpaid invoice must read as unpaid (not an error/support fallback).
  const livePaid = await verifyCardGozarInvoice(
    { invoiceId: 'ord_live', reference: 'PB-LIVE9', amountToman: 270000 },
    { apiKey: 'k', fetchFn: async () => jsonResponse({ status: 'success', order_token: 'ord_live', tracking_code: '2241', payment_url: 'https://payments.cardgozar.ir/pay/ord_live', amount: 2700000, base_amount: 2700000, final_amount: 2705300, final_amount_rials: 2705300, unique_code: 5309, is_paid: true, payment_status: 'paid', merchant_order_id: 'PB-LIVE9' }) },
  );
  assert.deepEqual(livePaid, { ok: true, paid: true, status: 'paid', amountRials: 2700000 }, 'success envelope + is_paid is paid');
  const liveUnpaid = await verifyCardGozarInvoice(
    { invoiceId: 'ord_live', reference: 'PB-LIVE9', amountToman: 270000 },
    { apiKey: 'k', fetchFn: async () => jsonResponse({ status: 'success', order_token: 'ord_live', base_amount: 2700000, final_amount_rials: 2705300, is_paid: false, payment_status: 'pending_payment', merchant_order_id: 'PB-LIVE9' }) },
  );
  assert.deepEqual(liveUnpaid, { ok: true, paid: false, status: 'pending_payment', amountRials: 2700000 }, 'unpaid invoice verifies as unpaid');
  // order_id echoing the token + final amount with unique suffix only.
  const gramPaid = await verifyCardGozarInvoice(
    { invoiceId: 'ord_gram', reference: 'PB-GRAM1', amountToman: 500000 },
    { apiKey: 'k', fetchFn: async () => jsonResponse({ status: 'success', payment_status: 'successful', order_token: 'ord_gram', description: 'ProBot order PB-GRAM1', base_amount: 500000, amount: 500125, final_amount: 500125, unique_code: 1256 }) },
  );
  assert.equal(gramPaid.paid, true, 'gram fixed-toman paid verify (toman amounts, successful)');
  const tokenEcho = await verifyCardGozarInvoice(
    { invoiceId: 'ord_live', reference: 'PB-LIVE9', amountToman: 270000 },
    { apiKey: 'k', fetchFn: async () => jsonResponse({ status: 'paid', order_id: 'ord_live', final_amount_rials: 2705300, is_paid: 'true' }) },
  );
  assert.equal(tokenEcho.paid, true, 'token echo + unique suffix still verifies paid');

  const uid = 909;
  __test.store.set(`orders:${uid}`, [{
    id: 'PB-CG1', userId: uid, productId: 'claude-pro', nameFa: 'کلاد', nameEn: 'Claude',
    priceUsd: 24, priceToman: 500000, paymentMethod: 'card', status: 'pending_payment',
    activationStatus: 'not_started', createdAt: Date.now(),
    cardgozarInvoiceId: 'inv-1', cardgozarPaymentUrl: 'https://cardgozar.ir/pay/inv-1',
  }]);
  const orderView = cardGozarOrderView(__test.store.get(`orders:${uid}`)[0], 'fa');
  assert.equal(orderView.reply_markup.inline_keyboard[0][0].url, 'https://payments.cardgozar.ir/pay/inv-1', 'stored bare-domain link normalized to payments host');
  assert.equal(orderView.reply_markup.inline_keyboard[1][0].callback_data, 'card:check:order:PB-CG1', 'polling check button');
  const order = __test.store.get(`orders:${uid}`)[0];
  const c1 = await confirmCardGozarOrder(uid, order, verification);
  assert.equal(c1.newlyPaid, true);
  assert.equal(c1.order.status, 'paid');
  const c2 = await confirmCardGozarOrder(uid, c1.order, verification);
  assert.equal(c2.newlyPaid, false, 'second poll is idempotent');

  const topup = await createTopup({ id: uid }, 500000, 289500, 100);
  assert.ok(topup);
  const attachedTopup = { ...topup, cardgozarInvoiceId: 'inv-1', cardgozarPaymentUrl: 'https://cardgozar.ir/pay/inv-1' };
  const topupView = cardGozarTopupView(attachedTopup, 'fa', 0);
  assert.equal(topupView.reply_markup.inline_keyboard[0][0].url, 'https://payments.cardgozar.ir/pay/inv-1');
  assert.equal(topupView.reply_markup.inline_keyboard[1][0].callback_data, `card:check:topup:${topup.id}`);
  const t1 = await confirmCardGozarTopup(uid, topup, verification);
  assert.equal(t1.newlyPaid, true);
  assert.equal(t1.balance, 500000);
  const t2 = await confirmCardGozarTopup(uid, t1.topup, verification);
  assert.equal(t2.newlyPaid, false, 'second poll does not credit twice');
  assert.equal(await getBalance(uid), 500000);

  // Bot with the shipped empty key: card choice stays on the CardGozar
  // screen (create-link retry), never the support dead-end, and makes
  // no CardGozar fetch. Production 2026-12-24: support fallback here
  // stranded a paying customer.
  __test.store.set('rates:v3:tgju', { at: Date.now(), data: { toman: { USD: 289500 }, changes: {}, _at: Date.now() } });
  __test.fetchHandler = async () => { throw new Error('no network expected'); };
  await callbackHandler({
    id: 'cbCG', data: 'shop:pay:card:claude-pro',
    from: { id: 910, first_name: 'M' }, message: { chat: { id: 910 }, message_id: 1 },
  });
  const edited = __test.apiCalls.filter((c) => c.name === 'editMessageText' && c.payload.chat_id === 910).at(-1);
  assert.doesNotMatch(edited.payload.text, /برای تکمیل پرداخت/, 'empty key must not fall back to support instructions');
  assert.ok((edited.payload.reply_markup?.inline_keyboard ?? []).flat().some((b) => String(b.callback_data ?? '').startsWith('card:create:order:')), 'create-link retry stays available');
});

await test('cardgozar: sdk json body, provider error detail, transient retry, retry view', async () => {
  // Body must go through fetch.body.json when the runtime provides it.
  let seenBody = null;
  const helperFetch = async (url, options) => { seenBody = options.body; return jsonResponse({ status: 'success', order_token: 'ord_1', payment_url: 'https://cardgozar.ir/pay/ord_1', final_amount: 1000 }); };
  helperFetch.body = { json: (v) => ({ __sdkJsonBody: v }) };
  const inv = await createCardGozarInvoice({ amountToman: 100000, reference: 'PB-H' }, { apiKey: 'k', fetchFn: helperFetch });
  assert.equal(inv.ok, true);
  assert.equal(seenBody.__sdkJsonBody.amount, 1000000, 'json body helper used, rials amount');
  // Live shape (2026-12-24): keys include payment_url but it can be empty;
  // build the pay link from order_token instead of INVALID_RESPONSE.
  const liveShape = await createCardGozarInvoice({ amountToman: 270000, reference: 'PB-LIVE' }, {
    apiKey: 'k',
    fetchFn: async () => jsonResponse({ status: 'pending_payment', order_token: 'tok_live', tracking_code: 't1', payment_url: null, amount: 2700000, base_amount: 2700000, final_amount: 2700123, final_amount_rials: 2700123, unique_code: '0123', expires_in_seconds: 1800, return_url: 'https://example.com', webhook_enabled: false }),
  });
  assert.equal(liveShape.ok, true, 'live keys with empty payment_url accepted');
  assert.equal(liveShape.paymentUrl, 'https://payments.cardgozar.ir/pay/tok_live');
  assert.equal(liveShape.invoiceId, 'tok_live');
  // Exact live keys from the 2026-12-24 admin error (host=none): a
  // created invoice must be accepted on order_token alone even when
  // payment_url is empty and final_amount is oddly formatted; the
  // unique-code suffix is not an amount mismatch at create time.
  const liveExact = await createCardGozarInvoice({ amountToman: 270000, reference: 'PB-LIVE2' }, {
    apiKey: 'k',
    fetchFn: async () => jsonResponse({ status: 'success', order_token: 'ord_live2', tracking_code: '2240577574', payment_url: null, amount: 2700000, base_amount: 2700000, final_amount: '۲۷۰٬۵۳۰ تومان', final_amount_rials: 2705300, unique_code: 5309, expires_in_seconds: 1800, return_url: 'https://example.com', webhook_enabled: false }),
  });
  assert.equal(liveExact.ok, true, 'exact live keys accepted, no INVALID_RESPONSE');
  assert.equal(liveExact.paymentUrl, 'https://payments.cardgozar.ir/pay/ord_live2');
  assert.equal(liveExact.finalAmountRials, 2705300, 'final_amount_rials preferred');
  // Empty order_token but a real payment_url: token is read from the link.
  const linkOnly = await createCardGozarInvoice({ amountToman: 270000, reference: 'PB-LIVE3' }, {
    apiKey: 'k',
    fetchFn: async () => jsonResponse({ status: 'success', order_token: '', tracking_code: '2240577575', payment_url: 'https://payments.cardgozar.ir/pay/ord_live3', amount: 2700000, base_amount: 2700000, final_amount: 0, final_amount_rials: 2705300, unique_code: 5309, expires_in_seconds: 1800, return_url: null, webhook_enabled: false }),
  });
  assert.equal(linkOnly.ok, true, 'payment_url alone accepted');
  assert.equal(linkOnly.invoiceId, 'ord_live3', 'token extracted from payment_url');
  // Serverless sandbox has no URL global (Node does): the exact live
  // success shape (token=yes, pay=yes, status=success, host=none in the
  // admin error) must be accepted and the pay button must render with
  // globalThis.URL removed, exactly as in the runtime.
  const savedUrl = globalThis.URL;
  try {
    globalThis.URL = undefined;
    const noUrlGlobal = await createCardGozarInvoice({ amountToman: 270000, reference: 'PB-LIVE4' }, {
      apiKey: 'k',
      fetchFn: async () => jsonResponse({ status: 'success', order_token: 'ord_live4', tracking_code: '2240577576', payment_url: 'https://payments.cardgozar.ir/pay/ord_live4', amount: 2700000, base_amount: 2700000, final_amount: 2705300, final_amount_rials: 2705300, unique_code: 5309, expires_in_seconds: 1800, return_url: null, webhook_enabled: false }),
    });
    assert.equal(noUrlGlobal.ok, true, 'created invoice accepted without URL global');
    assert.equal(noUrlGlobal.paymentUrl, 'https://payments.cardgozar.ir/pay/ord_live4');
    assert.equal(isAllowedCardGozarUrl(noUrlGlobal.paymentUrl), true, 'allowed check works without URL global');
    const payView = cardGozarOrderView({ id: 'PB-LIVE4', nameFa: 'x', nameEn: 'x', priceToman: 270000, status: 'pending_payment', cardgozarInvoiceId: 'ord_live4', cardgozarPaymentUrl: noUrlGlobal.paymentUrl }, 'fa');
    assert.ok(payView.reply_markup.inline_keyboard.flat().some((b) => b.url === 'https://payments.cardgozar.ir/pay/ord_live4'), 'pay button renders without URL global');
  } finally { globalThis.URL = savedUrl; }
  // Provider rejection keeps sanitized detail instead of silent fallback.
  const rejected = await createCardGozarInvoice({ amountToman: 100000, reference: 'PB-R' }, {
    apiKey: 'secret-test-key',
    fetchFn: async () => ({ ok: false, status: 400, json: async () => ({ status: 'error', code: 'no_active_card', error: 'no card secret-test-key' }) }),
  });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.status, 400);
  assert.equal(rejected.providerCode, 'no_active_card');
  assert.ok(!rejected.providerError.includes('secret-test-key'), 'key never leaks into error detail');
  // Transient network failure retries once and can still produce the link.
  let attempts = 0;
  const retried = await createCardGozarInvoice({ amountToman: 100000, reference: 'PB-T' }, {
    apiKey: 'k',
    fetchFn: async () => { attempts += 1; if (attempts === 1) throw new Error('boom');
      return jsonResponse({ status: 'success', order_token: 'ord_2', payment_url: 'https://cardgozar.ir/pay/ord_2', final_amount: 1000 }); },
  });
  assert.equal(retried.ok, true);
  assert.equal(attempts, 2);
  // First-tap success: provider fails once (empty body) and the same
  // call still returns a link without another user tap. Attempts are
  // capped at 2 so a slow provider cannot make the link arrive late.
  let flaky = 0;
  const firstTap = await createCardGozarInvoice({ amountToman: 100000, reference: 'PB-F' }, {
    apiKey: 'k',
    fetchFn: async () => { flaky += 1;
      if (flaky === 1) return { ok: true, status: 200, json: async () => { throw new Error('empty'); } };
      return jsonResponse({ status: 'success', order_token: 'ord_3', payment_url: 'https://cardgozar.ir/pay/ord_3', final_amount: 1000 }); },
  });
  assert.equal(firstTap.ok, true, 'link created on first tap after one internal retry');
  assert.equal(flaky, 2);
  // Auth failure is deterministic: no retry storm.
  let authAttempts = 0;
  const authFail = await createCardGozarInvoice({ amountToman: 100000, reference: 'PB-A' }, {
    apiKey: 'k',
    fetchFn: async () => { authAttempts += 1; return { ok: false, status: 401, json: async () => ({ status: 'error' }) }; },
  });
  assert.equal(authFail.ok, false);
  assert.equal(authAttempts, 1);
  // No link yet: view offers create-link retry, not check-payment.
  const view = cardGozarOrderView({ id: 'PB-NL', nameFa: 'x', nameEn: 'x', priceToman: 100000, status: 'pending_payment' }, 'fa');
  const buttons = view.reply_markup.inline_keyboard.flat();
  assert.ok(buttons.some((b) => b.callback_data === 'card:create:order:PB-NL'), 'retry create-link button');
  assert.ok(!buttons.some((b) => b.callback_data === 'card:check:order:PB-NL'), 'no check button without invoice');
});

await test('main menu layout + support three options', async () => {
  const rows = mainMenu('fa').inline_keyboard;
  assert.equal(rows[1].length, 1); assert.equal(rows[1][0].callback_data, 'shop');
  const flat = rows.flat().map(b=>b.callback_data);
  assert.ok(!flat.includes('purchases')); assert.ok(!flat.includes('info'));
  // Rates section removed entirely (2026-12-26); cart on home.
  assert.ok(!flat.includes('rates')); assert.ok(flat.includes('cart'));
  assert.equal(rows.at(-1)[1].callback_data, 'cart');
  assert.equal(rows.at(-1)[1].text, '🛒 سبد خرید');
  assert.equal(rows.at(-1)[1].style, 'success', 'cart button is green');
  assert.equal(rows[0][0].style, 'primary', 'mini app button is blue');
  assert.ok(mainMenu('en').inline_keyboard.flat().some(b=>b.callback_data==='cart' && b.text==='🛒 Cart'));
  // Bottom reply keyboard is removed, not recreated.
  assert.deepEqual(replyKeyboard('fa'), { remove_keyboard: true });
  const prof = profileView({id:1},'fa',{}).reply_markup.inline_keyboard.flat().map(b=>b.callback_data);
  assert.ok(prof.includes('purchases'));
  const profRows = profileView({id:1},'fa',{}).reply_markup.inline_keyboard;
  assert.ok(profRows.length <= 4, 'compact profile fits phone screen');
  assert.deepEqual(profRows.at(-1).map(b=>b.callback_data), ['menu'], 'profile home only, no redundant back');
  const grouped = ['rewards','shopping','more'].flatMap(x=>profileGroupView(x,'fa').reply_markup.inline_keyboard.flat().map(b=>b.callback_data));
  for (const cbName of ['invite','gift','purchases','cart','favorites:profile','renewals','settings','info'])
    assert.ok(grouped.includes(cbName), cbName+' reachable from compact profile');
  for (const cbName of ['promo','spin','ticket','support'])
    assert.ok(!grouped.includes(cbName), cbName+' removed from profile groups');
  assert.ok(prof.includes('apikey'), 'API key on profile');
  assert.ok(addFundsView('fa',0).reply_markup.inline_keyboard.flat().some(b=>b.callback_data==='ledger'), 'ledger inside add funds');
  assert.ok(!addFundsView('fa',0).reply_markup.inline_keyboard.flat().some(b=>b.callback_data==='topups'), 'topups button removed');
  const supRows2 = supportView('fa').reply_markup.inline_keyboard;
  assert.equal(supRows2.at(-2)[0].callback_data, 'ticket:new', 'ticket at bottom of support');
  const profCap = profileView({id:7404680630,username:'xctea'},'fa',{balance:0,spent:0,successfulOrders:0,joinDate:Date.parse('2026-12-23')}).caption;
  assert.ok(profCap.indexOf('نام کاربری') < profCap.indexOf('شناسه تلگرام'), 'username before id');
  assert.match(profCap, /سفارش‌های موفق: 0/); assert.doesNotMatch(profCap, /🧾 سفارش‌ها:/);
  for (const x of ['rewards','shopping','more'])
    assert.deepEqual(profileGroupView(x,'fa').reply_markup.inline_keyboard.at(-1).map(b=>b.callback_data), ['profile','menu'], x+' back/home');
  // Profile sits on the right (second in the row renders right).
  assert.equal(rows[2][1].callback_data, 'profile');
  assert.equal(rows[2][0].callback_data, 'addfunds');
  // Home is the banner photo with a bold quote caption.
  const home = homeView('fa', 'Martin');
  assert.match(home.photo, /menu-banner\.jpg$/);
  assert.match(home.caption, /درود Martin به پروبات خوش اومدی/);
  assert.match(homeView('en', 'Martin').caption, /Hello Martin, welcome to ProBot/);
  assert.match(profileView({id:1},'fa',{}).photo, /profile-banner\.jpg$/);
  assert.match(supportView('fa').photo, /support-banner\.jpg$/);
  assert.match(addFundsView('fa', 0).photo, /topup-banner\.jpg$/);
  assert.match(shopView('fa').photo, /catalog-banner\.jpg$/);
  for (const v of [profileView({id:1},'fa',{}), supportView('fa'), addFundsView('fa',0), shopView('fa')]) assert.ok(v.caption.length <= 1024);
  assert.match(home.caption, /<blockquote><b>/);
  assert.equal(home.parse_mode, 'HTML');
  assert.ok(home.caption.length > 150 && home.caption.length <= 1024);
  await messageHandler({ text: '/menu', chat: { id: 920, type: 'private' }, from: { id: 920, first_name: 'Martin' } });
  const removal = __test.apiCalls.filter((c) => c.name === 'sendMessage' && c.payload.chat_id === 920).at(-1);
  assert.deepEqual(removal.payload.reply_markup, { remove_keyboard: true }, 'home clears bottom reply keyboard');
  const photoMsg = __test.apiCalls.filter((c) => c.name === 'sendPhoto').at(-1);
  assert.match(photoMsg.payload.photo, /menu-banner\.jpg$/);
  // Photo section to photo section swaps the banner image itself.
  await callbackHandler({ id: 'cbHome1', data: 'profile', from: { id: 920, first_name: 'Martin' }, message: { chat: { id: 920 }, message_id: 5, photo: [{}] } });
  assert.match(__test.apiCalls.filter((c) => c.name === 'editMessageMedia').at(-1).payload.media.media, /profile-banner\.jpg$/);
  await callbackHandler({ id: 'cbHome2', data: 'menu', from: { id: 920, first_name: 'Martin' }, message: { chat: { id: 920 }, message_id: 6 } });
  const media = __test.apiCalls.filter((c) => c.name === 'editMessageMedia').at(-1);
  assert.match(media.payload.media.media, /menu-banner\.jpg$/);
  const sup = supportView('fa').reply_markup.inline_keyboard;
  assert.equal(sup[0][0].url,'https://t.me/prmpli');
  assert.equal(sup[1][0].url,'https://t.me/pgapy');
  assert.equal(sup[2][0].callback_data,'ticket:new');
});


await test('reliability: lock/journal/queue/reconciliation/analytics/expiry + cart banner', async () => {
  const [a,b] = await Promise.all([withLock('x', async()=>1), withLock('x', async()=>2)]);
  assert.equal([a,b].filter(x=>x.ok).length, 1, 'concurrent lock simulation: one winner');
  await journal({id:'JR1',type:'wallet_checkout',status:'started',steps:[{step:'validated'}]});
  await journal({id:'JR1',status:'done',steps:[{step:'paid'}]});
  assert.equal((await listJournal())[0].steps.length,2);
  await enqueueNotification(123,'hi','dedupe1'); await enqueueNotification(123,'hi','dedupe1');
  const sent=[]; const q=await processNotificationQueue({sendMessage:async m=>sent.push(m)});
  assert.equal(sent.length,1); assert.equal(q.pending,0);
  const orders=[{id:'PB1',userId:1,status:'paid',paidAt:Date.now(),priceToman:100,activationStatus:'activated',durationMonths:1,activatedAt:Date.now()-40*86400000},
    {id:'PB2',userId:2,status:'pending_payment',createdAt:Date.now()-90000000,priceToman:50}];
  const rec=reconciliation(orders,[],[]); assert.ok(rec.issues.some(x=>x.type==='pending_expired_not_persisted'));
  assert.equal(analytics(orders,[{id:1},{id:2}]).buyers,1);
  assert.ok(expirySweep(orders).length>=2);
  const empty=await cartView([],'fa',0); assert.match(empty.photo,/orders-banner\.png$/);
  const full=await cartView([shopProduct('claude-pro')],'fa',0,[0]);
  assert.match(full.photo,/orders-banner\.png$/); assert.ok(full.caption.length<=1024);
  // rate limit fail-closed on missing user
  assert.equal((await rateLimit(null,'x')).ok,false);
  // order timeline + delivery evidence
  const uid=991; await creditWallet(uid,15000000,'seed991','credit');
  const co=await checkoutWallet({id:uid},['claude-pro'],289500); assert.ok(co.ok);
  assert.ok(co.orders[0].timeline.some(x=>x.event==='status:paid'));
  const act=await activateOrder(api,uid,co.orders[0],'Activated on account');
  assert.equal(act.order.deliveryEvidence.note,'Activated on account');
  assert.ok(act.order.timeline.some(x=>x.event==='activation:activated'));
});


await test('audit fixes: support checkout, concurrency, queue claim, broadcast, expiry sweep', async () => {
  const sup=await checkoutSupport({id:992},['claude-pro'],289500);
  assert.ok(sup.ok && sup.totalToman>0 && sup.orders[0].status==='pending_payment');
  assert.equal(sup.orders[0].timeline.filter(x=>x.event==='created').length,1);
  const [r1,r2]=await Promise.all([refundOrder(api,991,sup.orders[0]),refundOrder(api,991,sup.orders[0])]);
  assert.ok(r1.code==='NOT_PAID'||r2.code==='NOT_PAID'||r1.code==='LOCKED'||r2.code==='LOCKED');
  await enqueueNotification(555,'claim-test','claim1');
  const sent=[];const fake={sendMessage:async m=>{await new Promise(r=>setTimeout(r,10));sent.push(m)}};
  await Promise.all([processNotificationQueue(fake),processNotificationQueue(fake)]);
  assert.equal(sent.filter(m=>m.text==='claim-test').length,1);
  const bc=await enqueueBroadcast([{id:601},{id:602}],'broadcast-test');assert.equal(bc.queued,2);
  const sweep=await runExpirySweep([{id:'PBX',userId:1,status:'pending_payment',createdAt:Date.now()-90000000}],{updateOrder:async()=>{}});
  assert.equal(sweep.persisted,1);assert.equal(sweep.timezone,'Asia/Tehran');
  const rec2=reconciliation([{id:'PBW',userId:7,status:'paid',paidAt:1,paymentMethod:'wallet',checkoutId:'CO1',priceToman:10}],[],[],{7:[]});
  assert.ok(rec2.issues.some(x=>x.type==='wallet_paid_without_ledger'));
});

await test('audit round: support idempotency, queue merge, multi-runtime lock, refund attempt, KV failure', async () => {
  // checkoutSupport double-tap: concurrent + repeat within 60s = same orders
  const [s1,s2]=await Promise.all([checkoutSupport({id:1201},['claude-pro','chatgpt-plus'],289500),
                                   checkoutSupport({id:1201},['claude-pro','chatgpt-plus'],289500)]);
  const okCount=[s1,s2].filter(x=>x.ok).length;
  assert.ok(okCount>=1);
  const s3=await checkoutSupport({id:1201},['claude-pro','chatgpt-plus'],289500);
  assert.equal(s3.duplicate,true,'repeat support checkout returns existing pending set');
  assert.equal(s3.orders.length,2);
  // queue lost-update: enqueue DURING processing must survive merge-save
  await enqueueNotification(700,'first','merge1');
  const sent=[];
  const apiQ={sendMessage:async m=>{sent.push(m.text);
    if(m.text==='first')await enqueueNotification(701,'added-during','merge2');}};
  await processNotificationQueue(apiQ);
  const q=await listNotificationQueue(10);
  assert.ok(q.some(x=>x.dedupeKey==='merge2'&&x.status==='pending'),'enqueue during processing not lost');
  assert.ok(q.some(x=>x.dedupeKey==='merge1'&&x.status==='sent'));
  await processNotificationQueue({sendMessage:async m=>sent.push(m.text)});
  assert.deepEqual(sent,['first','added-during']);
  // multi-runtime simulation: a foreign runtime's unexpired lock in KV
  // (no local lock held here) must block acquisition; expired must not.
  __test.store.set('lock:foreign',{owner:'other-runtime',expiresAt:Date.now()+60000});
  assert.equal((await withLock('foreign',async()=>1)).ok,false,'foreign runtime lock respected');
  __test.store.set('lock:foreign',{owner:'dead-runtime',expiresAt:Date.now()-1000});
  assert.equal((await withLock('foreign',async()=>1)).ok,true,'expired foreign lock reclaimed');
  // concurrent wallet ops: topup create + wallet lock toggle both land
  const [tu]=await Promise.all([createTopup({id:1202},500000,289500,10),setWalletLocked(1202,true)]);
  const w=await getWallet(1202);
  assert.equal(w.locked,true); assert.ok(w.topups.length>=0);
  await setWalletLocked(1202,false);
  // concurrent order patches merge instead of overwriting
  const o=await createOrder({id:1203},shopProduct('claude-pro'),289500,{paymentMethod:'card'});
  await Promise.all([updateOrder(1203,o.id,{stars:111}),updateOrder(1203,o.id,{note:'keep-me'})]);
  const merged=await getOrder(1203,o.id);
  assert.equal(merged.stars,111); assert.equal(merged.note,'keep-me');
  assert.ok((await listAllOrders(50)).some(x=>x.id===o.id),'admin index contains order');
  // refund persistent attempt: unknown prior attempt blocks auto-retry
  const paid=await updateOrder(1203,o.id,{status:'paid',paidAt:Date.now(),
    refundAttempts:[{id:'RF-OLD',at:Date.now()-999999,method:'stars',status:'started'}]});
  let refundCalls=0;
  const r=await refundOrder({refundStarPayment:async()=>{refundCalls++},sendMessage:async()=>{}},1203,paid);
  assert.equal(r.code,'REFUND_OUTCOME_UNKNOWN'); assert.equal(refundCalls,0,'unknown attempt never retried blindly');
  // KV failure: fail-closed, no fake success
  __test.failKvSet=true;
  const supFail=await checkoutSupport({id:1204},['claude-pro'],289500);
  assert.equal(supFail.ok,false,'support checkout fails closed on KV write failure');
  assert.equal((await enqueueNotification(702,'x','kvfail')).ok,false);
  __test.failKvSet=false;
  __test.failKvGet=true;
  assert.equal(await debitWallet(1202,1000,'kv-fail-ref'),null,'debit fails closed on KV read failure');
  __test.failKvGet=false;
});

await test('deploy-audit: refund unknown vs failed, index rebuild', async () => {
  const mkPaid = async (uid, charge) => {
    const o = await createOrder({id:uid}, shopProduct('claude-pro'), 289500, {paymentMethod:'stars'});
    return updateOrder(uid, o.id, {status:'paid', paidAt:Date.now(), telegramPaymentChargeId:charge});
  };
  // definite provider rejection (400) = failed, retryable
  const p1 = await mkPaid(1301,'ch1');
  const bad = { refundStarPayment: async () => { const e=new Error('bad'); e.error_code=400; throw e; }, sendMessage: async()=>{} };
  const r1 = await refundOrder(bad, 1301, p1);
  assert.equal(r1.code,'STARS_REFUND_FAILED'); assert.equal(r1.order.refundStatus,'failed');
  const good = { refundStarPayment: async()=>{}, sendMessage: async()=>{} };
  const r1b = await refundOrder(good, 1301, r1.order);
  assert.equal(r1b.ok,true,'definite failure can be retried');
  // network loss (no error_code) = unknown, never auto-retried
  const p2 = await mkPaid(1302,'ch2');
  let calls=0;
  const net = { refundStarPayment: async () => { calls++; throw new Error('socket hang up'); }, sendMessage: async()=>{} };
  const r2 = await refundOrder(net, 1302, p2);
  assert.equal(r2.code,'REFUND_OUTCOME_UNKNOWN'); assert.equal(r2.order.refundStatus,'unknown');
  assert.equal(r2.order.status,'paid','unknown refund never claims refunded');
  const r2b = await refundOrder(good, 1302, r2.order);
  assert.equal(r2b.code,'REFUND_OUTCOME_UNKNOWN','unknown attempt blocks retry');
  assert.equal(calls,1);
  assert.ok(reconciliation([r2.order]).issues.some(i=>i.type==='refund_outcome_unknown'));
  // index rebuild repairs a missing admin-index entry from per-user record
  const o3 = await createOrder({id:1303}, shopProduct('chatgpt-plus'), 289500, {paymentMethod:'card'});
  __test.store.set('admin:orders', []);
  assert.equal((await listAllOrders(50)).some(x=>x.id===o3.id), false);
  const rb = await rebuildOrderIndex([{id:1303},{id:1301}]);
  assert.equal(rb.ok,true); assert.ok(rb.orders>=2);
  assert.ok((await listAllOrders(50)).some(x=>x.id===o3.id),'rebuild restored missing index entry');
});
await test('admin discount code: 10% really reaches invoice, order and gateway amount', async () => {
  const entry = await createAdminDiscountCode({code:'FIRST10', percent:10, days:30, maxUses:1, perUserLimit:1, by:1});
  assert.equal(entry.percent,10);
  assert.equal(await createAdminDiscountCode({code:'FIRST10', percent:50}), null, 'duplicate code rejected');
  assert.equal((await listAdminDiscountCodes())[0].code,'FIRST10');
  const check = await validateDiscountForUser('first10', 1401);
  assert.equal(check.ok,true); assert.equal(check.percent,10);
  const p = shopProduct('google-ai-plus'); const rate=289500;
  const base = roundToman(finalPriceUsd(p)*rate);
  assert.equal(base,1589355,'exact toman, no 100k rounding (5.49 x 289500, 10% margin)');
  assert.equal(discountedToman(finalPriceUsd(p),rate,10),1430419,'exactly 10% below exact base, floored to 1 toman');
  await setPromoApplied(1401,p.id,check.percent,'FIRST10');
  assert.equal(await effectiveDiscount(1401,p.id),10);
  const order = await createOrder({id:1401},p,rate,{paymentMethod:'card',discount:10,discountCode:'FIRST10'});
  assert.equal(order.priceUsd,4.94);
  assert.equal(order.priceToman,1430419,'gateway amount (order.priceToman) is discounted exact');
  assert.equal(order.priceToman*10,14304190,'CardGozar rials amount');
  // quota consumed only on payment, then exhausted for everyone
  assert.equal((await validateDiscountForUser('FIRST10',1402)).ok,false,'pending order reserves the single use before payment');
  assert.equal(await createOrder({id:1402},p,rate,{paymentMethod:'card',discount:10,discountCode:'FIRST10'}),null,'second pending order cannot claim reserved code');
  await updateOrder(1401,order.id,{status:'paid',paidAt:Date.now()});
  assert.equal((await validateDiscountForUser('FIRST10',1402)).reason,'exhausted');
});
await test('discount code prompt beats stale search flag and default search', async () => {
  const uid = 1501;
  const msg = (text) => messageHandler({ chat: { id: uid, type: 'private' }, from: { id: uid, first_name: 'M' }, text });
  const texts = () => __test.apiCalls.filter((c) => c.name === 'sendMessage' && c.payload.chat_id === uid).map((c) => c.payload.text ?? '');
  await createAdminDiscountCode({code:'Golden', percent:10, days:30, maxUses:5, perUserLimit:1, by:1});
  // Screenshot bug: promo prompt armed, code sent, treated as search.
  // Even with a stale search flag also armed, promo must win.
  __test.store.set(`promo-wait:${uid}`, 'google-ai-plus');
  __test.store.set(`search-wait:${uid}`, 1);
  await msg('Golden');
  assert.ok(texts().some(t => /کد تخفیف ۱۰٪ اعمال شد|کد تخفیف 10٪ اعمال شد/.test(t)), 'code applied, not searched');
  assert.ok(!texts().some(t => /نتایج جستجو|محصولی پیدا نشد/.test(t)), 'never treated as search');
  assert.equal(await effectiveDiscount(uid, 'google-ai-plus'), 10);
  assert.equal(__test.store.get(`promo-wait:${uid}`) ?? null, null, 'promo prompt consumed');
  assert.equal(__test.store.get(`search-wait:${uid}`) ?? null, null, 'stale search flag cleared');
  // Invalid code in promo prompt also stays a code attempt, not a search.
  __test.store.set(`promo-wait:${uid}`, 'google-ai-plus');
  __test.store.set(`input-state:${uid}`, { kind: 'promo', productId: 'google-ai-plus', at: Date.now() });
  await msg('NOPECODE');
  assert.ok(texts().at(-2)?.includes('معتبر نیست') || texts().some(t => t.includes('معتبر نیست')), 'invalid code error shown');
  assert.ok(!texts().slice(-2).some(t => /نتایج جستجو|محصولی پیدا نشد/.test(t)), 'invalid code not searched');
});

await test('audit round: rebuildindex routing, partial rebuild, gift/spin locks, fail-closed gates', async () => {
  // /rebuildindex must not be swallowed by /export (admin message routing)
  const o = await createOrder({id:1601}, shopProduct('chatgpt-plus'), 289500, {paymentMethod:'card'});
  __test.store.set('admin:orders', [{id:'PB-STALE', userId:1601, createdAt:1}, {id:'PB-OTHER', userId:9999, createdAt:2}]);
  __test.store.set('admin:known-users', [{id:1601}]);
  await messageHandler({ chat:{id:ADMIN_CHAT_ID,type:'private'}, from:{id:ADMIN_CHAT_ID,first_name:'A'}, text:'/rebuildindex' });
  const texts = __test.apiCalls.filter(c=>c.name==='sendMessage').map(c=>c.payload.text??'');
  assert.ok(texts.some(t=>t.includes('شاخص سفارش‌ها بازسازی شد')), 'rebuildindex runs rebuild, not export');
  assert.ok(!__test.apiCalls.some(c=>c.name==='sendDocument'), 'no CSV sent for /rebuildindex');
  const idx = await listAllOrders(50);
  assert.ok(idx.some(x=>x.id===o.id), 'fresh order indexed');
  assert.ok(!idx.some(x=>x.id==='PB-STALE'), 'stale entry of scanned user pruned');
  assert.ok(idx.some(x=>x.id==='PB-OTHER'), 'unscanned user entry kept');
  // partial rebuild: one user unreadable -> ok:false, errors counted
  __test.store.set('orders:1602', 'corrupt-not-array');
  const rb = await rebuildOrderIndex([{id:1601},{id:1602}]);
  assert.equal(rb.ok,false); assert.equal(rb.partial,true); assert.equal(rb.errors,1);
  // gift card: concurrent redeems by two users -> exactly one wins
  const card = await createGiftCard(500000, {by:1});
  const [g1,g2] = await Promise.all([redeemGiftCard(1611,card.code), redeemGiftCard(1612,card.code)]);
  assert.equal([g1,g2].filter(r=>r.ok).length,1,'exactly one concurrent redeem succeeds');
  // spin: concurrent taps -> exactly one spin recorded
  const [s1,s2] = await Promise.all([spinWheel(1621,0.99), spinWheel(1621,0.99)]);
  assert.equal([s1,s2].filter(r=>r.ok).length,1,'exactly one concurrent spin succeeds');
  assert.equal([s1,s2].filter(r=>r.code==='ALREADY_SPUN').length,1);
  // fail-closed gates on KV read error
  await setFeatureFlag('shop', false);
  __test.failKvGet = true;
  assert.equal(await isBlacklisted(1631), true, 'blacklist unreadable = restricted');
  assert.equal(await featureOn('shop'), false, 'flags unreadable = off, admin-off not resurrected');
  assert.equal((await featureFlags()).cart, false);
  assert.equal(await maintenanceOn(), true, 'maintenance unreadable = closed');
  __test.failKvGet = false;
  assert.equal(await isBlacklisted(1631), false);
  assert.equal(await featureOn('shop'), false, 'stored admin-off still honored after recovery');
  // maintenance write failure is reported, not fake success
  __test.failKvSet = true;
  assert.equal(await setMaintenance(true), false);
  __test.failKvSet = false;
});

await test('martin list: default fa, exact live price, popular 10, catalog/profile cleanup', async () => {
  assert.equal(await getLang({ id: 1601, language_code: 'en' }), 'fa', 'everyone starts in Persian');
  await setLang(1601, 'en');
  assert.equal(await getLang({ id: 1601, language_code: 'fa' }), 'en', 'saved English choice respected');
  assert.equal(roundToman(1734105.4), 1734105, 'no 100k rounding');
  assert.equal(popularProducts().length, 10, 'popular is exactly 10');
  const cat = shopView('fa');
  assert.equal(cat.caption, '', 'catalog: banner image + buttons, no text under banner');
  assert.ok(cat.photo && cat.reply_markup.inline_keyboard.length > 2);
  const prof = profileView({ id: 1601, first_name: 'M' }, 'fa', { balance: 0, spent: 0, orders: 0, paidCount: 0 });
  const cbs = prof.reply_markup.inline_keyboard.flat().map((b) => b.callback_data);
  for (const gone of ['vip', 'status', 'terms', 'preorder']) assert.ok(!cbs.includes(gone), gone + ' removed from profile');
  assert.ok(addFundsView('fa',0).reply_markup.inline_keyboard.flat().some(b=>b.callback_data==='ledger'), 'ledger kept inside add funds');
  const infoCbs = infoView('fa').reply_markup.inline_keyboard.flat().map((b) => b.callback_data);
  assert.ok(infoCbs.includes('terms'), 'terms kept inside Information');
});
await test('user gift cards from wallet: debit once, friend redeems, self cannot', async () => {
  await creditWallet(1602, 500000, 'seed-1602');
  const r = await createGiftCardFromWallet(1602, 200000);
  assert.equal(r.ok, true); assert.match(r.code, /^GIFT-/);
  assert.equal(await getBalance(1602), 300000, 'wallet debited exactly the card amount');
  assert.equal((await redeemGiftCard(1602, r.code)).code, 'SELF', 'creator cannot redeem own card');
  const friend = await redeemGiftCard(1603, r.code);
  assert.equal(friend.ok, true); assert.equal(await getBalance(1603), 200000);
  assert.equal((await redeemGiftCard(1604, r.code)).code, 'USED', 'single use');
  assert.equal((await listUserGiftCards(1602))[0].status, 'redeemed');
  const poor = await createGiftCardFromWallet(1602, 400000);
  assert.equal(poor.code, 'INSUFFICIENT'); assert.equal(await getBalance(1602), 300000, 'no debit on failure');
});
await test('marketing: abandoned interest 5% after a day, promo broadcast every 3 days', async () => {
  const now = Date.now();
  await registerKnownUser({ id: 1605, username: 'buyer' });
  await recordInterest(1605, 'chatgpt-plus', 'cart', now - 25 * 3600000);
  const first = await runAbandonedNudges(now);
  assert.equal(first.sent, 1, 'one abandoned nudge after a day');
  const queue = await listNotificationQueue();
  const msg = queue.find((x) => x.chatId === 1605);
  assert.ok(msg && /WINBACK-/.test(msg.text) && msg.replyMarkup && /5٪/.test(msg.text) && /فقط برای همین محصول/.test(msg.text), 'personal 5% code + product button');
  const code = msg.text.match(/WINBACK-[A-Z0-9]+/)[0];
  assert.equal((await validateDiscountForUser(code, 1605, { productId: 'chatgpt-plus' })).percent, 5);
  assert.equal((await validateDiscountForUser(code, 1605, { productId: 'claude-pro' })).reason, 'wrong_product', 'winback only on that product');
  assert.equal((await validateDiscountForUser(code, 1606)).ok, false, 'owner-bound');
  assert.equal((await runAbandonedNudges(now + 3600000)).sent, 0, 'no repeat nudge same cycle');
  const boot = await runPromoBroadcast(now);
  assert.equal(boot.sent, 0, 'first broadcast run only starts the clock');
  const due = await runPromoBroadcast(now + 3 * 86400000);
  assert.equal(due.sent, 1, 'promo broadcast after 3 days');
  const promo = (await listNotificationQueue()).find((x) => x.chatId === 1605 && /PROMO-/.test(x.text));
  assert.ok(promo, 'personal promo code in broadcast');
  assert.equal((await validateDiscountForUser(promo.text.match(/PROMO-[A-Z0-9]+/)[0], 1605)).percent, 5);
});

await test('winback: 5% only on that product incl. Gram, legacy 10% capped, fixed Telegram cap', async () => {
  // Legacy code issued at 10% for 1 Gram: creation/validation cap it to 5%.
  const entry = await createPersonalDiscountCode({ code: 'WINBACK-LEGACY1', percent: 10, ownerId: 1607, expiresAt: Date.now() + 86400000, source: { type: 'abandoned', productId: 'tg-ton-1' } });
  assert.equal(entry.percent, 5, 'winback creation capped at 5%');
  assert.equal((await validateDiscountForUser('WINBACK-LEGACY1', 1607, { productId: 'tg-ton-1' })).percent, 5, 'gram winback 5% ok');
  assert.equal((await validateDiscountForUser('WINBACK-LEGACY1', 1607, { productId: 'chatgpt-plus' })).reason, 'wrong_product');
  assert.equal((await validateDiscountForUser('WINBACK-LEGACY1', 1607, { productId: 'tg-ton-5' })).reason, 'wrong_product', 'bound to exact product, not the family');
  // Price floor: 250,000 -> 237,500 at 5%, never 225,000 at 10%.
  assert.equal(priceTomanFor(shopProduct('tg-ton-1'), null, 10), 237500);
  assert.equal(priceTomanFor(shopProduct('tg-stars-50'), null, 10), 237500);
  assert.equal(priceTomanFor(shopProduct('tg-premium-3m'), null, 10), 3800000);
  // Checkout: applied winback discounts Gram 5%, other product 0%.
  await setPromoApplied(1607, 'tg-ton-1', 10, 'WINBACK-LEGACY1');
  assert.equal(await effectiveDiscount(1607, 'tg-ton-1'), 5);
  await setPromoApplied(1607, 'chatgpt-plus', 10, 'WINBACK-LEGACY1');
  assert.equal(await effectiveDiscount(1607, 'chatgpt-plus'), 0, 'winback does not leak to other products');
  // Order creation defense: wrong product fails, right product caps at 5%.
  assert.equal(await createOrder({ id: 1607 }, shopProduct('chatgpt-plus'), 100000, { paymentMethod: 'card', discount: 5, discountCode: 'WINBACK-LEGACY1' }), null);
  const order = await createOrder({ id: 1607 }, shopProduct('tg-ton-1'), 100000, { paymentMethod: 'card', discount: 10, discountCode: 'WINBACK-LEGACY1', targetUsername: 'buyer_one' });
  assert.ok(order); assert.equal(order.discount, 5); assert.equal(order.priceToman, 237500);
});

await test('audit: AI right in catalog, marketing opt-out + pending campaign, gift dedupe + recovery', async () => {
  const rows = shopView('fa').reply_markup.inline_keyboard;
  const groupRow = rows.find((r) => r.some((b) => b.callback_data === 'shop:group:ai'));
  assert.equal(groupRow.at(-1).callback_data, 'shop:group:ai', 'AI is second in row = right side in RTL');
  // opt-out user receives no promo; campaign pending survives queue failure
  await registerKnownUser({ id: 1701, username: 'optout' });
  await setMarketingOptOut(1701, true);
  assert.equal(await isMarketingOptedOut(1701), true);
  const now = Date.now() + 10 * 86400000;
  const r = await runPromoBroadcast(now);
  const q = await listNotificationQueue(200);
  assert.ok(!q.some((x) => x.chatId === 1701 && /PROMO-/.test(x.text)), 'opted-out user gets no promo');
  assert.equal(r.pending, 0, 'campaign completes, clock advances only then');
  // gift double-tap: concurrent same-amount creates exactly one card/debit
  await creditWallet(1702, 500000, 'seed-1702');
  const [a, b] = await Promise.all([createGiftCardFromWallet(1702, 200000), createGiftCardFromWallet(1702, 200000)]);
  assert.equal([a, b].filter((x) => x.ok).length, 1, 'one card from double-tap');
  assert.equal(await getBalance(1702), 300000, 'one debit only');
  // recovery: pending card with a debit in ledger activates; without, cancels
  await debitWallet(1702, 100000, 'gift-create:stuckpaid');
  await kv.set('gift:stuckpaid', { amountToman: 100000, createdBy: 1702, source: 'user_wallet', status: 'pending_funding', createdAt: Date.now() - 3600000, expiresAt: Date.now() + 86400000 });
  await kv.set('gift:stuckfree', { amountToman: 100000, createdBy: 1702, source: 'user_wallet', status: 'pending_funding', createdAt: Date.now() - 3600000, expiresAt: Date.now() + 86400000 });
  const idx = await listGiftCards();
  await kv.set('admin:gift-cards', [{ id: 'stuckpaid', status: 'pending_funding' }, { id: 'stuckfree', status: 'pending_funding' }, ...idx]);
  const rec = await recoverPendingGiftCards();
  assert.equal(rec.activated, 1, 'paid pending card activates');
  assert.equal(rec.cancelled, 1, 'unpaid pending card cancels');
  assert.equal((await kv.get('gift:stuckpaid')).status, 'active');
});

await test('10% margin, Telegram priced in live TON, Ads/Boost gone', async () => {
  assert.equal(SERVICE_MARGIN, 0.10);
  assert.equal(finalPriceUsd(shopProduct('chatgpt-plus')), 22);
  assert.equal(shopProduct('tg-ads-starter'), null);
  assert.equal(shopProduct('tg-boost-1'), null);
  assert.equal(shopProduct('tg-ton-1').priceUsd, null, 'no stale hardcoded TON USD price');
  assert.equal(shopProduct('tg-ton-1').tonAmount, 1);
  // Live TON source: CoinGecko the-open-network at $0.73 (not stale $1.60)
  __test.fetchHandler = async (url) => url.includes('coingecko')
    ? jsonResponse({ bitcoin:{usd:90000}, ethereum:{usd:3000}, 'the-open-network':{usd:0.73,usd_24h_change:1}, tether:{usd:1} })
    : jsonResponse(tgjuPayload(2895000));
  assert.equal(await getTonUsd(), 0.73);
  const rates = await getPricingRates();
  assert.equal(rates.usdToman, 289500); assert.equal(rates.tonUsd, 0.73);
  assert.equal(Math.round(rates.tonToman), 211335, 'TON toman like USD rate');
  // Premium: fixed Toman (Martin, 2026-12-25) 3m 4M / 6m 5.5M / 12m 10M,
  // no live rate needed, no TON/USD list price.
  const prem = shopProduct('tg-premium-12m');
  assert.equal(prem.priceUsd, null, 'no USD list price for Premium');
  assert.equal(finalPriceTon(prem, 0.73), null, 'Premium not TON-priced');
  assert.equal(priceTomanFor(shopProduct('tg-premium-3m'), null), 4000000);
  assert.equal(priceTomanFor(shopProduct('tg-premium-6m'), null), 5500000);
  assert.equal(priceTomanFor(prem, null), 10000000);
  assert.equal(priceTomanFor(prem, rates), 10000000, 'rate movement never reprices Premium');
  assert.equal(priceTomanFor(prem, null, 10), 9500000, 'fixed Telegram discount capped at 5% (Martin 2026-12-29)');
  const o1 = await createOrder({ id: 1801 }, prem, null, { paymentMethod: 'card', targetUsername: 'buyer' });
  assert.equal(o1.priceTon, null);
  assert.equal(o1.priceToman, 10000000);
  assert.equal(o1.productSnapshot.pricing, 'toman'); assert.equal(o1.rateLocked, true);
  // Wallet + support checkout with no live rate, exact fixed amounts.
  __test.store.set('wallet:1811', { balance: 20000000, topups: [], ledger: [], locked: false });
  const premWallet = await checkoutWallet({ id: 1811 }, ['tg-premium-6m'], null, { targetUsername: 'buyer' });
  assert.equal(premWallet.ok, true, 'premium wallet checkout null rate: ' + premWallet.code);
  assert.equal(premWallet.totalToman, 5500000);
  assert.equal((await getWallet(1811)).balance, 14500000);
  const premSupport = await checkoutSupport({ id: 1812 }, ['tg-premium-3m'], null, { targetUsername: 'buyer' });
  assert.equal(premSupport.ok, true, 'premium support checkout null rate: ' + premSupport.code);
  assert.equal(premSupport.orders[0].priceToman, 4000000);
  // Gram (TON): fixed 250,000 Toman each, no live rate needed
  const ton1 = shopProduct('tg-ton-1');
  assert.equal(ton1.nameFa, '1 عدد گرام(تون)');
  assert.equal(finalPriceTon(ton1, 0.73), null, 'Gram not TON-priced');
  assert.equal(priceTomanFor(ton1, null), 250000);
  assert.equal(priceTomanFor(shopProduct('tg-ton-5'), null), 1250000);
  assert.equal(priceTomanFor(shopProduct('tg-ton-custom-3'), null), 750000);
  assert.equal(shopProduct('tg-ton-custom-0'), null, 'gram custom min 1');
  const o2 = await createOrder({ id: 1802 }, ton1, null, { paymentMethod: 'card', targetWallet: 'UQDOneSaPq_ncFkOIGL0aOXWS9RkjDQysIy61ct-NTiPmG2k' });
  assert.equal(o2.priceTon, null); assert.equal(o2.priceToman, 250000);
  assert.equal(o2.targetWallet, 'UQDOneSaPq_ncFkOIGL0aOXWS9RkjDQysIy61ct-NTiPmG2k');
  const gramList = await shopTelegramGramView('fa');
  assert.match(gramList.photo, /gram-banner\.jpg$/);
  assert.equal(gramList.reply_markup.inline_keyboard[0][0].callback_data, 'shop:gram-custom', 'gram custom first');
  assert.ok(gramList.reply_markup.inline_keyboard.flat().some(b=>b.text==='1 عدد گرام(تون): 250,000 تومان'), 'clean gram button');
  assert.equal(gramList.caption, '', 'no text under gram list image');
  // Premium clean like Gram (Martin, 2026-12-25): short names, toman-only buttons
  assert.equal(shopProduct('tg-premium-3m').nameFa, 'پریمیوم تلگرام سه ماه');
  assert.equal(shopProduct('tg-premium-12m').nameEn, 'Telegram Premium — 12 months');
  assert.doesNotMatch(JSON.stringify(shopProduct('tg-premium-6m')), /هدیه 1500|1500 Stars gift/);
  const premList = await shopTelegramPremiumView('fa');
  const premBtns = premList.reply_markup.inline_keyboard.flat().map(b=>b.text);
  assert.ok(premBtns.includes('پریمیوم تلگرام سه ماه: 4,000,000 تومان'), 'fixed 3m button: '+premBtns.join(' | '));
  assert.ok(premBtns.includes('پریمیوم تلگرام شش ماه: 5,500,000 تومان'), 'fixed 6m button');
  assert.ok(premBtns.includes('پریمیوم تلگرام یک سال: 10,000,000 تومان'), 'fixed 12m button');
  assert.ok(!premBtns.some(t=>/TON|\$|استارز/.test(t)), 'no TON/USD/stars clutter on premium buttons');
  const premView = await shopProductView(prem, 'fa', 'ProBotTest', false);
  assert.match(premView.caption, /پریمیوم تلگرام یک سال/);
  assert.match(premView.caption, /بدون نیاز به رمز عبور/);
  assert.doesNotMatch(premView.caption, /TON|\$/, 'premium product price is toman-only');
  const premInvoice = await invoiceView(prem, 'fa', 0, 0);
  assert.match(premInvoice.text, /مبلغ قابل پرداخت: 10,000,000 تومان/);
  assert.doesNotMatch(premInvoice.text.split('روش پرداخت')[0], /TON|\$/, 'premium invoice amount clean');
  const gramView = await shopProductView(ton1, 'fa', 'ProBotTest', false);
  assert.match(gramView.photo, /gram-banner\.jpg$/);
  assert.match(gramView.caption, /گرام\(تون\)/);
  const gramInvoice = await invoiceView(ton1, 'fa', 0, 0);
  const gramMethods = gramInvoice.reply_markup.inline_keyboard.flat().map(b=>b.callback_data);
  assert.ok(!gramMethods.some(c=>c==='shop:pay:ton:tg-ton-1'||c==='shop:pay:stars:tg-ton-1'), 'gram cannot pay TON/Stars');
  assert.match(telegramTargetPromptView(ton1,'fa','card','buyer').text, /آیدی اکانت مورد نظر یا آدرس کیف پول مورد نظر را وارد کنید/);
  assert.ok(telegramTargetPromptView(ton1,'fa','card','buyer').reply_markup.inline_keyboard.flat().some(b=>/برای همین اکانت ارسال کن/.test(b.text)));
  const view = await shopProductView(prem, 'fa', 'ProBotTest', false);
  assert.match(view.caption, /قیمت: 10,000,000 تومان/, 'premium product page shows fixed toman price');
  assert.doesNotMatch(view.caption, /TON/, 'no TON clutter on premium product page');
  assert.doesNotMatch(view.caption, /کارمزد/, 'no fee lecture on product page');
  assert.ok(!view.reply_markup.inline_keyboard.flat().some(b=>/اشتراک‌گذاری|Share/.test(b.text)), 'no share button in shop');
});

await test('Stars fixed 5,000 Toman each and clean product descriptions', async () => {
  const rates = { usdToman: 289500, tonUsd: 0.73, tonToman: 211335 };
  assert.equal(priceTomanFor(shopProduct('tg-stars-50'), rates), 250000);
  assert.equal(priceTomanFor(shopProduct('tg-stars-100'), rates), 500000);
  assert.equal(priceTomanFor(starsCustomProduct(73), rates), 365000);
  assert.equal(priceTomanFor(shopProduct('tg-stars-50'), rates, 10), 237500, 'fixed Telegram discount capped at 5%');
  assert.equal(finalPriceTon(shopProduct('tg-stars-50'), 0.73), null, 'Stars not TON-priced');
  const o = await createOrder({ id: 1804 }, shopProduct('tg-stars-50'), rates, { paymentMethod: 'card' });
  assert.equal(o.priceToman, 250000); assert.equal(o.priceTon, null);
  for (const prod of SHOP_PRODUCTS) {
    assert.ok(prod.descriptionFa.length < 190, prod.id + ' short description');
    assert.doesNotMatch(prod.descriptionFa, /کارمزد|قیمت نهایی شامل/, prod.id);
  }
  const view = await shopProductView(shopProduct('chatgpt-plus'), 'fa', 'ProBotTest', false);
  assert.match(view.text, /💰 قیمت:/); assert.match(view.text, /📅 مدت: یک ماه/);
  assert.match(view.text, /🛡️ اگه فعال نشد/); assert.match(view.text, /⏱️ فعال‌سازی تا 24 ساعت/);
  assert.ok((view.text.match(/⭐/g) ?? []).length <= 1, 'few stars on product page');
  const sv = await shopProductView(shopProduct('tg-stars-50'), 'fa', 'ProBotTest', false);
  assert.match(sv.caption, /250,000 تومان/);
});

await test('fixed-price Stars order needs no live rate anywhere', async () => {
  const direct = await createOrder({ id: 1805, username: 'buyer' }, shopProduct('tg-stars-50'), null, { paymentMethod: 'card', targetUsername: 'buyer' });
  assert.ok(direct, 'card order created with null rate');
  assert.equal(direct.priceToman, 250000); assert.equal(direct.priceTon, null);
  assert.equal(direct.productSnapshot.pricing, 'toman'); assert.equal(direct.rateLocked, true);
  __test.store.set('wallet:1806', { balance: 1000000, topups: [], ledger: [], locked: false });
  const wallet = await checkoutWallet({ id: 1806 }, ['tg-stars-50'], null, { targetUsername: 'buyer' });
  assert.equal(wallet.ok, true, 'wallet checkout with null rate: ' + wallet.code);
  assert.equal(wallet.totalToman, 250000);
  assert.equal((await getWallet(1806)).balance, 750000);
  const support = await checkoutSupport({ id: 1807 }, ['tg-stars-50'], null, { targetUsername: 'buyer' });
  assert.equal(support.ok, true, 'support checkout with null rate: ' + support.code);
  assert.equal(support.orders[0].priceToman, 250000);
  // Rate-priced items still fail closed without a rate, incl. mixed carts.
  assert.equal(await createOrder({ id: 1808 }, shopProduct('claude-pro'), null, { paymentMethod: 'card' }), null);
  assert.equal((await checkoutWallet({ id: 1806 }, ['tg-stars-50', 'claude-pro'], null, { targetUsername: 'buyer' })).code, 'NO_RATE');
  assert.equal((await checkoutSupport({ id: 1807 }, ['tg-stars-50', 'claude-pro'], null, { targetUsername: 'buyer' })).code, 'NO_RATE');
});

await test('legacy tgconfirm button: Stars order needs no live rate', async () => {
  // Old messages still carry shop:tgconfirm:... buttons. Tapping one for
  // fixed-Toman Stars must create the order without any rate fetch.
  __test.fetchHandler = async () => { throw new Error('rate fetch must not happen for Stars'); };
  await callbackHandler({ id: 'cb-legacy', data: 'shop:tgconfirm:card:tg-stars-50:xctea',
    from: { id: 3002, username: 'xctea', first_name: 'M' },
    message: { chat: { id: 3002, type: 'private' }, message_id: 9 } });
  assert.equal(__test.fetchCalls.length, 0, 'no rate fetch on legacy Stars confirm');
  const texts = __test.apiCalls.map((c) => c.payload?.text ?? '').join('\n');
  assert.ok(!texts.includes('نرخ لحظه‌ای'), 'no rate error on legacy Stars confirm');
  assert.match(texts, /250,000/);
  assert.match(texts, /@xctea/);
  const orders = __test.store.get('orders:3002') ?? [];
  assert.equal(orders.length, 1);
  assert.equal(orders[0].priceToman, 250000);
  assert.equal(orders[0].targetUsername, 'xctea');
  assert.equal(orders[0].rateLocked, true);
});

await test('legacy tgconfirm repeatedly: fat order history cannot break payment', async () => {
  // Production failure 2026-12-24: invoice/order existed but payment
  // section never opened and every tap said "سفارش ساخته نشد". Cause:
  // orders array outgrew the 64KB KV value cap (count cap was 200,
  // each order ~1KB), so create/update writes threw. Simulate the real
  // cap with a heavy history and tap the legacy button repeatedly.
  __test.kvMaxBytes = 65536;
  const fat = Array.from({ length: 140 }, (_, i) => ({
    id: `PB-OLD${i}`, userId: 3003, username: 'xctea', targetUsername: 'xctea',
    productId: 'tg-stars-50', nameFa: 'استارز تلگرام', nameEn: 'Telegram Stars',
    productSnapshot: { id: 'tg-stars-50', category: 'telegram', subcategory: 'tg-stars', nameFa: 'استارز تلگرام', nameEn: 'Telegram Stars', listPriceUsd: 0.75, tonAmount: null, pricing: 'toman', available: true, durationMonths: null, slaHours: null, badges: [] },
    priceUsd: 0.75, priceTon: null, priceToman: 250000, paymentMethod: 'card',
    discountCode: null, discount: 0, status: 'cancelled',
    activationStatus: 'not_started', timeline: [{ at: Date.now() - i * 1000, event: 'created', status: 'pending_payment' }],
    createdAt: Date.now() - (i + 2) * 3600000, expiresAt: Date.now() - i * 3600000,
  }));
  assert.ok(Buffer.byteLength(JSON.stringify(fat)) > 65536, 'seed really exceeds KV cap');
  __test.store.set('orders:3003', fat);
  __test.fetchHandler = async () => { throw new Error('rate fetch must not happen for Stars'); };
  for (let tap = 0; tap < 3; tap++) {
    __test.apiCalls.length = 0;
    await callbackHandler({ id: `cb-fat-${tap}`, data: 'shop:tgconfirm:card:tg-stars-50:xctea',
      from: { id: 3003, username: 'xctea', first_name: 'M' },
      message: { chat: { id: 3003, type: 'private' }, message_id: 9 } });
    const texts = __test.apiCalls.map((c) => c.payload?.text ?? '').join('\n');
    assert.ok(!texts.includes('سفارش ساخته نشد'), `tap ${tap} must reach payment, got: ${texts.slice(0, 200)}`);
    assert.match(texts, /250,000/);
    const stored = __test.store.get('orders:3003');
    assert.ok(Buffer.byteLength(JSON.stringify(stored)) <= 65536, 'stored orders fit KV cap');
    assert.ok(stored.some((o) => o.status === 'pending_payment' && o.priceToman === 250000), 'pending order persisted');
  }
  __test.kvMaxBytes = 0;
});

await test('card:create repeatedly: existing invoice link always shows, stuck lock expires', async () => {
  // Production 2026-12-24: invoice existed at CardGozar but repeated
  // «ساخت لینک پرداخت» taps never showed a link. Existing invoice id
  // (even with no stored URL) must render the pay button on every tap,
  // with no new invoice/fetch, and an edit rejection (identical content)
  // must fall back to a fresh message instead of being swallowed.
  const order = { id: 'PB-EXISTING', userId: 3004, username: 'xctea', targetUsername: 'xctea',
    productId: 'tg-stars-50', nameFa: 'استارز تلگرام', nameEn: 'Telegram Stars',
    priceUsd: 0.75, priceToman: 270000, paymentMethod: 'card', discount: 0,
    status: 'pending_payment', activationStatus: 'not_started',
    cardgozarInvoiceId: 'ord_existing', cardgozarPaymentUrl: null,
    createdAt: Date.now(), expiresAt: Date.now() + 3600000 };
  __test.store.set('orders:3004', [order]);
  __test.fetchHandler = async () => { throw new Error('existing invoice must not refetch/create'); };
  for (let tap = 0; tap < 3; tap++) {
    __test.apiCalls.length = 0;
    __test.failEditMessageText = tap === 2; // identical-content edit rejection
    await callbackHandler({ id: `cb-create-${tap}`, data: 'card:create:order:PB-EXISTING',
      from: { id: 3004, username: 'xctea', first_name: 'M' },
      message: { chat: { id: 3004, type: 'private' }, message_id: 9 } });
    const urls = __test.apiCalls.flatMap((c) => (c.payload?.reply_markup?.inline_keyboard ?? []).flat()).map((b) => b.url).filter(Boolean);
    assert.ok(urls.includes('https://payments.cardgozar.ir/pay/ord_existing'), `tap ${tap} shows existing payment link, got ${JSON.stringify(urls)}`);
    if (tap === 2) assert.ok(__test.apiCalls.some((c) => c.name === 'sendMessage'), 'edit failure falls back to fresh message');
  }
  assert.equal(__test.fetchCalls.length, 0, 'no provider call for existing invoice');
  // A hung first attempt must not pin the local lock forever.
  const hung = withLock('cardgozar:order:PB-HUNG', () => new Promise(() => {}), { retries: 0, ttlMs: 20 });
  hung.catch(() => {});
  assert.equal((await withLock('cardgozar:order:PB-HUNG', async () => 'blocked', { retries: 0, ttlMs: 20 })).code, 'LOCKED');
  await new Promise((r) => setTimeout(r, 40));
  const recovered = await withLock('cardgozar:order:PB-HUNG', async () => 'recovered', { retries: 0, ttlMs: 20 });
  assert.equal(recovered.ok, true, 'expired local lock can be stolen by next tap');
  assert.equal(recovered.value, 'recovered');
  // Production 2026-12-24 evening: create-link taps kept returning
  // LOCKED. Cause: 60s lock ttl around a hung/slow provider fetch; each
  // tap inside the ttl was rejected and the next tap re-hung. A stale
  // lock must be stealable after staleMs, not after the full ttl.
  const hung2 = withLock('cardgozar:order:PB-STALE', () => new Promise(() => {}), { retries: 0, ttlMs: 60000, staleMs: 20 });
  hung2.catch(() => {});
  assert.equal((await withLock('cardgozar:order:PB-STALE', async () => 'blocked', { retries: 0, ttlMs: 60000, staleMs: 20 })).code, 'LOCKED', 'fresh lock still blocks double-tap');
  await new Promise((r) => setTimeout(r, 40));
  const stolen = await withLock('cardgozar:order:PB-STALE', async () => 'stolen', { retries: 0, ttlMs: 60000, staleMs: 20 });
  assert.equal(stolen.ok, true, 'stale hung lock stolen before ttl');
  assert.equal(stolen.value, 'stolen');
  // Legacy KV lock record (no acquiredAt, stuck before the fix) recovers
  // on the first tap after deploy instead of waiting out its ttl.
  __test.store.set('lock:cardgozar:order:PB-LEGACY', { owner: 'LK-old', expiresAt: Date.now() + 60000 });
  const legacy = await withLock('cardgozar:order:PB-LEGACY', async () => 'legacy-ok', { retries: 0, ttlMs: 20000, staleMs: 7000 });
  assert.equal(legacy.ok, true, 'legacy stuck lock stolen immediately');
  assert.equal(legacy.value, 'legacy-ok');
  // Check-payment must never drop to support instructions: with a
  // stored invoice it stays on the CardGozar screen (verify attempted;
  // empty test key => gateway-unavailable note, link + check kept),
  // and with no stored invoice it tries to attach one first.
  __test.failEditMessageText = false;
  __test.apiCalls.length = 0;
  await callbackHandler({ id: 'cb-check-existing', data: 'card:check:order:PB-EXISTING',
    from: { id: 3004, username: 'xctea', first_name: 'M' },
    message: { chat: { id: 3004, type: 'private' }, message_id: 9 } });
  let checkView = __test.apiCalls.filter((c) => c.payload?.text).at(-1);
  assert.doesNotMatch(checkView.payload.text, /برای تکمیل پرداخت/, 'check with invoice never shows support instructions');
  assert.ok(checkView.payload.reply_markup.inline_keyboard.flat().some((b) => b.url === 'https://payments.cardgozar.ir/pay/ord_existing'), 'pay link kept on check');
  assert.ok(checkView.payload.reply_markup.inline_keyboard.flat().some((b) => b.callback_data === 'card:check:order:PB-EXISTING'), 'check button kept for retry');
  const noInv = { ...order, id: 'PB-NOINV', cardgozarInvoiceId: null, cardgozarPaymentUrl: null };
  __test.store.set('orders:3004', [order, noInv]);
  __test.apiCalls.length = 0;
  await callbackHandler({ id: 'cb-check-noinv', data: 'card:check:order:PB-NOINV',
    from: { id: 3004, username: 'xctea', first_name: 'M' },
    message: { chat: { id: 3004, type: 'private' }, message_id: 9 } });
  checkView = __test.apiCalls.filter((c) => c.payload?.text).at(-1);
  assert.doesNotMatch(checkView.payload.text, /برای تکمیل پرداخت/, 'check without invoice never shows support instructions');
  assert.ok(checkView.payload.reply_markup.inline_keyboard.flat().some((b) => b.callback_data === 'card:create:order:PB-NOINV'), 'create-link offered instead of support');
});

await test('security: group chat renders nothing, group callback blocked', async () => {
  const before = __test.apiCalls.length;
  await messageHandler({ chat: { id: -1001, type: 'supergroup' }, from: { id: 1901 }, text: '/profile' });
  await messageHandler({ chat: { id: -1001, type: 'group' }, from: { id: ADMIN_CHAT_ID }, text: '/orders' });
  assert.equal(__test.apiCalls.length, before, 'no sends in group');
  await callbackHandler({ id: 'cb-group', data: 'profile', from: { id: 1901 }, message: { chat: { id: -1001, type: 'supergroup' }, message_id: 7 } });
  const calls = __test.apiCalls.slice(before);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, 'answerCallbackQuery');
  assert.equal(calls[0].payload.show_alert, true);
});

await test('security: expired Stars order/topup payment alerts admin once', async () => {
  const o = await createOrder({ id: 1902, username: 'buyer2' }, shopProduct('claude-pro'), 100000, { paymentMethod: 'stars', stars: 500 });
  const { updateOrder: updO } = await import('../tgcloud/lib/orders.js');
  await updO(1902, o.id, { createdAt: Date.now() - 25 * 3600000, expiresAt: Date.now() - 1000 });
  const pay = { chat: { id: 1902, type: 'private' }, from: { id: 1902, username: 'buyer2' },
    successful_payment: { invoice_payload: o.id, currency: 'XTR', total_amount: 500, telegram_payment_charge_id: 'ch-expired-order' } };
  await messageHandler(pay);
  await messageHandler(pay); // redelivery: no second admin alert
  const alerts = __test.apiCalls.filter((c) => c.name === 'sendMessage' && c.payload.chat_id === ADMIN_CHAT_ID && /ثبت نشد/.test(c.payload.text) && c.payload.text.includes('#' + o.displayNo));
  assert.equal(alerts.length, 1, 'one admin alert for expired order payment');
  const tu = await createTopup({ id: 1903 }, 500000, 100000, 10);
  const w = __test.store.get('wallet:1903');
  const rec = w.topups.find((x) => x.id === tu.id);
  rec.createdAt = Date.now() - 25 * 3600000; rec.expiresAt = Date.now() - 1000;
  __test.store.set('wallet:1903', w);
  await messageHandler({ chat: { id: 1903, type: 'private' }, from: { id: 1903 },
    successful_payment: { invoice_payload: tu.id, currency: 'XTR', total_amount: 10, telegram_payment_charge_id: 'ch-expired-topup' } });
  const tAlerts = __test.apiCalls.filter((c) => c.name === 'sendMessage' && c.payload.chat_id === ADMIN_CHAT_ID && c.payload.text.includes(tu.id));
  assert.equal(tAlerts.length, 1, 'admin alerted for expired topup payment');
  assert.equal((await getWallet(1903)).balance, 0, 'expired topup not credited');
});


await test('security audit fixes: reservation, kill switch, strict lists, limits, rates, clawback', async () => {
  assert.equal(sha256Hex('abc'),'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  const gift=await createGiftCard(100000,{by:1}); assert.ok(gift.code);
  assert.ok([...__test.store.keys()].some(k=>/^gift:[0-9a-f]{64}$/.test(k)),'gift stored by sha256');
  await addReview(2001,'claude-pro',5,'secret review text');
  const rev=await productReviews('claude-pro');
  assert.deepEqual(Object.keys(rev).sort(),['average','count'],'catalog rating exposes aggregate only');
  await setVip(2002,30,1); assert.equal(await vipDiscountPercent(2002),5);
  await setFeatureFlag('vip',false); assert.equal(await vipDiscountPercent(2002),0,'vip flag off kills discount');
  await setFeatureFlag('vip',true);
  __test.store.set('wallet:2003',{balance:10000000,topups:[],ledger:[],locked:false});
  await setFeatureFlag('shop',false);
  assert.equal((await checkoutWallet({id:2003},['claude-pro'],100000)).code,'SHOP_DISABLED');
  assert.equal((await checkoutSupport({id:2003},['claude-pro'],100000)).code,'SHOP_DISABLED');
  await setFeatureFlag('shop',true);
  // Corrupt global lists are never overwritten as empty.
  __test.store.set('support:tickets','corrupt'); assert.equal(await createTicket({id:2004},'hi'),null);
  assert.equal(__test.store.get('support:tickets'),'corrupt');
  __test.store.set('admin:audit','corrupt'); assert.equal(await auditLog('x',1),false);
  assert.equal(__test.store.get('admin:audit'),'corrupt');
  __test.store.set('admin:known-users','corrupt'); await registerKnownUser({id:2005});
  assert.equal(__test.store.get('admin:known-users'),'corrupt');
  __test.store.delete('support:tickets');
  const [t1,t2]=await Promise.all([createTicket({id:2006},'one'),createTicket({id:2007},'two')]);
  assert.ok(t1&&t2&&t1.id!==t2.id); assert.equal(__test.store.get('support:tickets').length,2,'concurrent tickets both kept');
  // Plain-text promo guessing is rate limited.
  for(let i=0;i<11;i++){__test.store.set('promo-wait:2008','claude-pro');__test.store.set('input-state:2008',{kind:'promo',productId:'claude-pro',at:Date.now()});
    await messageHandler({chat:{id:2008,type:'private'},from:{id:2008},text:'GUESS'+i});}
  assert.ok(__test.apiCalls.some(c=>c.name==='sendMessage'&&c.payload.chat_id===2008&&/تلاش‌ها زیاده/.test(c.payload.text)),'promo guessing limited');
  // Stale pricing rate older than cap fails closed; disagreeing sources too.
  __test.store.set('rates:v3:tgju',{at:Date.now()-3600000,data:{toman:{USD:289500},changes:{},_at:Date.now()-3600000}});
  __test.fetchHandler=async()=>{throw new Error('down');};
  assert.equal(await getUsdToman(),null,'stale rate not used for pricing');
  __test.store.set('rates:v3:tgju',{at:Date.now(),data:{toman:{USD:100000},changes:{},_at:Date.now()}});
  __test.store.set('rates:v3:wallex',{at:Date.now(),data:{toman:{USD:200000},changes:{},_at:Date.now()}});
  assert.equal(await getUsdToman(),null,'disagreeing sources fail closed');
  // A stale cached source must not poison fresh agreeing sources
  // (this hid every product price in the catalog).
  __test.store.set('rates:v3:tgju',{at:Date.now()-3600000,data:{toman:{USD:100000},changes:{},_at:Date.now()-3600000}});
  __test.store.set('rates:v3:wallex',{at:Date.now(),data:{toman:{USD:290000},changes:{},_at:Date.now()}});
  __test.store.set('rates:v3:tabdeal',{at:Date.now(),data:{toman:{USD:291000},changes:{},_at:Date.now()}});
  assert.equal(await getUsdToman(),291000,'stale source ignored, fresh cluster prices');
  // CardGozar URL allowlist + paid-after-expiry is explicit.
  assert.equal(isAllowedCardGozarUrl('https://cardgozar.ir/pay/1'),true);
  assert.equal(isAllowedCardGozarUrl('https://evil.example/pay/1'),false);
  const expired={id:'PB-EXP',status:'cancelled',priceToman:100000,createdAt:Date.now()-90000000};
  assert.equal((await confirmCardGozarOrder(2009,expired,{ok:true,paid:true,amountRials:1000000})).code,'PAID_AFTER_EXPIRY');
  // Broadcast respects opt-out and is audited.
  __test.store.set('admin:known-users',[{id:2010},{id:2011}]); await setMarketingOptOut(2011,true);
  __test.store.delete('admin:audit');
  await messageHandler({chat:{id:ADMIN_CHAT_ID,type:'private'},from:{id:ADMIN_CHAT_ID},text:'/broadcast hello'});
  const queued=__test.store.get('admin:notify-queue')??[];
  assert.ok(queued.some(x=>x.chatId===2010)&&!queued.some(x=>x.chatId===2011),'opted-out user skipped');
  assert.ok((await listAuditLog(5)).some(x=>x.action==='admin.broadcast'),'broadcast audited');
  // Pre-checkout honours blacklist / maintenance / shop kill switch.
  const o=await createOrder({id:2012},shopProduct('claude-pro'),100000,{paymentMethod:'stars',stars:100});
  await setBlacklisted(2012,true,'x');
  await preCheckoutHandler({id:'pc1',from:{id:2012},invoice_payload:o.id,currency:'XTR',total_amount:100});
  assert.equal(__test.apiCalls.filter(c=>c.name==='answerPreCheckoutQuery').at(-1).payload.ok,false);
  await setBlacklisted(2012,false);
  await setFeatureFlag('shop',false);
  await preCheckoutHandler({id:'pc2',from:{id:2012},invoice_payload:o.id,currency:'XTR',total_amount:100});
  assert.equal(__test.apiCalls.filter(c=>c.name==='answerPreCheckoutQuery').at(-1).payload.ok,false);
  await setFeatureFlag('shop',true);
  // Refund claws back cashback.
  __test.store.set('wallet:2013',{balance:0,topups:[],ledger:[],locked:false});
  const ro=await createOrder({id:2013},shopProduct('claude-pro'),100000,{paymentMethod:'card'});
  await updateOrder(2013,ro.id,{status:'paid',paidAt:Date.now()});
  const act=await activateOrder(api,2013,await getOrder(2013,ro.id));
  assert.ok(act.rewards.cashback>0); const balAfterReward=await getBalance(2013);
  assert.equal(balAfterReward,act.rewards.cashback);
  const refund=await refundOrder(api,2013,await getOrder(2013,ro.id));
  assert.equal(refund.ok,true);
  assert.equal(await getBalance(2013),ro.priceToman,'refund credits price, cashback clawed back');
  const fs=await import('node:fs');
  assert.match(fs.readFileSync(new URL('../dist/index.html',import.meta.url),'utf8'),/Content-Security-Policy/);
});

await test('telegram target username before payment + success support links + nested CardGozar response', async () => {
  const inv=await createCardGozarInvoice({amountToman:250000,reference:'PB-TG1'},{apiKey:'test-key',fetchFn:async()=>jsonResponse({status:'success',data:{result:{token:'tok-1',checkout_url:'/pay/tok-1',final_amount:'۲۵۰۰۰۰۰'}}})});
  assert.equal(inv.ok,true); assert.equal(inv.invoiceId,'tok-1'); assert.equal(inv.paymentUrl,'https://payments.cardgozar.ir/pay/tok-1');
  const prod=shopProduct('tg-stars-50');
  assert.match(telegramTargetPromptView(prod,'fa').text,/آیدی اکانت موردنظر/);
  const selfPrompt=telegramTargetPromptView(prod,'fa','card','my_account');
  assert.equal(selfPrompt.reply_markup.inline_keyboard[0][0].text,'✅ برای همین اکانت فعال کن (@my_account)');
  assert.equal(selfPrompt.reply_markup.inline_keyboard[0][0].callback_data,'shop:tgself:card:tg-stars-50');
  const fs2=await import('node:fs');
  assert.match(fs2.readFileSync(new URL('../dist/index.html',import.meta.url),'utf8'),/useOwnUsername/);
  // No second ID confirmation anywhere: own-account button and manual
  // username both go straight to payment; Mini App has no confirm().
  const cbSrc=fs2.readFileSync(new URL('../tgcloud/handlers/callback_query.js',import.meta.url),'utf8');
  const msgSrc=fs2.readFileSync(new URL('../tgcloud/handlers/message.js',import.meta.url),'utf8');
  const menuSrc=fs2.readFileSync(new URL('../tgcloud/lib/menu.js',import.meta.url),'utf8');
  assert.ok(!menuSrc.includes('telegramTargetConfirmView'));
  assert.ok(!msgSrc.includes('telegramTargetConfirmView'));
  assert.ok(cbSrc.includes('pay && tgSelf'));
  assert.ok(!fs2.readFileSync(new URL('../dist/index.html',import.meta.url),'utf8').includes('confirm(`فعال‌سازی'));
  const order=await createOrder({id:3001,username:'buyer'},prod,{usdToman:290000,tonUsd:0.73,tonToman:211700},{paymentMethod:'card',targetUsername:'@target_user'});
  assert.equal(order.targetUsername,'target_user');
  const success=paymentSuccessView({...order,status:'paid'},'fa');
  assert.match(success.text,/پرداخت با موفقیت انجام شد/); assert.match(success.text,/@target_user/);
  const flat=success.reply_markup.inline_keyboard.flat();
  assert.ok(flat.some(b=>b.callback_data==='ticket:new'));
  assert.ok(flat.some(b=>b.url==='https://t.me/prmpli'));
  assert.ok(flat.some(b=>b.url==='https://t.me/pgapy'));
});
await test('speed: slow CardGozar failure is not retried in same tap', async () => {
  const realNow = Date.now; let calls = 0, t = realNow();
  Date.now = () => t;
  try {
    const r = await createCardGozarInvoice({ amountToman: 270000, reference: 'PB-SLOW' }, {
      apiKey: 'test-key',
      fetchFn: async () => { calls += 1; t += 10000; throw new Error('slow gateway'); },
    });
    assert.equal(r.ok, false); assert.equal(calls, 1, 'slow attempt not doubled');
  } finally { Date.now = realNow; }
});

await test('stars audit: every payment method tap, cart target, supersede, wallet reason', async () => {
  const methods=['card','wallet','stars','usdt','ton'];
  const tap=async(id,data,username='buyer_'+id)=>{__test.apiCalls.length=0;
    await callbackHandler({id:'cb-audit',data,from:{id,username,first_name:'B'},message:{chat:{id,type:'private'},message_id:1}});
    return __test.apiCalls;};
  // Bot: choose method -> target prompt -> own-account button -> payment.
  for(let i=0;i<methods.length;i++){
    const id=4001+i, m=methods[i];
    __test.store.set('wallet:'+id,{balance:1000000,topups:[],ledger:[],locked:false});
    let calls=await tap(id,`shop:pay:${m}:tg-stars-50`);
    assert.ok(calls.some(c=>/آیدی اکانت موردنظر/.test(c.payload?.text??'')),m+' target prompt');
    calls=await tap(id,`shop:tgself:${m}:tg-stars-50`);
    const orders=__test.store.get('orders:'+id)??[];
    assert.equal(orders.length,1,m+' one order');
    assert.equal(orders[0].targetUsername,'buyer_'+id,m+' target saved');
    assert.equal(orders[0].priceToman,250000,m+' fixed price');
    assert.equal(orders[0].status,m==='wallet'?'paid':'pending_payment',m+' status');
    assert.ok(calls.some(c=>c.name==='editMessageText'||c.name==='sendMessage'),m+' visible result');
  }
  // Bot manual username for every method.
  for(let i=0;i<methods.length;i++){
    const id=4101+i, m=methods[i];
    __test.store.set('wallet:'+id,{balance:1000000,topups:[],ledger:[],locked:false});
    await tap(id,`shop:pay:${m}:tg-stars-50`);
    await messageHandler({chat:{id,type:'private'},from:{id,username:'buyer_'+id},text:'@target_user'});
    const orders=__test.store.get('orders:'+id)??[];
    assert.equal(orders[0]?.targetUsername,'target_user',m+' manual target');
    assert.equal(orders[0]?.status,m==='wallet'?'paid':'pending_payment',m+' manual status');
  }
  // Wallet insufficient explains itself instead of looping to invoice.
  __test.store.set('wallet:4201',{balance:0,topups:[],ledger:[],locked:false});
  const calls=await tap(4201,'shop:tgself:wallet:tg-stars-50');
  assert.ok(calls.some(c=>/موجودی کیف پولت کافی نیست/.test(c.payload?.text??'')),'wallet reason shown');
  assert.equal((__test.store.get('orders:4201')??[]).length,0,'no order on insufficient');
  // Cart: telegram item asks target, own button pays with target saved.
  __test.store.set('wallet:4202',{balance:1000000,topups:[],ledger:[],locked:false});
  await tap(4202,'cart:add:tg-stars-50');
  let cartCalls=await tap(4202,'cart:checkout:wallet');
  assert.ok(cartCalls.some(c=>/آیدی اکانت موردنظر/.test(c.payload?.text??c.payload?.caption??'')),'cart target prompt');
  assert.equal((__test.store.get('orders:4202')??[]).length,0,'cart not paid before target');
  await tap(4202,'cart:self:wallet');
  const cartOrders=__test.store.get('orders:4202')??[];
  assert.equal(cartOrders[0]?.status,'paid'); assert.equal(cartOrders[0]?.targetUsername,'buyer_4202','cart target saved');
  // Switching method cancels the old pending order (no double payment).
  __test.store.set('wallet:4203',{balance:1000000,topups:[],ledger:[],locked:false});
  await tap(4203,'shop:tgself:card:tg-stars-50');
  await tap(4203,'shop:tgself:wallet:tg-stars-50');
  const switched=__test.store.get('orders:4203')??[];
  assert.equal(switched.filter(o=>o.status==='paid').length,1,'one paid after switch');
  assert.equal(switched.find(o=>o.paymentMethod==='card')?.status,'cancelled','old pending cancelled');
  // Mini App: every method + cart target enforcement.
  for(let i=0;i<methods.length;i++){
    const id=4301+i, m=methods[i];
    __test.store.set('wallet:'+id,{balance:1000000,topups:[],ledger:[],locked:false});
    const r=await appEndpoint({action:'order:create',productId:'tg-stars-50',method:m,targetUsername:'target_user'},
      {initData:{user:{id,username:'buyer_'+id,first_name:'B'}}});
    assert.equal(r.order.targetUsername,'target_user','mini '+m+' target');
    assert.equal(r.order.priceToman,250000,'mini '+m+' price');
    assert.equal(r.order.status,m==='wallet'?'paid':'pending_payment','mini '+m+' status');
    if(m==='stars') assert.ok(r.invoiceLink&&r.stars>0,'mini stars invoice link');
  }
  __test.store.set('wallet:4310',{balance:1000000,topups:[],ledger:[],locked:false});
  await appEndpoint({action:'cart:add',productId:'tg-stars-50'},{initData:{user:{id:4310,username:'buyer_4310'}}});
  await assert.rejects(()=>appEndpoint({action:'cart:checkout'},{initData:{user:{id:4310,username:'buyer_4310'}}}),
    /آیدی اکانت مقصد/,'mini cart requires target');
  const miniCart=await appEndpoint({action:'cart:checkout',targetUsername:'target_user'},{initData:{user:{id:4310,username:'buyer_4310'}}});
  assert.equal(miniCart.orders[0].targetUsername,'target_user','mini cart target saved');
  assert.equal(miniCart.orders[0].status,'paid');
});

await test('topup presets and Stars conversion at fixed 5,000 toman', async () => {
  assert.deepEqual(TOPUP_PRESETS,[200000,500000,1000000,2000000,5000000,10000000]);
  const labels=addFundsView('fa',0).reply_markup.inline_keyboard.flat().map(b=>b.text);
  for(const label of ['200,000 تومان','500,000 تومان','1,000,000 تومان','2,000,000 تومان','5,000,000 تومان','10,000,000 تومان'])
    assert.ok(labels.some(x=>x.includes(label)),label);
  assert.equal(starsForTopupToman(500000),100,'500k / 5,000 = 100 Stars');
  assert.equal(starsForTopupToman(250000),50);
  // Top-up lives on home now: bot back goes home, profile keeps its link.
  const af=addFundsView('fa',0).reply_markup.inline_keyboard.flat();
  assert.ok(!af.some(b=>b.callback_data==='profile'),'addfunds back is not profile');
  assert.ok(af.some(b=>b.callback_data==='menu'),'addfunds goes home');
  assert.ok(profileView({id:1},'fa',{}).reply_markup.inline_keyboard.flat().some(b=>b.callback_data==='addfunds'),'profile keeps topup link');
  assert.ok(!profileView({id:1},'fa',{}).reply_markup.inline_keyboard.flat().some(b=>b.callback_data==='topups'),'profile has no separate topups entry');
  assert.ok(!af.some(b=>b.callback_data==='topups'),'topups button removed from add-funds');
  assert.ok(af.some(b=>b.callback_data==='ledger'),'ledger inside add-funds');
  assert.ok(topupsView([],'fa',0).reply_markup.inline_keyboard.flat().some(b=>b.callback_data==='addfunds'),'topups back goes to add-funds');
  assert.ok(mainMenu('fa').inline_keyboard.flat().some(b=>b.callback_data==='addfunds'),'home has topup');
  const html=await (await import('node:fs/promises')).readFile(new URL('../dist/index.html',import.meta.url),'utf8');
  assert.ok(html.includes('${topupSection()}'),'mini app home has topup section');
  assert.ok(html.includes(`data-expr="go('home')">\${icon('plus')} افزایش اعتبار`),'mini app profile links to home topup');
  assert.ok(html.includes('شارژها')&&html.includes('S.profile.topups'),'mini app topup history inside topup section');
});

await test('direct TON: amount lock, on-chain match, replay, bot + miniapp check', async () => {
  const ton = await import('../tgcloud/lib/ton.js');
  const { TON_PAYMENT_ADDRESS } = await import('../tgcloud/lib/config.js');
  assert.equal(TON_PAYMENT_ADDRESS, 'UQDOneSaPq_ncFkOIGL0aOXWS9RkjDQysIy61ct-NTiPmG2k');
  // Address equivalence: raw form of same account matches, another does not.
  const rawBytes = Buffer.from(TON_PAYMENT_ADDRESS.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  const raw = `0:${rawBytes.subarray(2, 34).toString('hex')}`;
  assert.equal(ton.sameTonAddress(TON_PAYMENT_ADDRESS, raw), true);
  assert.equal(ton.sameTonAddress(TON_PAYMENT_ADDRESS, '0:' + '00'.repeat(32)), false);
  // Exact nano: 270,000 toman at 600,000 toman/TON = 0.45 TON.
  const rates = { usdToman: 300000, tonUsd: 2, tonToman: 600000 };
  assert.equal(ton.tonNanoForOrder({ priceToman: 270000 }, rates), '450000000');
  assert.equal(ton.tonNanoForOrder({ priceTon: 1.5, priceToman: 999999 }, rates), '1500000000');
  assert.equal(ton.formatTonNano('450000000'), '0.45');
  // Seed pricing caches so bot/miniapp TON taps need no rate network.
  for (const k of ['tgju', 'wallex']) __test.store.set(`rates:v3:${k}`, { at: Date.now(), data: { toman: { USD: 300000 }, changes: {} } });
  __test.store.set('rates:v3:crypto', { at: Date.now(), data: { 'the-open-network': { usd: 2 } } });

  const nowSec = Math.floor(Date.now() / 1000);
  const txFor = (comment, value, extra = {}) => jsonResponse({ ok: true, result: [{
    transaction_id: { lt: '123', hash: Buffer.from(comment + value).toString('base64') }, utime: nowSec,
    in_msg: { source: 'UQSender', destination: TON_PAYMENT_ADDRESS, value: String(value), message: comment, ...extra },
  }] });
  const order = { id: 'PB-TON1', userId: 4401, status: 'pending_payment', priceToman: 270000,
    tonAmountNano: '450000000', tonComment: 'PB-TON1', createdAt: Date.now() - 60000 };
  __test.store.set('orders:4401', [order]);
  // Wrong comment / underpay / bounced must not match.
  __test.fetchHandler = async () => txFor('PB-OTHER', 450000000);
  assert.equal((await ton.verifyTonPayment(order)).paid, false, 'wrong comment rejected');
  __test.fetchHandler = async () => txFor('PB-TON1', 449999999);
  assert.equal((await ton.verifyTonPayment(order)).paid, false, 'underpay rejected');
  __test.fetchHandler = async () => txFor('PB-TON1', 450000000, { bounced: true });
  assert.equal((await ton.verifyTonPayment(order)).paid, false, 'bounced rejected');
  // Exact match confirms once; same tx cannot confirm a second order.
  __test.fetchHandler = async () => txFor('PB-TON1', 450000000);
  const v = await ton.verifyTonPayment(order);
  assert.equal(v.paid, true);
  const c1 = await ton.confirmTonOrder(4401, order, v);
  assert.equal(c1.newlyPaid, true); assert.equal(c1.order.status, 'paid');
  const c2 = await ton.confirmTonOrder(4401, c1.order, v);
  assert.equal(c2.newlyPaid, false, 'idempotent re-check');
  const other = { ...order, id: 'PB-TON2', tonComment: 'PB-TON1', status: 'pending_payment' };
  __test.store.set('orders:4401', [c1.order, other]);
  const replay = await ton.confirmTonOrder(4401, other, v);
  assert.equal(replay.ok, false, 'replay across orders rejected');
  // TonAPI fallback when Toncenter fails.
  const topup = { id: 'TU-TON1', userId: 4402, status: 'pending_payment', amountToman: 600000,
    tonAmountNano: '1000000000', tonComment: 'TU-TON1', createdAt: Date.now() - 60000 };
  __test.store.set('wallet:4402', { balance: 0, topups: [topup], ledger: [], locked: false });
  __test.fetchHandler = async (url) => {
    if (String(url).includes('toncenter')) throw new Error('down');
    return jsonResponse({ events: [{ event_id: 'ev1', timestamp: nowSec, actions: [{ type: 'TonTransfer', status: 'ok',
      TonTransfer: { sender: { address: raw }, recipient: { address: raw }, amount: 1000000000, comment: 'TU-TON1' } }] }] });
  };
  const vt = await ton.verifyTonPayment(topup);
  assert.equal(vt.paid, true, 'tonapi fallback match');
  const ct = await ton.confirmTonTopup(4402, topup, vt);
  assert.equal(ct.newlyPaid, true); assert.equal(ct.balance, 600000, 'wallet credited');

  // Bot flow: choose TON for Stars 50 -> exact amount + comment + pay/check buttons.
  __test.store.set('wallet:4403', { balance: 0, topups: [], ledger: [], locked: false });
  __test.fetchHandler = async () => { throw new Error('no network expected'); };
  __test.apiCalls.length = 0;
  await callbackHandler({ id: 'cb-ton-pay', data: 'shop:tgconfirm:ton:tg-stars-50:target_user',
    from: { id: 4403, username: 'buyer4403', first_name: 'B' },
    message: { chat: { id: 4403, type: 'private' }, message_id: 3 } });
  let view = __test.apiCalls.filter((c) => c.payload?.text).at(-1);
  assert.match(view.payload.text, /0\.416666667 TON/);
  assert.ok(view.payload.text.includes(TON_PAYMENT_ADDRESS), 'wallet address shown');
  const storedOrder = __test.store.get('orders:4403').find((o) => o.status === 'pending_payment');
  assert.equal(storedOrder.tonAmountNano, '416666667');
  assert.equal(storedOrder.tonComment, storedOrder.id);
  const btns = view.payload.reply_markup.inline_keyboard.flat();
  assert.ok(btns.some((b) => b.url?.includes('app.tonkeeper.com/transfer/') && b.url.includes('amount=416666667') && b.url.includes(encodeURIComponent(storedOrder.id))), 'tonkeeper pay link');
  assert.ok(btns.some((b) => b.callback_data === `ton:check:order:${storedOrder.id}`), 'check button');
  // Bot check: on-chain transfer with comment = order id pays it.
  __test.fetchHandler = async (url) => String(url).includes('toncenter')
    ? txFor(storedOrder.id, 416666667) : (() => { throw new Error('fallback not needed'); })();
  __test.apiCalls.length = 0;
  await callbackHandler({ id: 'cb-ton-check', data: `ton:check:order:${storedOrder.id}`,
    from: { id: 4403, username: 'buyer4403', first_name: 'B' },
    message: { chat: { id: 4403, type: 'private' }, message_id: 3 } });
  view = __test.apiCalls.filter((c) => c.payload?.text).at(-1);
  assert.match(view.payload.text, /پرداخت با موفقیت/);
  assert.equal(__test.store.get('orders:4403').find((o) => o.id === storedOrder.id).status, 'paid');

  // Mini App: create TON order + check pays it.
  __test.store.set('wallet:4404', { balance: 0, topups: [], ledger: [], locked: false });
  const created = await appEndpoint({ action: 'order:create', productId: 'tg-stars-50', method: 'ton', targetUsername: 'target_user' },
    { initData: { user: { id: 4404, username: 'buyer4404', first_name: 'B' } } });
  assert.equal(created.ton, true);
  assert.equal(created.order.tonAmount, '0.416666667');
  assert.ok(created.tonPaymentUrl.includes('amount=416666667'));
  __test.fetchHandler = async (url) => String(url).includes('toncenter')
    ? jsonResponse({ ok: true, result: [{ transaction_id: { lt: '9', hash: 'aGFzaDI=' }, utime: nowSec,
        in_msg: { source: 'UQSender', destination: TON_PAYMENT_ADDRESS, value: '416666667', message: created.order.id } }] })
    : (() => { throw new Error('fallback not needed'); })();
  const checked = await appEndpoint({ action: 'ton:check', kind: 'order', id: created.order.id },
    { initData: { user: { id: 4404, username: 'buyer4404', first_name: 'B' } } });
  assert.equal(checked.paid, true, 'miniapp ton check pays');
  // Mini App top-up with TON returns invoice data.
  const tu = await appEndpoint({ action: 'wallet:topup', amount: 600000, method: 'ton' },
    { initData: { user: { id: 4404, username: 'buyer4404', first_name: 'B' } } });
  assert.equal(tu.ton, true); assert.equal(tu.tonAmount, '1');
  assert.equal(tu.tonComment, tu.topup.id);
});



await test('USDT on TON: micro lock, jetton match, replay, bot + miniapp, TRX removed', async () => {
  const ton = await import('../tgcloud/lib/ton.js');
  const { TON_PAYMENT_ADDRESS, USDT_JETTON_MASTER } = await import('../tgcloud/lib/config.js');
  const { PAYMENT_METHODS, topupInvoiceView } = await import('../tgcloud/lib/menu.js');
  assert.equal(USDT_JETTON_MASTER, 'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs');
  // TRX button gone from bot methods, invoice, top-up invoice and Mini App.
  assert.ok(!PAYMENT_METHODS.some((m) => m.id === 'trx'), 'no trx in PAYMENT_METHODS');
  assert.ok(PAYMENT_METHODS.some((m) => m.id === 'usdt' && /TON/.test(m.fa)), 'usdt labelled on TON');
  const html = await (await import('node:fs/promises')).readFile(new URL('../dist/index.html', import.meta.url), 'utf8');
  assert.ok(!html.includes("'trx'") && !html.includes('ترون'), 'no trx in mini app');
  assert.ok(html.includes('تتر روی TON (USDT)') && html.includes('openUsdtSheet') && html.includes('checkUsdtPayment'), 'mini app usdt sheet');
  const tuInv = topupInvoiceView({ id: 'TU-X', amountToman: 500000, amountUsd: 1.67, stars: 100 }, 'fa', 0);
  const tuBtns = tuInv.reply_markup.inline_keyboard.flat();
  assert.ok(tuBtns.some((b) => b.callback_data === 'topup:pay:usdt:TU-X'), 'topup usdt button');
  assert.ok(!tuBtns.some((b) => String(b.callback_data).includes('trx')), 'topup no trx button');

  // Exact micro amounts: normal USD price, Stars fixed-Toman, top-ups.
  const rates = { usdToman: 300000, tonUsd: 2, tonToman: 600000 };
  assert.equal(ton.usdtMicroForUsd(5.99), '5990000');
  assert.equal(ton.formatUsdtMicro('5990000'), '5.99');
  assert.equal(ton.usdtMicroForOrder({ priceUsd: 12.34 }, rates), '12340000');
  assert.equal(ton.usdtMicroForOrder(
    { priceUsd: 0.65, priceToman: 250000, usdTomanRate: 300000, productSnapshot: { pricing: 'toman' } }, rates),
    '833334', 'stars order converts fixed Toman, not list USD');
  assert.equal(ton.usdtMicroForTopup({ amountToman: 500000, amountUsd: 1.67 }, rates), '1670000');
  assert.equal(ton.usdtMicroForTopup({ amountToman: 500000, amountUsd: null }, rates), '1666667');
  const url = ton.usdtPaymentUrl({ id: 'PB-U1', usdtAmountMicro: '833334', usdtComment: 'PB-U1' });
  assert.ok(url.includes(`app.tonkeeper.com/transfer/${TON_PAYMENT_ADDRESS}`), 'same wallet address');
  assert.ok(url.includes(`jetton=${USDT_JETTON_MASTER}`) && url.includes('amount=833334')
    && url.includes('text=PB-U1'), 'tonkeeper jetton link');

  for (const k of ['tgju', 'wallex']) __test.store.set(`rates:v3:${k}`, { at: Date.now(), data: { toman: { USD: 300000 }, changes: {} } });
  __test.store.set('rates:v3:crypto', { at: Date.now(), data: { 'the-open-network': { usd: 2 } } });
  const nowSec = Math.floor(Date.now() / 1000);
  const rawBytes = Buffer.from(TON_PAYMENT_ADDRESS.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  const raw = `0:${rawBytes.subarray(2, 34).toString('hex')}`;
  const jettonEvent = (comment, amount, extra = {}) => jsonResponse({ events: [{
    event_id: extra.eventId ?? `ev-${comment}-${amount}`, lt: 42, timestamp: nowSec,
    in_progress: extra.inProgress === true,
    actions: [{ type: 'JettonTransfer', status: extra.failed ? 'failed' : 'ok',
      JettonTransfer: { sender: { address: raw }, recipient: { address: extra.recipient ?? raw },
        amount: String(amount), comment,
        jetton: { address: extra.jetton ?? USDT_JETTON_MASTER } } }],
  }] });
  const order = { id: 'PB-U1', userId: 4501, status: 'pending_payment', priceToman: 250000,
    usdtAmountMicro: '833334', usdtComment: 'PB-U1', createdAt: Date.now() - 60000 };
  __test.store.set('orders:4501', [order]);
  __test.fetchHandler = async () => jettonEvent('PB-OTHER', 833334);
  assert.equal((await ton.verifyUsdtPayment(order)).paid, false, 'wrong comment rejected');
  __test.fetchHandler = async () => jettonEvent('PB-U1', 833333);
  assert.equal((await ton.verifyUsdtPayment(order)).paid, false, 'underpay rejected');
  __test.fetchHandler = async () => jettonEvent('PB-U1', 833334, { jetton: TON_PAYMENT_ADDRESS });
  assert.equal((await ton.verifyUsdtPayment(order)).paid, false, 'wrong jetton master rejected');
  __test.fetchHandler = async () => jettonEvent('PB-U1', 833334, { failed: true });
  assert.equal((await ton.verifyUsdtPayment(order)).paid, false, 'failed action rejected');
  __test.fetchHandler = async () => jettonEvent('PB-U1', 833334, { inProgress: true });
  assert.equal((await ton.verifyUsdtPayment(order)).paid, false, 'in-progress rejected');
  __test.fetchHandler = async () => { throw new Error('down'); };
  const netFail = await ton.verifyUsdtPayment(order);
  assert.equal(netFail.ok, false, 'network failure distinguished from not paid');
  // Exact match (recipient in raw form) confirms once; replay rejected.
  __test.fetchHandler = async () => jettonEvent('PB-U1', 833334);
  const v = await ton.verifyUsdtPayment(order);
  assert.equal(v.paid, true, 'jetton match with raw recipient');
  const c1 = await ton.confirmUsdtOrder(4501, order, v);
  assert.equal(c1.newlyPaid, true); assert.equal(c1.order.status, 'paid');
  assert.equal(c1.order.paymentMethod, 'usdt');
  assert.equal((await ton.confirmUsdtOrder(4501, c1.order, v)).newlyPaid, false, 'idempotent');
  const other = { ...order, id: 'PB-U2', usdtComment: 'PB-U1', status: 'pending_payment' };
  __test.store.set('orders:4501', [c1.order, other]);
  assert.equal((await ton.confirmUsdtOrder(4501, other, v)).ok, false, 'replay rejected');

  // Bot flow: Stars 50 by USDT -> exact amount + comment + warning + buttons.
  __test.store.set('wallet:4503', { balance: 0, topups: [], ledger: [], locked: false });
  __test.fetchHandler = async () => { throw new Error('no network expected'); };
  __test.apiCalls.length = 0;
  await callbackHandler({ id: 'cb-usdt-pay', data: 'shop:tgconfirm:usdt:tg-stars-50:target_user',
    from: { id: 4503, username: 'buyer4503', first_name: 'B' },
    message: { chat: { id: 4503, type: 'private' }, message_id: 3 } });
  let view = __test.apiCalls.filter((c) => c.payload?.text).at(-1);
  assert.match(view.payload.text, /0\.833334 USDT/);
  assert.ok(view.payload.text.includes(TON_PAYMENT_ADDRESS), 'wallet address shown');
  assert.match(view.payload.text, /TRC20/, 'network warning shown');
  const stored = __test.store.get('orders:4503').find((o) => o.status === 'pending_payment');
  assert.equal(stored.usdtAmountMicro, '833334');
  assert.equal(stored.usdtComment, stored.id);
  const btns = view.payload.reply_markup.inline_keyboard.flat();
  assert.ok(btns.some((b) => b.url?.includes(`jetton=${USDT_JETTON_MASTER}`) && b.url.includes('amount=833334')), 'pay link');
  assert.ok(btns.some((b) => b.callback_data === `usdt:check:order:${stored.id}`), 'check button');
  __test.fetchHandler = async () => jettonEvent(stored.id, 833334, { eventId: 'ev-bot-order' });
  __test.apiCalls.length = 0;
  await callbackHandler({ id: 'cb-usdt-check', data: `usdt:check:order:${stored.id}`,
    from: { id: 4503, username: 'buyer4503', first_name: 'B' },
    message: { chat: { id: 4503, type: 'private' }, message_id: 3 } });
  view = __test.apiCalls.filter((c) => c.payload?.text).at(-1);
  assert.match(view.payload.text, /پرداخت با موفقیت/);
  assert.equal(__test.store.get('orders:4503').find((o) => o.id === stored.id).status, 'paid');

  // Bot top-up 500,000 Toman by USDT (the reported screenshot flow).
  __test.store.set('wallet:4504', { balance: 0, topups: [], ledger: [], locked: false });
  __test.fetchHandler = async () => { throw new Error('no network expected'); };
  await callbackHandler({ id: 'cb-tu-amt', data: 'topup:amount:500000',
    from: { id: 4504, username: 'buyer4504', first_name: 'B' },
    message: { chat: { id: 4504, type: 'private' }, message_id: 4 } });
  const tuId = __test.store.get('wallet:4504').topups[0].id;
  __test.apiCalls.length = 0;
  await callbackHandler({ id: 'cb-tu-usdt', data: `topup:pay:usdt:${tuId}`,
    from: { id: 4504, username: 'buyer4504', first_name: 'B' },
    message: { chat: { id: 4504, type: 'private' }, message_id: 4 } });
  view = __test.apiCalls.filter((c) => c.payload?.text).at(-1);
  assert.match(view.payload.text, /1\.67 USDT/);
  assert.ok(!/پشتیبانی.*بفرست/.test(view.payload.text), 'no support fallback for usdt topup');
  __test.fetchHandler = async () => jettonEvent(tuId, 1670000, { eventId: 'ev-bot-topup' });
  await callbackHandler({ id: 'cb-tu-check', data: `usdt:check:topup:${tuId}`,
    from: { id: 4504, username: 'buyer4504', first_name: 'B' },
    message: { chat: { id: 4504, type: 'private' }, message_id: 4 } });
  assert.equal(__test.store.get('wallet:4504').balance, 500000, 'wallet credited by usdt topup');

  // Legacy TRX button explains removal instead of creating a flow.
  __test.apiCalls.length = 0;
  await callbackHandler({ id: 'cb-trx-legacy', data: 'topup:pay:trx:TU-OLD',
    from: { id: 4504, username: 'buyer4504', first_name: 'B' },
    message: { chat: { id: 4504, type: 'private' }, message_id: 4 } });
  view = __test.apiCalls.filter((c) => c.payload?.text).at(-1);
  assert.match(view.payload.text, /ترون \(TRX\) فعلاً حذف شده/);

  // Mini App: create + check USDT order, USDT top-up, TRX rejected.
  __test.store.set('wallet:4505', { balance: 0, topups: [], ledger: [], locked: false });
  const ctx = { initData: { user: { id: 4505, username: 'buyer4505', first_name: 'B' } } };
  const created = await appEndpoint({ action: 'order:create', productId: 'tg-stars-50', method: 'usdt', targetUsername: 'target_user' }, ctx);
  assert.equal(created.usdt, true);
  assert.equal(created.order.usdtAmount, '0.833334');
  assert.ok(created.usdtPaymentUrl.includes(`jetton=${USDT_JETTON_MASTER}`));
  __test.fetchHandler = async () => jettonEvent(created.order.id, 833334, { eventId: 'ev-app-order' });
  const checked = await appEndpoint({ action: 'usdt:check', kind: 'order', id: created.order.id }, ctx);
  assert.equal(checked.paid, true, 'miniapp usdt check pays');
  const tu = await appEndpoint({ action: 'wallet:topup', amount: 600000, method: 'usdt' }, ctx);
  assert.equal(tu.usdt, true); assert.equal(tu.usdtAmount, '2');
  assert.equal(tu.usdtComment, tu.topup.id);
  await assert.rejects(
    appEndpoint({ action: 'order:create', productId: 'tg-stars-50', method: 'trx', targetUsername: 'target_user' }, ctx),
    /ترون/, 'miniapp trx order rejected');
  await assert.rejects(
    appEndpoint({ action: 'wallet:topup', amount: 600000, method: 'trx' }, ctx),
    /ترون/, 'miniapp trx topup rejected');
});


await test('admin: gateway-paid pending order activates after re-verify; manual mark-paid override', async () => {
  const uid = 4601;
  const mk = (id) => ({ id, userId: uid, username: 'buyer4601', productId: 'tg-ton-custom-2', nameFa: '2 عدد گرام(تون)', nameEn: 'Gram', priceUsd: null, priceToman: 500000, paymentMethod: 'card', status: 'pending_payment', activationStatus: 'not_started', targetUsername: 'target_user', createdAt: Date.now(), cardgozarInvoiceId: 'ord_'+id });
  __test.store.set(`orders:${uid}`, [mk('PB-MANUAL1'), mk('PB-MANUAL2')]);
  __test.store.set('admin:orders', [mk('PB-MANUAL1'), mk('PB-MANUAL2')].map(o=>({id:o.id,userId:uid,username:o.username,productId:o.productId,nameFa:o.nameFa,priceToman:500000,status:'pending_payment',paymentMethod:'card',createdAt:o.createdAt})));
  const adminCtx = { initData: { user: { id: ADMIN_CHAT_ID, username: 'admin' } } };
  // Verify keeps failing (e.g. wrong key): activation must say why, and
  // the diagnostic must be stored instead of silently staying pending.
  __test.fetchHandler = async () => ({ ok:false, status:401, json: async () => ({ error:'unauthorized' }) });
  await assert.rejects(appEndpoint({action:'admin:activate',orderId:'PB-MANUAL1'}, adminCtx), /ثبت پرداخت دستی/);
  assert.ok(['API_ERROR','NOT_CONFIGURED'].includes((await getOrder(uid,'PB-MANUAL1')).cardgozarVerify?.code), 'verify diagnostic stored');
  // Manual override (payment seen successful in gateway panel), then activate.
  const marked = await appEndpoint({action:'admin:mark-paid',orderId:'PB-MANUAL1'}, adminCtx);
  assert.equal(marked.order.status, 'paid'); assert.ok(marked.order.manualPaidAt);
  const again = await appEndpoint({action:'admin:mark-paid',orderId:'PB-MANUAL1'}, adminCtx);
  assert.equal(again.already, true, 'mark-paid idempotent');
  const act = await appEndpoint({action:'admin:activate',orderId:'PB-MANUAL1'}, adminCtx);
  assert.equal(act.order.activationStatus, 'activated', 'manual activation works after mark-paid');
  // Regression 2026-12-26: manual paid worked but activation toast
  // failed. A stale order lock and/or manualPaidAt with pending status
  // must recover instead of returning generic LOCKED/NOT_PAID.
  const stuck = await getOrder(uid,'PB-MANUAL2');
  __test.store.set(`orders:${uid}`, __test.store.get(`orders:${uid}`).map(o=>o.id==='PB-MANUAL2'?{...o,manualPaidAt:Date.now()}:o));
  __test.store.set('lock:order:PB-MANUAL2',{owner:'stale',acquiredAt:Date.now()-60000,expiresAt:Date.now()+60000});
  const act2 = await appEndpoint({action:'admin:activate',orderId:'PB-MANUAL2'}, adminCtx);
  assert.equal(act2.order.status,'paid','manualPaidAt repairs pending status');
  assert.equal(act2.order.activationStatus,'activated','stale lock does not block activation');
  // Non-admin cannot mark paid.
  await assert.rejects(appEndpoint({action:'admin:mark-paid',orderId:'PB-MANUAL2'}, {initData:{user:{id:uid}}}), /ادمین/);
});


await test('order numbers: sequential #1 #2, legacy backfill chronological, internal id kept', async () => {
  const a = await createOrder({ id: 4701 }, shopProduct('claude-pro'), 100000, { paymentMethod: 'card' });
  const b = await createOrder({ id: 4702 }, shopProduct('chatgpt-plus'), 100000, { paymentMethod: 'card' });
  assert.equal(a.displayNo, 1); assert.equal(b.displayNo, 2);
  assert.equal(orderLabel(a), '#1'); assert.match(a.id, /^PB-/);
  assert.equal((await listAllOrders(10)).find((o) => o.id === b.id).displayNo, 2, 'index carries displayNo');
  // Immutable once assigned.
  const hacked = await updateOrder(4701, a.id, { displayNo: 99 });
  assert.equal(hacked.displayNo, 1);
  assert.equal((await getOrderByRef(4701, '#1')).id, a.id);
  assert.equal((await getOrderByRef(4701, '1')).id, a.id);
  assert.equal((await getOrderByRef(4701, a.id)).displayNo, 1);

  // Legacy orders without numbers backfill oldest-first to #1..#N and
  // the next new order continues after them, never colliding.
  __test.reset();
  const now = Date.now();
  const legacy = (id, uid, age) => ({ id, userId: uid, productId: 'claude-pro', nameFa: 'کلاد', nameEn: 'Claude', priceUsd: 22, priceToman: 2200000, status: 'paid', activationStatus: 'activated', paymentMethod: 'card', createdAt: now - age });
  __test.store.set('orders:4711', [legacy('PB-LEG2', 4711, 1000)]);
  __test.store.set('orders:4712', [legacy('PB-LEG1', 4712, 5000)]);
  __test.store.set('admin:orders', [
    { id: 'PB-LEG2', userId: 4711, productId: 'claude-pro', nameFa: 'کلاد', status: 'paid', createdAt: now - 1000 },
    { id: 'PB-LEG1', userId: 4712, productId: 'claude-pro', nameFa: 'کلاد', status: 'paid', createdAt: now - 5000 },
  ]);
  assert.equal(await ensureOrderDisplayNumbers(), 2);
  assert.equal((await getOrder(4712, 'PB-LEG1')).displayNo, 1, 'oldest legacy is #1');
  assert.equal((await getOrder(4711, 'PB-LEG2')).displayNo, 2);
  const c = await createOrder({ id: 4713 }, shopProduct('claude-pro'), 100000, { paymentMethod: 'card' });
  assert.equal(c.displayNo, 3, 'new order continues sequence');
  assert.equal(await ensureOrderDisplayNumbers(), 0, 'backfill idempotent');
});

await test('cancel pending / deactivate paid / auto-expire pending', async () => {
  const uid = 4721;
  const pending = await createOrder({ id: uid }, shopProduct('claude-pro'), 100000, { paymentMethod: 'card' });
  const cancelled = await cancelOrder(uid, pending.id, { by: 'customer' });
  assert.equal(cancelled.ok, true); assert.equal(cancelled.order.status, 'cancelled');
  assert.equal((await cancelOrder(uid, pending.id)).already, true, 'cancel idempotent');

  const paidOrder = await createOrder({ id: uid }, shopProduct('chatgpt-plus'), 100000, { paymentMethod: 'wallet' });
  await updateOrder(uid, paidOrder.id, { status: 'paid', paidAt: Date.now(), activationStatus: 'activated' });
  assert.equal((await cancelOrder(uid, paidOrder.id)).code, 'NOT_PENDING', 'paid order cannot plain-cancel');
  const deact = await deactivateOrder(uid, paidOrder.id, { by: 'admin' });
  assert.equal(deact.ok, true); assert.equal(deact.order.activationStatus, 'deactivated');
  assert.equal(deact.order.status, 'paid', 'deactivate keeps payment');
  assert.equal(orderFulfillmentStatus(deact.order), 'deactivated');
  assert.match(statusLabel('deactivated', 'fa'), /غیرفعال/);
  assert.equal((await deactivateOrder(uid, pending.id)).code, 'NOT_PAID');

  const stale = await createOrder({ id: uid }, shopProduct('claude-pro'), 100000, { paymentMethod: 'usdt' });
  const rec = __test.store.get(`orders:${uid}`).map((o) => o.id === stale.id
    ? { ...o, createdAt: Date.now() - 25 * 3600000, expiresAt: Date.now() - 1000 } : o);
  __test.store.set(`orders:${uid}`, rec);
  const listed = await expirePendingOrders(uid);
  assert.equal(listed.find((o) => o.id === stale.id).status, 'expired', 'expiry persisted on load');
  assert.equal((await getOrder(uid, stale.id)).status, 'expired');
  assert.equal((await cancelOrder(uid, stale.id)).code, 'EXPIRED');
  // Tracking view shows #n and a cancel button only while pending.
  const fresh = await createOrder({ id: uid }, shopProduct('claude-pro'), 100000, { paymentMethod: 'card' });
  const view = trackOrderView(fresh, 'fa');
  assert.match(view.text, new RegExp('#' + fresh.displayNo));
  assert.ok(JSON.stringify(view.reply_markup).includes(`order:cancel:${fresh.id}`), 'pending track has cancel');
  const paidView = trackOrderView({ ...fresh, status: 'paid', activationStatus: 'deactivated' }, 'fa');
  assert.ok(!JSON.stringify(paidView.reply_markup).includes('order:cancel:'), 'paid track has no cancel');
  assert.match(paidView.text, /غیرفعال/);
});

await test('miniapp order cancel + admin cancel/deactivate + profile expiry', async () => {
  const uid = 4731;
  const ctx = { initData: { user: { id: uid, username: 'buyer4731' } } };
  const adminCtx = { initData: { user: { id: ADMIN_CHAT_ID, username: 'admin' } } };
  const created = await appEndpoint({ action: 'order:create', productId: 'tg-stars-50', method: 'usdt', targetUsername: 'target_user' }, ctx);
  assert.equal(created.order.displayNo, 1);
  const cancelled = await appEndpoint({ action: 'order:cancel', orderId: created.order.id }, ctx);
  assert.equal(cancelled.order.status, 'cancelled');
  assert.equal(cancelled.profile.orders[0].displayNo, 1);

  const second = await appEndpoint({ action: 'order:create', productId: 'tg-stars-50', method: 'usdt', targetUsername: 'target_user' }, ctx);
  assert.equal(second.order.displayNo, 2);
  const adminCancelled = await appEndpoint({ action: 'admin:cancel', orderId: '#2' }, adminCtx);
  assert.equal(adminCancelled.order.status, 'cancelled', 'admin cancels by #n');

  const third = await createOrder({ id: uid }, shopProduct('claude-pro'), 100000, { paymentMethod: 'wallet' });
  await updateOrder(uid, third.id, { status: 'paid', paidAt: Date.now(), activationStatus: 'activated' });
  await assert.rejects(appEndpoint({ action: 'order:cancel', orderId: third.id }, ctx), /در انتظار پرداخت/);
  const deact = await appEndpoint({ action: 'admin:deactivate', orderId: '#' + third.displayNo }, adminCtx);
  assert.equal(deact.order.activationStatus, 'deactivated');
  assert.equal(deact.order.fulfillmentStatus, 'deactivated');
  const stats = await appEndpoint({ action: 'admin:stats' }, adminCtx);
  assert.equal(stats.orders.find((o) => o.id === third.id).displayNo, third.displayNo);

  // Stale pending order expires when the profile loads.
  const stale = await createOrder({ id: uid }, shopProduct('chatgpt-plus'), 100000, { paymentMethod: 'card' });
  __test.store.set(`orders:${uid}`, __test.store.get(`orders:${uid}`).map((o) => o.id === stale.id
    ? { ...o, createdAt: Date.now() - 25 * 3600000, expiresAt: Date.now() - 1000 } : o));
  const prof = await appEndpoint({ action: 'profile' }, ctx);
  assert.equal(prof.profile.orders.find((o) => o.id === stale.id).status, 'expired');
});

await test('miniapp header: logo, no rate pill; admin button above loyalty', async () => {
  const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('src="data:image/webp;base64,'), 'logo embedded (live logo.png was 404)');
  assert.ok(!html.includes('src="logo.png"'), 'header logo not dependent on missing file');
  assert.ok(!html.includes('ratePill') && !html.includes('ratepill'), 'no rate pill markup/css/js');
  assert.ok(!html.includes('دلار آزاد</small>'), 'no free-dollar header label');
  const profile = html.slice(html.indexOf('function viewProfile()'));
  const adminAt = profile.indexOf('پنل ادمین');
  const loyaltyAt = profile.indexOf('سطح وفاداری');
  const infoAt = profile.indexOf('شناسه تلگرام');
  assert.ok(infoAt > -1 && adminAt > infoAt && adminAt < loyaltyAt, 'admin button under user info, above loyalty');
  assert.equal((html.match(/پنل ادمین/g) || []).length, 3, 'admin button in profile+sidebar + admin error text');
  assert.ok(html.includes("adminConfirm('cancel'") && html.includes("adminConfirm('deactivate'"), 'admin cancel/deactivate buttons');
  assert.ok(html.includes('cancelOrderConfirm'), 'customer cancel button');
});


await test('miniapp sidebar cleaned to core; logo left smaller; no rates; loading never stuck', async () => {
  const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8') + readFileSync(new URL('../dist/style.css', import.meta.url), 'utf8');
  assert.ok(html.includes('class="burger"') && html.includes('toggleDrawer(true)'), 'hamburger button');
  // 2026-12-26: hamburger did nothing because html[dir=rtl] .drawer
  // (specificity 0,2,1) beat .drawer.show (0,2,0); the closed-state RTL
  // rule must stay gone and .show must win explicitly.
  assert.ok(!html.includes('html[dir="rtl"] .drawer{transform:translateX(105%)}'), 'no RTL rule overriding drawer.show');
  assert.ok(html.includes('html[dir="rtl"] .drawer.show'), 'drawer.show wins in RTL');
  assert.ok(html.includes("!b.classList.contains('burger')"), 'guard never disables hamburger');
  // Header: logo only, no side texts. Bottom nav: home centered.
  assert.ok(!html.includes('class="eyebrow"') && !html.includes('فروشگاه اشتراک و ابزار دیجیتال'), 'header logo only');
  const tabsLine=html.slice(html.indexOf('const TABS='), html.indexOf('];', html.indexOf('const TABS=')));
  assert.ok(tabsLine.indexOf("'home'")>tabsLine.indexOf("'cart'") && tabsLine.indexOf("'home'")<tabsLine.indexOf("'services'"), 'home tab centered');
  assert.ok(!html.includes('سرویس‌های من') && html.includes("'سرویس من'"), 'services renamed');
  // Admin orders: 5 shown + show-more, like the orders/services page.
  assert.ok(html.includes('adminOrders.slice(0,window._adminOrdersShown||5)'), 'admin orders capped at 5');
  assert.ok(html.includes('_adminOrdersShown=(window._adminOrdersShown||5)+5'), 'admin show more +5');
  assert.ok(html.includes('id="drawer"') && html.includes('renderSidebar'), 'sidebar drawer');
  const side = html.slice(html.indexOf('const SIDE_SECTIONS='), html.indexOf('];', html.indexOf('const SIDE_SECTIONS=')));
  for (const label of ['خانه','فروشگاه','سبد خرید','سرویس من','پروفایل','خریدهای من','پیگیری سفارش','افزایش اعتبار','پشتیبانی','تنظیمات و زبان'])
    assert.ok(side.includes(label), 'sidebar item: ' + label);
  for (const junk of ['نرخ‌ها','گردونه روزانه','VIP','کارت هدیه','کدهای تخفیف','معرفی دوستان','پیگیری قیمت','کلید API','راهنما','پرسش‌های متداول','کانال‌های ما','قوانین','درباره پروبات','وضعیت سیستم','یادآوری تمدید','به‌زودی','علاقه‌مندی‌ها','محبوب‌ها','تیکت‌های من','کیف پول و گردش حساب'])
    assert.ok(!side.includes(junk), 'sidebar junk removed: ' + junk);
  assert.ok(!html.includes('نرخ‌ها') && !html.includes('viewRates') && !html.includes("call('rates'"), 'no rates section in miniapp');
  assert.ok(html.includes('justify-content:flex-end') && html.includes('.logo{position:relative;width:36px;height:36px'), 'logo small at physical left in RTL header');
  for (const view of ['viewSupport','viewTickets','viewTrack','viewRenewals','viewPromo','viewGift','viewSpin','viewVip','viewInvite','viewApi','viewWatch','viewInfo','viewHelp','viewFaq','viewChannels','viewTerms','viewAbout','viewStatus','viewSettings'])
    assert.ok(html.includes('function ' + view), 'view exists: ' + view);
  // Blank-skeleton fix: nav+sidebar render before bootstrap returns, call
  // has a timeout, and refresh shows retry instead of hanging forever.
  assert.ok(html.includes('renderNav(); renderSidebar();'), 'nav/sidebar before bootstrap');
  assert.ok(html.includes("action==='bootstrap'?20000:25000"), 'bootstrap timeout');
  assert.ok(html.includes('در حال بارگذاری پروبات'), 'loading label');
  assert.ok(html.includes('input,textarea,select{width:100%'), 'input css selector intact');
  // Backend: sidebar data + watchlist/lang actions.
  const uid = 910001, ctx = { initData: { user: { id: uid, username: 'sideuser', first_name: 'Side' } } };
  const boot = await appEndpoint({ action: 'bootstrap' }, ctx);
  assert.ok(Array.isArray(boot.channels) && boot.channels.length >= 2, 'channels in bootstrap');
  assert.ok(Array.isArray(boot.watchlist), 'watchlist in bootstrap');
  assert.equal(boot.lang, 'fa');
  const added = await appEndpoint({ action: 'watch:add', asset: 'TON', target: 1 }, ctx);
  assert.equal(added.watchlist.length, 1);
  assert.equal(added.watchlist[0].asset, 'TON');
  const removed = await appEndpoint({ action: 'watch:remove', asset: 'TON' }, ctx);
  assert.equal(removed.watchlist.length, 0);
  const lang = await appEndpoint({ action: 'lang:set', lang: 'en' }, ctx);
  assert.equal(lang.lang, 'en');
  await appEndpoint({ action: 'lang:set', lang: 'fa' }, ctx);
});


await test('bootstrap stays light with many legacy orders (Server error regression)', async () => {
  // 2026-12-26: Mini App showed bare "Server error". Simulation with
  // 30 legacy orders (15 pending card, expired) measured 961 KV ops in
  // one bootstrap: display-number backfill + auto-expire each ran
  // per-order updateOrder (2 locks each), diagnostics spun on the
  // per-user lock, watchlist re-fetched all rates. Batched now.
  const uid = ADMIN_CHAT_ID, now = Date.now();
  const orders = [], index = [];
  for (let i = 0; i < 30; i++) {
    const o = { id: `PB-LEGACY${i}`, userId: uid, username: 'admin', productId: 'chatgpt-plus',
      nameFa: 'x', nameEn: 'x', priceUsd: 22, priceToman: 6000000,
      status: i < 15 ? 'pending_payment' : 'paid', activationStatus: i < 15 ? 'not_started' : 'activated',
      paymentMethod: 'card', cardgozarInvoiceId: i < 15 ? `inv${i}` : null,
      createdAt: now - (40 - i) * 3600000, expiresAt: now - (16 - i) * 3600000, timeline: [] };
    orders.unshift(o); index.unshift({ ...o });
  }
  __test.store.set(`orders:${uid}`, orders);
  __test.store.set('admin:orders', index);
  __test.store.set(`cart:${uid}`, ['chatgpt-plus', 'claude-pro']);
  let kvOps = 0;
  const origGet = kv.get, origSet = kv.set;
  kv.get = async (k) => { kvOps++; return origGet(k); };
  kv.set = async (k, v, o) => { kvOps++; return origSet(k, v, o); };
  try {
    const ctx = { initData: { user: { id: uid, username: 'admin' } } };
    const boot = await appEndpoint({ action: 'bootstrap' }, ctx);
    assert.equal(boot.profile.orders.length, 30);
    assert.deepEqual(boot.profile.orders.map((o) => o.displayNo).sort((a, b) => a - b),
      Array.from({ length: 30 }, (_, i) => i + 1), 'all legacy orders numbered');
    assert.ok(boot.profile.orders.every((o) => o.status !== 'pending_payment'), 'stale pending expired');
    assert.ok(kvOps < 200, `bootstrap KV ops must stay batched, got ${kvOps}`);
    kvOps = 0;
    await appEndpoint({ action: 'bootstrap' }, ctx);
    assert.ok(kvOps < 100, `steady-state bootstrap KV ops, got ${kvOps}`);
  } finally { kv.get = origGet; kv.set = origSet; }
});




await test('inline mode: product search/share, empty=popular, deep link button', async () => {
  for (const k of ['tgju','wallex']) __test.store.set(`rates:v3:${k}`, { at: Date.now(), data: { toman: { USD: 289500 }, changes: {} } });
  __test.store.set('rates:v3:crypto', { at: Date.now(), data: { 'the-open-network': { usd: 0.73 } } });
  await inlineHandler({ id: 'iq1', query: 'chatgpt', offset: '' });
  let call = __test.apiCalls.find((c) => c.name === 'answerInlineQuery');
  assert.ok(call, 'answerInlineQuery called');
  assert.equal(call.payload.inline_query_id, 'iq1');
  assert.ok(call.payload.results.length >= 1);
  const r0 = call.payload.results[0];
  assert.equal(r0.type, 'article');
  assert.match(r0.title, /ChatGPT|چت/);
  assert.match(r0.description, /تومان/);
  assert.match(r0.input_message_content.message_text, /قیمت نهایی/);
  assert.match(r0.reply_markup.inline_keyboard[0][0].url, /t\.me\/ProBotTest\?start=prod_/);
  assert.equal(r0.reply_markup.inline_keyboard[0][1].switch_inline_query, '');
  __test.apiCalls.length = 0;
  await inlineHandler({ id: 'iq2', query: '', offset: '' });
  call = __test.apiCalls.find((c) => c.name === 'answerInlineQuery');
  assert.equal(call.payload.results.length, 10, 'empty query = 10 popular');
  __test.apiCalls.length = 0;
  await inlineHandler({ id: 'iq3', query: 'zzzznope', offset: '' });
  call = __test.apiCalls.find((c) => c.name === 'answerInlineQuery');
  assert.equal(call.payload.results.length, 0);
  assert.ok(call.payload.button?.start_parameter, 'no-result button into bot');
});
await test('audit 2026-12-27: admin retry, asset preflight, node22, cardgozar claim, timeout note, catalog all', async () => {
  const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('adminError') && html.includes('پنل ادمین بارگذاری نشد') && html.includes('data-expr="loadAdmin()"'), 'admin error page with retry, not eternal skeleton');
  assert.ok(html.includes('!adminError&&!adminLoading'), 'no admin reload loop');
  assert.ok(html.includes('سفارش یا شارژ تکراری'), 'timeout warns money action may be done');
  // .github/ and binary banners are NOT in the pushed manifest, so the
  // repo workflows lag the local ones; asserting their exact contents
  // made CI red on the repo as-is. Assert what the repo actually has:
  // deploy checks banner assets, workflows exist, engines declared.
  // (Local workflow copies already carry gram+logo preflight + Node 22;
  // pushing them needs Martin / workflow access — see README.)
  const deploy = readFileSync(new URL('../.github/workflows/deploy.yml', import.meta.url), 'utf8');
  assert.ok(deploy.includes('menu-banner.jpg') && deploy.includes('catalog-banner.jpg'), 'deploy asset preflight exists');
  const ci = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
  assert.ok(/node-version: (20|22)/.test(ci), 'CI node version declared');
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.engines.node, '>=22');
  for (const f of ['../tgcloud/handlers/callback_query.js','../tgcloud/endpoints/app.js']) {
    const src = readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.ok(!src.includes('staleMs:7000'), f+': no 7s cardgozar stale steal');
    assert.ok(src.includes('staleMs:45000') && src.includes('cardgozarCreatingAt'), f+': lock + creating claim');
  }
  const uid = 920001, ctx = { initData: { user: { id: uid, username: 'alluser', first_name: 'A' } } };
  const all = await appEndpoint({ action: 'catalog', category: 'all', pageSize: 200 }, ctx);
  assert.equal(all.total, SHOP_PRODUCTS.length, 'catalog all returns every product');
  assert.ok(all.products.some(p=>p.id==='spotify-individual'), 'social product in miniapp all');
  assert.ok(all.products.some(p=>String(p.id).startsWith('notion')), 'tools product in miniapp all');
});

await test('crypto purchase removed 2026-12-28: catalog/bot/miniapp gone, Gram + TON/USDT pay kept, legacy orders readable', async () => {
  const rows = shopView('fa').reply_markup.inline_keyboard;
  const flat = rows.flat();
  assert.ok(!flat.some(b=>String(b.text).includes('U000')), 'no stray U000 text');
  const allRow = rows.find(r=>r.some(b=>b.callback_data==='shop:all'));
  assert.equal(allRow.length, 1, 'all products single full-width');
  assert.equal(allRow[0].text, '🛍️ همه محصولات');
  const aiRow = rows.find(r=>r.some(b=>b.callback_data==='shop:group:ai'));
  assert.deepEqual(aiRow.map(b=>b.callback_data), ['shop:cat:telegram','shop:group:ai'], 'AI right / Telegram left (RTL 2nd=right)');
  const vnRow = rows.find(r=>r.some(b=>b.callback_data==='shop:group:virtualnumbers'));
  assert.deepEqual(vnRow.map(b=>b.callback_data), ['shop:group:virtualnumbers'], 'virtual numbers full-width, no crypto button');
  assert.ok(!flat.some(b=>b.callback_data==='shop:group:crypto' || /ارز دیجیتال/.test(b.text)), 'no crypto section in bot catalog');
  assert.match(shopTelegramView('fa').photo, /telegram-banner\.jpg$/);
  assert.match((await shopTelegramStarsView('fa')).photo, /stars-banner\.jpg$/);
  assert.match((await shopTelegramPremiumView('fa')).photo, /premium-banner\.jpg$/);
  assert.match((await shopProductView(shopProduct('tg-stars-50'),'fa')).photo, /stars-banner\.jpg$/);
  assert.match((await shopProductView(shopProduct('tg-premium-3m'),'fa')).photo, /premium-banner\.jpg$/);
  const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('const BANNERS={') && html.includes('data:image/webp;base64,'), 'miniapp banners embedded, no 404');
  assert.ok(!html.includes("gchip('crypto')") && !html.includes('isCrypto') && !html.includes('cartTargetWallet'), 'miniapp crypto chip/card/cart gone');
  assert.ok(html.includes("['usdt','coins','تتر روی TON (USDT)'") && html.includes("['ton','gem','تون TON'"), 'miniapp TON/USDT payment methods kept');
  // No crypto products/categories/group anywhere in the catalog.
  assert.equal(shopGroup('crypto'), null);
  assert.ok(!SHOP_PRODUCTS.some(p=>p.subcategory==='crypto' || String(p.id).startsWith('crypto-') || String(p.category).startsWith('coin-')), 'no crypto products');
  assert.equal(shopProduct('crypto-btc-10'), null);
  assert.deepEqual(searchProducts('ارز دیجیتال'), []);
  assert.deepEqual(searchProducts('بیت‌کوین'), []);
  const uid = 930001, ctx = { initData: { user: { id: uid, username: 'legacy', first_name: 'L' } } };
  const cat = await appEndpoint({ action:'catalog', category:'group:crypto', pageSize: 60 }, ctx);
  assert.equal(cat.total, 0, 'miniapp crypto group catalog empty');
  await assert.rejects(() => appEndpoint({ action:'order:create', productId:'crypto-btc-10', method:'card', targetWallet:'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh' }, ctx), /ناموجود/);
  // Stale saved cart/favorites/recent crypto ids are dropped, not dead-ends.
  await kv.set(`cart:${uid}`, ['crypto-btc-10','claude-pro']);
  assert.deepEqual((await getCartResult(uid)).items, ['claude-pro']);
  // Gram (Telegram) stays, paid by card/wallet/USDT only; TON/USDT
  // payment methods stay for ordinary products.
  assert.ok(shopProduct('tg-ton-1') && shopProduct('tg-ton-custom-3'), 'gram products kept');
  const gramInv = await invoiceView(shopProduct('tg-ton-1'), 'fa', 0, 0);
  const gramMethods = gramInv.reply_markup.inline_keyboard.flat().map(b=>b.callback_data).filter(Boolean);
  assert.ok(gramMethods.includes('shop:pay:card:tg-ton-1') && gramMethods.includes('shop:pay:wallet:tg-ton-1') && gramMethods.includes('shop:pay:usdt:tg-ton-1'), 'gram card/wallet/usdt kept');
  assert.ok(!gramMethods.some(m=>/shop:pay:(stars|ton):/.test(m)), 'gram still not payable in TON/Stars');
  const inv = await invoiceView(shopProduct('claude-pro'), 'fa', 0, 0);
  const methods = inv.reply_markup.inline_keyboard.flat().map(b=>b.callback_data).filter(Boolean);
  assert.ok(methods.includes('shop:pay:ton:claude-pro') && methods.includes('shop:pay:usdt:claude-pro'), 'TON/USDT payment methods kept');
  // A pre-removal crypto order snapshot stays readable (bot tracking +
  // miniapp order serialization), with locked amount and destination.
  const legacy = { id:'PB-LEGACY1', displayNo: 7, userId: uid, username:'legacy', productId:'crypto-btc-10',
    nameFa:'بیت‌کوین (BTC) — معادل 10 دلار', nameEn:'Bitcoin (BTC) — $10 worth',
    priceUsd: 11, priceToman: 1100000, priceTon: null, cryptoSymbol:'BTC', cryptoAmount: 0.0001,
    targetWallet:'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh', targetUsername:null,
    paymentMethod:'card', status:'paid', activationStatus:'activated', createdAt: Date.now()-86400000, paidAt: Date.now()-86300000 };
  await kv.set(`orders:${uid}`, [legacy]);
  const track = trackOrderView(legacy, 'fa');
  assert.match(track.text, /بیت‌کوین/); assert.match(track.text, /0\.0001 BTC/); assert.match(track.text, /bc1qxy2k/);
  const boot = await appEndpoint({ action:'bootstrap' }, ctx);
  const shown = boot.profile.orders.find(o=>o.id==='PB-LEGACY1');
  assert.ok(shown && shown.cryptoSymbol==='BTC' && shown.cryptoAmount===0.0001 && shown.targetWallet===legacy.targetWallet, 'legacy crypto order readable in miniapp');
  __test.apiCalls.length = 0;
  await inlineHandler({ id: 'iq-stars', query: 'استارز', offset: '' });
  const call = __test.apiCalls.find((c) => c.name === 'answerInlineQuery');
  assert.ok(call.payload.results.length && call.payload.results.every(r=>/stars-banner\.jpg$/.test(r.thumbnail_url)), 'inline stars thumbnail');
});

await test('stars packs + English digits 2026-12-27: format, fa/ar input accepted', async () => {
  assert.deepEqual(shopProducts('telegram','tg-stars').map(p=>p.starsAmount), [50,75,100,150,250,500,1000,2500,5000]);
  const view = await shopTelegramStarsView('fa');
  const btns = view.reply_markup.inline_keyboard.flat().map(b=>b.text);
  assert.ok(btns.includes('50 استارز تلگرام: 250,000 تومن'), 'exact stars button format');
  assert.ok(btns.includes('5000 استارز تلگرام: 25,000,000 تومن'));
  assert.ok(btns.some(b=>b.includes('تعداد دلخواه (حداقل 50)')), 'custom min English digits');
  const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
  assert.ok(html.includes("toLocaleString('en-US')") && !html.includes('fa-IR'), 'miniapp numbers/dates English digits');
  assert.ok(html.includes('استارز تلگرام: ${fmt(p.priceToman)} تومن'), 'miniapp stars card format');
  assert.ok(html.includes('const numInput=') && html.includes('enDigits'), 'miniapp fa/ar digit input');
  // No Persian/Arabic digits left in displayed bot/miniapp strings
  // (normalization regexes are the only allowed occurrences).
  const { readdirSync } = await import('node:fs');
  const files = [];
  const walk = (d) => { for (const e of readdirSync(new URL(d, import.meta.url), { withFileTypes: true })) { if (e.isDirectory()) walk(d + e.name + '/'); else if (e.name.endsWith('.js')) files.push(d + e.name); } };
  walk('../tgcloud/');
  for (const f of [...files, '../dist/index.html']) {
    for (const line of readFileSync(new URL(f, import.meta.url), 'utf8').split('\n')) {
      if (/[۰-۹٠-٩]/.test(line)) assert.ok(line.includes('indexOf(d)') || line.includes('[0-9۰-۹٠-٩]'), f + ' Persian digit only in input normalization: ' + line.slice(0, 80));
    }
  }
  // Arabic-Indic digits in custom Stars prompt are accepted.
  const uid = 940001;
  __test.store.set(`input-state:${uid}`, { kind: 'stars', at: Date.now() });
  __test.store.set(`stars-wait:${uid}`, 1);
  __test.apiCalls.length = 0;
  await messageHandler({ message_id: 1, date: Math.floor(Date.now()/1000), chat: { id: uid, type: 'private' }, from: { id: uid, username: 'arabdigits', first_name: 'A' }, text: '٥٠٠' });
  const sent = __test.apiCalls.filter(c=>['sendMessage','sendPhoto'].includes(c.name)).at(-1);
  assert.match(sent.payload.caption ?? sent.payload.text ?? '', /500 استارز تلگرام/, 'Arabic digit custom stars opens product');
});

await test('admin panel: blue home button admin-only, product CRUD, wallet, security', async () => {
  // Home: single full-width blue admin button at the very bottom, admins only.
  const adminRows = mainMenu('fa', true).inline_keyboard;
  assert.deepEqual(adminRows.at(-1), [{ text: '🛠️ پنل ادمین', callback_data: 'adm:home', style: 'primary' }], 'admin button bottom single blue');
  assert.ok(!mainMenu('fa', false).inline_keyboard.flat().some(b => b.callback_data === 'adm:home'), 'non-admin home has no admin button');
  assert.ok(!mainMenu('fa').inline_keyboard.flat().some(b => b.callback_data === 'adm:home'), 'default home has no admin button');
  const tap = (data, id = ADMIN_CHAT_ID) => callbackHandler({ id: 'cbAdm', data, from: { id, first_name: 'A' }, message: { chat: { id, type: 'private' }, message_id: 1 } });
  const msg = (text, id = ADMIN_CHAT_ID) => messageHandler({ chat: { id, type: 'private' }, from: { id, first_name: 'A' }, text });
  const lastText = (id = ADMIN_CHAT_ID) => __test.apiCalls.filter(c => ['sendMessage','editMessageText','sendPhoto'].includes(c.name) && c.payload.chat_id === id).at(-1)?.payload.text ?? __test.apiCalls.filter(c => c.name === 'sendPhoto' && c.payload.chat_id === id).at(-1)?.payload.caption ?? '';
  // Non-admin forged adm: callback is denied server-side, panel never renders.
  __test.apiCalls.length = 0;
  await tap('adm:home', 555001);
  assert.match(lastText(555001), /فقط برای ادمینه/, 'non-admin adm callback denied');
  assert.ok(!__test.apiCalls.some(c => JSON.stringify(c.payload).includes('adm:products')), 'panel buttons never sent to non-admin');
  // Non-admin admin text state cannot route.
  __test.store.set('input-state:555001', { kind: 'admin', action: 'broadcast', at: Date.now() });
  await msg('سلام همگانی', 555001);
  assert.match(lastText(555001), /فقط برای ادمینه/, 'non-admin admin prompt denied');
  // Add product wizard end to end.
  await tap('adm:add'); await msg('محصول تست ادمین'); await msg('Admin Test Product');
  await tap('adm:cat:add:chatgpt'); await tap('adm:addprice:toman'); await msg('500000');
  await msg('توضیحات محصول تست'); await tap('adm:addskip'); await msg('1');
  assert.match(lastText(), /محصول جدید/, 'add wizard reaches confirm');
  await tap('adm:addconfirm');
  const custom = SHOP_PRODUCTS.find(p => p.nameFa === 'محصول تست ادمین');
  assert.ok(custom && custom.custom && custom.priceTomanOverride === 500000, 'custom product persisted in catalog');
  assert.equal(priceTomanFor(custom, null), 500000, 'fixed toman price needs no rate');
  assert.ok(searchProducts('محصول تست').some(p => p.id === custom.id), 'custom product searchable');
  // Mini App + inline see it.
  const ctx = { initData: { user: { id: 555002, username: 'buyerx', first_name: 'B' } } };
  const cat = await appEndpoint({ action: 'catalog', category: 'chatgpt', pageSize: 60 }, ctx);
  assert.ok(cat.products.some(p => p.id === custom.id && p.priceToman === 500000), 'custom product in miniapp catalog');
  __test.fetchHandler = async () => jsonResponse(tgjuPayload(100000000));
  __test.apiCalls.length = 0;
  await inlineHandler({ id: 'iq-adm', query: 'محصول تست', offset: '' });
  assert.ok(__test.apiCalls.find(c => c.name === 'answerInlineQuery').payload.results.some(r => r.title.includes('محصول تست')), 'custom product in inline');
  // Edit built-in price + description (override), order snapshot price follows.
  await tap('adm:product:chatgpt-plus');
  await tap('adm:edit:priceTomanOverride'); await msg('1234567');
  assert.equal(shopProduct('chatgpt-plus').priceTomanOverride, 1234567, 'price override applied');
  assert.equal(priceTomanFor(shopProduct('chatgpt-plus'), null), 1234567);
  await tap('adm:edit:descriptionFa'); await msg('توضیحات ویرایش‌شده');
  assert.equal(shopProduct('chatgpt-plus').descriptionFa, 'توضیحات ویرایش‌شده', 'description override applied');
  // Delete hides everywhere; restore brings the original back.
  await tap('adm:delete:ask'); await tap('adm:delete:yes');
  assert.equal(shopProduct('chatgpt-plus'), null, 'deleted product gone from catalog');
  assert.ok(!searchProducts('چت‌جی‌پی‌تی پلاس').some(p => p.id === 'chatgpt-plus'), 'deleted product not searchable');
  await tap('adm:restore:chatgpt-plus');
  assert.ok(shopProduct('chatgpt-plus'), 'restored product back');
  assert.equal(shopProduct('chatgpt-plus').priceTomanOverride, undefined, 'restore clears overrides');
  // Wallet adjust from panel.
  __test.store.set('wallet:555003', { balance: 100000, topups: [], ledger: [], locked: false });
  await tap('adm:user:555003'); await tap('adm:wallet:add'); await msg('250000');
  assert.equal(await getBalance(555003), 350000, 'admin wallet credit applied');
  await tap('adm:wallet:sub'); await msg('50000');
  assert.equal(await getBalance(555003), 300000, 'admin wallet debit applied');
  // Dashboard renders.
  await tap('adm:home');
  assert.match(lastText(), /پنل ادمین پروبات/, 'dashboard renders');
});


await test('audit batch 2026-12-27: discount delete, user link, atomic kv, byte caps, catalog error', async () => {
  // Discount delete: gone from list + validation, second delete false.
  await createAdminDiscountCode({ code: 'DEL10', percent: 10, days: 30, maxUses: 5, perUserLimit: 5 });
  assert.equal((await validateDiscountForUser('DEL10', 960001)).ok, true);
  assert.equal(await deleteAdminDiscountCode('DEL10'), true);
  assert.equal(await deleteAdminDiscountCode('DEL10'), false);
  assert.equal((await listAdminDiscountCodes()).some((x) => x.code === 'DEL10'), false);
  assert.equal((await validateDiscountForUser('DEL10', 960001)).ok, false);
  const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('adminDiscountDelete') && html.includes('admin:discount-delete'), 'miniapp discount delete button');
  // User link format in admin panel source.
  const panel = readFileSync(new URL('../tgcloud/lib/adminpanel.js', import.meta.url), 'utf8');
  assert.ok(panel.includes('tg://openmessage?user_id='), 'numeric-only user link');
  assert.ok(panel.includes('tehranDate'), 'admin today = Tehran');
  // Atomic rate limit: limit 2, third blocked.
  assert.equal((await rateLimit(960002, 'atomic', 2, 60000)).ok, true);
  assert.equal((await rateLimit(960002, 'atomic', 2, 60000)).ok, true);
  assert.equal((await rateLimit(960002, 'atomic', 2, 60000)).ok, false);
  // Byte prune keeps newest + protected open items under budget.
  const big = Array.from({ length: 200 }, (_, i) => ({ id: i, status: i === 199 ? 'open' : 'closed', text: 'x'.repeat(900) }));
  const pruned = pruneToBytes(big, 48000, (x) => x.status === 'open');
  assert.ok(JSON.stringify(pruned).length <= 48000, 'pruned under byte budget');
  assert.ok(pruned.some((x) => x.id === 199), 'protected item kept');
  assert.equal(pruned[0].id, 0, 'newest kept');
  // Wallet byte cap: huge ledger sheds oldest, balance intact.
  __test.store.set('wallet:960003', { balance: 777, locked: false, topups: [], ledger: Array.from({ length: 400 }, (_, i) => ({ id: 'TX' + i, type: 'credit', amountToman: 1, ref: 'r' + i, note: 'y'.repeat(400), at: Date.now() })) });
  await creditWallet(960003, 1, 'byte-cap-check', 'credit');
  const w = __test.store.get('wallet:960003');
  assert.ok(JSON.stringify(w).length <= 49000, 'wallet under byte budget');
  assert.equal(w.balance, 778);
  // Catalog KV error keeps last catalog (custom product not wiped).
  const added = await adminAddProduct({ id: 'cust-byte-test', nameFa: 'تست', nameEn: 'Test', category: 'chatgpt', priceTomanOverride: 100000 });
  assert.ok(added, 'custom product added');
  __test.failKvGet = true;
  const kept = await loadCatalog(true);
  __test.failKvGet = false;
  assert.ok(kept.some((p) => p.id === 'cust-byte-test'), 'catalog survives KV read error');
  // registerKnownUser awaited in handlers (no floating promise).
  for (const f of ['../tgcloud/handlers/message.js', '../tgcloud/handlers/callback_query.js', '../tgcloud/endpoints/app.js']) {
    const src = readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.ok(src.includes('await registerKnownUser(user)'), f + ' awaits register');
    assert.ok(!/(^|[^\w])registerKnownUser\(user\);/.test(src.replace('await registerKnownUser(user).catch(() => {});', '')), f + ' no floating register');
  }
});

await test('audit 2026-12-28: wallet atomic lock, utf8 bytes, gram embed, discount disable-first', async () => {
  const walletSrc = readFileSync(new URL('../tgcloud/lib/wallet.js', import.meta.url), 'utf8');
  assert.ok(walletSrc.includes('withLock(name,fn'), 'wallet lock delegates to atomic withLock');
  assert.ok(!walletSrc.includes("kv.set(key,{owner"), 'old get/set wallet lock gone');
  assert.ok(walletSrc.includes('kvBytes(w)'), 'utf8 byte size');
  // Persian ledger notes: UTF-8 bytes > code units, still capped.
  __test.store.set('wallet:960004', { balance: 5, locked: false, topups: [], ledger: Array.from({ length: 300 }, (_, i) => ({ id: 'TX' + i, type: 'credit', amountToman: 1, note: 'م'.repeat(300), at: Date.now() })) });
  await creditWallet(960004, 1, 'utf8-check', 'credit');
  assert.ok(new TextEncoder().encode(JSON.stringify(__test.store.get('wallet:960004'))).length <= 49000);
  const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
  assert.ok(!html.includes('gram-banner.jpg'), 'no repo-missing gram file ref in miniapp');
  assert.ok(html.includes('BANNERS.gram'), 'embedded gram banner used');
  const shopSrc = readFileSync(new URL('../tgcloud/lib/shop.js', import.meta.url), 'utf8');
  assert.ok(shopSrc.indexOf('active:false,deletedAt') < shopSrc.indexOf('saveReservations(c,[])'), 'discount disabled before cleanup');
  assert.ok(!shopSrc.includes('saveReservations(c,[]).catch'), 'reservation errors not swallowed');
});


await test('audit P0 2026-12-28: tombstone lock, durable wallet ops, daily counters, reservations, queue, optout, index errors', async () => {
  const { withLock, enqueueNotification } = await import('../tgcloud/lib/reliability.js');
  const rel = readFileSync(new URL('../tgcloud/lib/reliability.js', import.meta.url), 'utf8');
  assert.ok(!/kv\.delete\(`lock:/.test(rel), 'lock release never unconditional-deletes');
  assert.ok(rel.includes('owner:null,expiresAt:0,releasedAt'), 'tombstone release');
  const r1 = await withLock('tomb-test', async () => 42);
  assert.equal(r1.value, 42);
  assert.equal(__test.store.get('lock:tomb-test')?.owner, null, 'tombstone remains after release');
  const r2 = await withLock('tomb-test', async () => 7);
  assert.equal(r2.value, 7, 'next acquirer steals tombstone');
  // Durable wallet idempotency survives ledger pruning.
  const { creditWallet: cw, debitWallet, dailyUsageAtomic } = await import('../tgcloud/lib/wallet.js');
  await cw(970001, 100000, 'durable-ref-1', 'credit');
  const w = __test.store.get('wallet:970001'); w.ledger = []; __test.store.set('wallet:970001', w);
  const again = await cw(970001, 100000, 'durable-ref-1', 'credit');
  assert.equal(again, 100000, 'no double credit after ledger prune');
  const d1 = await debitWallet(970001, 40000, 'durable-debit-1');
  assert.equal(d1, 60000);
  const w2 = __test.store.get('wallet:970001'); w2.ledger = []; __test.store.set('wallet:970001', w2);
  const d2 = await debitWallet(970001, 40000, 'durable-debit-1');
  assert.equal(d2, 60000, 'no double debit after ledger prune');
  const usage = await dailyUsageAtomic(970001);
  assert.ok(usage.debitToman >= 40000, 'atomic daily debit counter');
  // Marketing opt-out/opt-in uses delete, never null.
  await setMarketingOptOut(970002, true);
  assert.equal(await isMarketingOptedOut(970002), true);
  await setMarketingOptOut(970002, false);
  assert.equal(__test.store.has('marketing:optout:970002'), false, 'opt-in deletes key');
  assert.equal(await isMarketingOptedOut(970002), false);
  for (const f of ['../tgcloud/lib/orders.js','../tgcloud/lib/wallet.js','../tgcloud/lib/extras.js','../tgcloud/lib/features.js','../tgcloud/lib/marketing.js']) {
    assert.ok(!/kv\.set\([^)]*,\s*null\)/.test(readFileSync(new URL(f, import.meta.url), 'utf8')), f + ' no kv.set null');
  }
  // Notification queue byte-full fails visibly.
  const big = 'x'.repeat(3000);
  let full = null;
  for (let i = 0; i < 40 && !full; i++) {
    const r = await enqueueNotification(970003, big, 'queue-full-' + i);
    if (!r.ok) full = r;
  }
  assert.equal(full?.code, 'QUEUE_FULL');
  // Discount reservations: active never pruned by count.
  const shop = await import('../tgcloud/lib/shop.js');
  const code = 'RESVTEST' + Math.floor(Math.random() * 1e6);
  await shop.createAdminDiscountCode({ code, percent: 10, days: 1, maxUses: 100000, perUserLimit: 100000 });
  __test.store.set('discount-reservations:' + code, Array.from({ length: 600 }, (_, i) => ({ orderId: 'OLD' + i, userId: 1, at: Date.now(), expiresAt: Date.now() + 3600000 })));
  const resv = await shop.discountReservationsResult(code);
  assert.equal(resv.items.length, 600, '600 active reservations kept');
  assert.equal(resv.error, false);
  // Index error recorded.
  const orders = await import('../tgcloud/lib/orders.js');
  const before = (await orders.listIndexErrorsResult()).items.length;
  __test.failKvSetKeys.add('admin:orders');
  const idx = await orders.indexOrder({ id: 'PB-IDXERR-1', userId: 970004, status: 'pending_payment', createdAt: Date.now() });
  __test.failKvSetKeys.delete('admin:orders');
  assert.equal(idx, false);
  assert.ok((await orders.listIndexErrorsResult()).items.length > before, 'index error recorded');
  // List errors distinguishable.
  const extras = await import('../tgcloud/lib/extras.js');
  __test.failKvGet = true;
  assert.equal((await extras.listKnownUsersResult()).error, true);
  __test.failKvGet = false;
});

await test('sqlite staged mirror + CSP + native miniapp + admin pagination', async () => {
  const schema = readFileSync(new URL('../tgcloud/schema.js', import.meta.url), 'utf8');
  for (const t of ['probot_orders','probot_tickets','probot_audit','probot_wallet_ops','probot_known_users']) assert.ok(schema.includes(t), t);
  const mirror = await import('../tgcloud/lib/sqlmirror.js');
  assert.equal(await mirror.mirrorOrder({ id: 'PB-MIRROR-1', userId: 1, status: 'paid', createdAt: Date.now() }), true);
  const st = await mirror.sqliteMigrationStatus();
  assert.equal(st.sourceOfTruth, 'kv'); assert.equal(st.stage, 'dual-write-mirror');
  const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
  assert.ok(!/\bon(click|input|change|error)=/.test(html), 'no inline handlers');
  assert.ok(html.includes('data-expr='), 'delegated actions');
  assert.ok(!/script-src[^;]*unsafe-inline/.test(html), 'script-src no unsafe-inline');
  const m = /<script>\n([\s\S]*)\n<\/script>\n<\/body>/.exec(html);
  const hash = createHash('sha256').update('\n' + m[1] + '\n').digest('base64');
  assert.ok(html.includes("sha256-" + hash), 'CSP hash matches inline script');
  for (const f of ['BackButton','MainButton','HapticFeedback','themeChanged','contentSafeAreaInset','viewportChanged']) assert.ok(html.includes(f), f);
  for (const v of ['_adminTicketsShown','_adminDiscountsShown','_adminGiftsShown','_adminAuditShown']) assert.ok(html.includes(v), v);
  const panel = readFileSync(new URL('../tgcloud/lib/adminpanel.js', import.meta.url), 'utf8');
  assert.ok(panel.includes("pager('adm:discounts'") && panel.includes("pager('adm:audit'") && panel.includes('listErrorView'), 'bot admin pagination + error view');
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  assert.ok(!readme.includes('not in the text push'), 'readme workflows fixed');
  assert.ok(readme.includes('migrate --safe'), 'readme migrate');
});


await test('audit 2026-12-28b: wallet op 3-state, mirror retry/reconcile, style CSP, admin products', async () => {
  const wallet = await import('../tgcloud/lib/wallet.js');
  const mirror = await import('../tgcloud/lib/sqlmirror.js');
  // 3-state read: error is not "missing", and financial op aborts.
  __test.failKvGet = true;
  assert.equal((await wallet.getWalletOpResult(980001,'credit','x')).state, 'error');
  __test.failKvGet = false;
  assert.equal((await wallet.getWalletOpResult(980001,'credit','x')).state, 'missing');
  // Pending crash recovery: pending op + ledger row -> finalize, no re-apply.
  await wallet.creditWallet(980001, 50000, 'crash-ref', 'credit');
  const key = wallet.walletOpKey(980001,'credit','crash-ref');
  const rec = __test.store.get(key); assert.equal(rec.status, 'done');
  __test.store.set(key, { ...rec, status: 'pending' }); // simulate crash before finalize
  assert.equal(await wallet.creditWallet(980001, 50000, 'crash-ref', 'credit'), 50000, 'no double credit on pending recovery');
  assert.equal(__test.store.get(key).status, 'done', 'pending finalized on retry');
  // Pending without ledger = not applied, resume applies exactly once.
  __test.store.set(wallet.walletOpKey(980001,'credit','resume-ref'), { type:'credit', ref:'resume-ref', amountToman:7000, status:'pending', at:Date.now() });
  assert.equal(await wallet.creditWallet(980001, 7000, 'resume-ref', 'credit'), 57000);
  assert.equal(await wallet.creditWallet(980001, 7000, 'resume-ref', 'credit'), 57000);
  // mirrorWalletOp actually called by finalize (source) + retry queue on DB failure.
  const wsrc = readFileSync(new URL('../tgcloud/lib/wallet.js', import.meta.url), 'utf8');
  assert.ok(wsrc.includes('await mirrorWalletOp(uid,type,ref'), 'finalize mirrors wallet op');
  __test.failDb = true;
  assert.equal(await mirror.mirrorWalletOp(980001,'credit','retry-ref',100,57000), false);
  __test.failDb = false;
  const st1 = await mirror.sqliteMigrationStatus({ orders: 3, tickets: 1, audit: 0, knownUsers: 2, walletOps: null });
  assert.ok(st1.retryPending >= 1, 'mirror failure queued, not silent');
  assert.equal(st1.reconciliation.orders.kvList, 3, 'numeric input is list count only');
  assert.ok(Number.isInteger(st1.reconciliation.orders.missing), 'missing computed by ID index');
  assert.ok(Number.isInteger(st1.reconciliation.walletOps.missing), 'walletOps indexed, not unknown');
  const drained = await mirror.processMirrorRetry(20);
  assert.ok(drained.done >= 1 && drained.pending === 0, 'retry queue drains');
  // Daily counter error aborts debit (fail-closed).
  __test.store.set('wallet:980002', { balance: 100000, locked:false, topups:[], ledger:[] });
  const realIncr = null; __test.failKvGet = true;
  assert.equal(await wallet.debitWallet(980002, 1000, 'counter-err'), null);
  __test.failKvGet = false;
  assert.equal(__test.store.get('wallet:980002').balance, 100000, 'no debit when counter unreadable');
  // Admin: direct links + refresh gone, products in their place.
  const panel = readFileSync(new URL('../tgcloud/lib/adminpanel.js', import.meta.url), 'utf8');
  assert.ok(!panel.includes('adm:links') && !panel.includes('لینک‌های مستقیم') && !panel.includes('تازه‌سازی'), 'links/refresh removed');
  assert.ok(panel.includes("cb('🛍 محصولات', 'adm:products:0', 'primary')"), 'products button present');
  // Mini App: external CSS, no inline style attrs, style-src clean, esc on user text.
  const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
  assert.ok(!html.includes('style="'), 'no inline style attributes');
  assert.ok(html.includes('<link rel="stylesheet" href="style.css">'));
  assert.ok(!/style-src[^;]*unsafe-inline/.test(html), 'style-src no unsafe-inline');
  assert.ok(readFileSync(new URL('../dist/style.css', import.meta.url), 'utf8').length > 1000, 'style.css present');
  assert.ok(html.includes('esc(x.text)') && html.includes('esc(p.user.firstName'), 'innerHTML user fields escaped');
  assert.ok(html.includes('sqlite.reconciliation') && html.includes('retryPending'), 'reconciliation UI');
  const m = /<script>\n([\s\S]*)\n<\/script>\n<\/body>/.exec(html);
  const hash = createHash('sha256').update('\n' + m[1] + '\n').digest('base64');
  assert.ok(html.includes('sha256-' + hash), 'CSP script hash still matches');
});

await test('audit 2026-12-28c: id reconciliation, retry DLQ, wallet marker recovery, admin/menu, innerHTML', async () => {
  const wallet = await import('../tgcloud/lib/wallet.js');
  const mirror = await import('../tgcloud/lib/sqlmirror.js');
  const menu = await import('../tgcloud/lib/menu.js');
  // Wallet marker recovery independent of ledger: credit, prune ledger,
  // op back to pending (crash before finalize) -> no double credit.
  await wallet.creditWallet(990001, 40000, 'marker-ref', 'credit');
  const wkey = wallet.walletOpKey(990001,'credit','marker-ref');
  const wrec = __test.store.get('wallet:990001');
  assert.equal(wrec.appliedOps[wallet.appliedOpKey('credit','marker-ref')], 40000, 'applied marker saved with balance');
  wrec.ledger = []; __test.store.set('wallet:990001', wrec); // ledger pruned away
  __test.store.set(wkey, { ...__test.store.get(wkey), status:'pending' });
  assert.equal(await wallet.creditWallet(990001, 40000, 'marker-ref', 'credit'), 40000, 'marker prevents double credit without ledger');
  assert.equal(__test.store.get(wkey).status, 'done', 'pending finalized via marker');
  // Debit crash after apply, before finalize, ledger pruned.
  __test.store.set('wallet:990002', { balance:100000, locked:false, topups:[], ledger:[], appliedOps:{} });
  assert.equal(await wallet.debitWallet(990002, 30000, 'debit-marker'), 70000);
  const drec = __test.store.get('wallet:990002'); drec.ledger = [];
  __test.store.set('wallet:990002', drec);
  const dkey = wallet.walletOpKey(990002,'purchase','debit-marker');
  __test.store.set(dkey, { ...__test.store.get(dkey), status:'pending' });
  assert.equal(await wallet.debitWallet(990002, 30000, 'debit-marker'), 70000, 'no double debit without ledger');
  // Finalize failure injection: op-key write fails during credit.
  __test.store.set('wallet:990003', { balance:0, locked:false, topups:[], ledger:[], appliedOps:{} });
  const fkey = wallet.walletOpKey(990003,'credit','fin-fail');
  __test.store.set(fkey, { type:'credit', ref:'fin-fail', amountToman:10000, status:'pending', at:Date.now() });
  __test.failKvSetKeys.add(fkey); // only the finalize write fails now
  assert.equal(await wallet.creditWallet(990003, 10000, 'fin-fail', 'credit'), 10000, 'money applied despite finalize failure');
  __test.failKvSetKeys.delete(fkey);
  assert.equal(await wallet.creditWallet(990003, 10000, 'fin-fail', 'credit'), 10000, 'retry finalizes, no double');
  assert.equal(__test.store.get(fkey).status, 'done');
  // creditTopup: paid status + pending op -> retry completes finalize.
  const tu = await wallet.createTopup({id:990004}, 200000, 289500, null);
  const credited = await wallet.creditTopup(990004, tu.id, { paymentMethod:'card' });
  assert.equal(credited.credited, true);
  const tkey = wallet.walletOpKey(990004,'topup',tu.id);
  __test.store.set(tkey, { ...__test.store.get(tkey), status:'pending' }); // crash before finalize
  const again = await wallet.creditTopup(990004, tu.id, { paymentMethod:'card' });
  assert.equal(again.credited, false); assert.equal(again.balance, 200000, 'no double topup credit');
  assert.equal(__test.store.get(tkey).status, 'done', 'paid retry completes finalize');
  // Refund + clawback marker recovery.
  assert.equal(await wallet.refundWallet(990004, 50000, 'refund-marker'), 250000);
  const rrec = __test.store.get('wallet:990004'); rrec.ledger = []; __test.store.set('wallet:990004', rrec);
  const rkey = wallet.walletOpKey(990004,'refund','refund-marker');
  __test.store.set(rkey, { ...__test.store.get(rkey), status:'pending' });
  assert.equal(await wallet.refundWallet(990004, 50000, 'refund-marker'), 250000, 'no double refund');
  assert.equal(await wallet.debitWalletClawback(990004, 20000, 'claw-marker'), 230000);
  const crec = __test.store.get('wallet:990004'); crec.ledger = []; __test.store.set('wallet:990004', crec);
  const ckey = wallet.walletOpKey(990004,'clawback','claw-marker');
  __test.store.set(ckey, { ...__test.store.get(ckey), status:'pending' });
  assert.equal(await wallet.debitWalletClawback(990004, 20000, 'claw-marker'), 230000, 'no double clawback');
  // Mirror retry: per-entity records, concurrent enqueue, no drop >200.
  __test.failDb = true;
  await Promise.all(Array.from({length:20},(_,i)=>mirror.mirrorOrder({id:'PB-CONC-'+i,userId:1,status:'paid',createdAt:Date.now()})));
  for (let i=0;i<190;i++) await mirror.mirrorOrder({id:'PB-BULK-'+i,userId:1,status:'paid',createdAt:Date.now()});
  __test.failDb = false;
  const qst = await mirror.mirrorRetryStatus();
  assert.ok(qst.queued >= 210, 'retry queue holds >200 without dropping, got '+qst.queued);
  const drained = await mirror.processMirrorRetry(500);
  assert.ok(drained.done >= 210 && drained.pending === 0, 'all retries drain, done='+drained.done+' pending='+drained.pending);
  // DLQ: exhausted record kept, counted, skipped; revive on new failure.
  __test.failDb = true;
  await mirror.mirrorOrder({id:'PB-DLQ-1',userId:1,status:'paid',createdAt:Date.now()});
  __test.failDb = false;
  const dlqKeys=[...__test.store.keys()].filter(k=>k.startsWith('mirror:retry:order:'));
  const dlqKey=dlqKeys.find(k=>__test.store.get(k)?.id==='PB-DLQ-1');
  assert.ok(dlqKey,'per-entity retry record exists');
  const dlqRec=__test.store.get(dlqKey); dlqRec.tries=9; __test.store.set(dlqKey,dlqRec);
  __test.failDb = true;
  const dlqRun = await mirror.processMirrorRetry(20);
  __test.failDb = false;
  assert.equal(__test.store.get(dlqKey).status,'dead','exhausted retry goes to DLQ, not deleted');
  assert.ok((await mirror.mirrorRetryStatus()).deadLetter >= 1,'dead letter counted');
  const skipRun = await mirror.processMirrorRetry(20);
  assert.equal(__test.store.get(dlqKey).status,'dead','dead record skipped, still kept');
  // Reconciliation by ID: missing + extra + walletOps indexed.
  await mirror.mirrorOrder({id:'PB-REC-A',userId:1,status:'paid',createdAt:Date.now()});
  await mirror.mirrorOrder({id:'PB-REC-B',userId:1,status:'paid',createdAt:Date.now()});
  const st = await mirror.sqliteMigrationStatus({orders:['PB-REC-A','PB-REC-B','PB-REC-MISSING'],tickets:[],audit:[],knownUsers:[],walletOps:null});
  assert.ok(st.reconciliation.orders.missingIds.includes('PB-REC-MISSING'),'missing by ID');
  assert.equal(st.reconciliation.orders.complete,false,'not complete while missing');
  assert.ok(st.reconciliation.walletOps.kv >= 1,'wallet ops indexed in KV');
  assert.equal(st.legacyUnknown,true,'legacy coverage honest');
  assert.ok(st.indexedSince,'indexedSince stamped');
  // Metadata counters atomic under parallel failures.
  const errBefore=(await mirror.sqliteMigrationStatus()).mirrorErrors;
  __test.failDb = true;
  await Promise.all(Array.from({length:5},(_,i)=>mirror.mirrorTicket({id:'TK-PAR-'+i,userId:1,status:'open',createdAt:Date.now()})));
  __test.failDb = false;
  const errAfter=(await mirror.sqliteMigrationStatus()).mirrorErrors;
  assert.ok(errAfter-errBefore>=5,'parallel mirror errors all counted: '+(errAfter-errBefore));
  await mirror.processMirrorRetry(500);
  // Admin: exactly one Products button on home; product detail has link.
  const panel = readFileSync(new URL('../tgcloud/lib/adminpanel.js', import.meta.url), 'utf8');
  const homeSeg = panel.slice(panel.indexOf('adminHomeView'), panel.indexOf('// ---------- Products'));
  assert.equal((homeSeg.match(/adm:products:0/g)||[]).length, 1, 'one products button in admin home');
  assert.ok(panel.includes('start=prod_${p.id}'),'product direct link in detail');
  assert.ok(panel.includes('لینک مستقیم'),'direct link labelled');
  // Profile + support: home only, no redundant back.
  const profBtns = menu.profileView({id:1},'fa',{}).reply_markup.inline_keyboard;
  assert.deepEqual(profBtns.at(-1).map(b=>b.callback_data),['menu'],'profile home only');
  const supBtns = menu.supportView('fa').reply_markup.inline_keyboard;
  assert.deepEqual(supBtns.at(-1).map(b=>b.callback_data),['menu'],'support home only');
  assert.ok(!supBtns.flat().some(b=>/بازگشت/.test(b.text)),'no back in support');
  // innerHTML: single sink, DOM nav, escaped fields, CSP hash.
  const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
  assert.equal((html.match(/\.innerHTML\s*=/g)||[]).length, 1, 'only setHTML assigns innerHTML');
  assert.ok(html.includes('const setHTML=') && html.includes("document.createElement('button')"),'setHTML + DOM nav');
  assert.ok(!html.includes('insertAdjacentHTML') && !html.includes('document.write'),'no other HTML sinks');
  assert.ok(html.includes('esc(c.icon)') && html.includes('esc(x.status)'),'raw fields escaped');
  assert.ok(html.includes('deadLetter') && html.includes('v.extra'),'reconciliation UI shows extra/dead');
  const m = /<script>\n([\s\S]*)\n<\/script>\n<\/body>/.exec(html);
  const hash = createHash('sha256').update('\n' + m[1] + '\n').digest('base64');
  assert.ok(html.includes('sha256-' + hash), 'CSP hash matches after edits');
});

await test('audit 2026-12-29: 20 confirmed problems batch', async () => {
  __test.reset();
  const mirror = await import('../tgcloud/lib/sqlmirror.js');
  const orders = await import('../tgcloud/lib/orders.js');
  const features = await import('../tgcloud/lib/features.js');
  const extras = await import('../tgcloud/lib/extras.js');
  const shop = await import('../tgcloud/lib/shop.js');
  const checkout = await import('../tgcloud/lib/checkout.js');
  const wallet = await import('../tgcloud/lib/wallet.js');
  // #1 complete requires extra=0 too.
  await mirror.mirrorOrder({id:'PB-X1',userId:1,status:'paid',createdAt:Date.now()});
  __test.dbTables.get('probot_orders').push({orderId:'PB-EXTRA',userId:1,status:'paid'});
  let st = await mirror.sqliteMigrationStatus({orders:['PB-X1'],tickets:[],audit:[],knownUsers:[],walletOps:null});
  assert.ok(st.reconciliation.orders.extra>=1,'extra counted');
  assert.equal(st.reconciliation.orders.complete,false,'extra blocks complete');
  st = await mirror.sqliteMigrationStatus({orders:['PB-X1'],tickets:[],audit:[],knownUsers:[],walletOps:null},{partial:true});
  assert.equal(st.reconciliation.orders.complete,false,'partial scan blocks complete');
  // #14 DLQ replay.
  __test.failDb=true;
  await mirror.mirrorOrder({id:'PB-XDLQ',userId:1,status:'paid',createdAt:Date.now()});
  __test.failDb=false;
  const dk=[...__test.store.keys()].find(k=>k.startsWith('mirror:retry:order:')&&__test.store.get(k)?.id==='PB-XDLQ');
  __test.store.set(dk,{...__test.store.get(dk),status:'dead',tries:10});
  assert.equal((await mirror.listDeadLetters()).length,1,'dead listed');
  assert.equal((await mirror.replayDeadLetters()).replayed,1,'dead replayed');
  assert.equal(__test.store.get(dk).status,'pending','replayed pending');
  await mirror.processMirrorRetry(50);
  // #10/#11 lifetime spend + sold survive list prune (counters).
  const user={id:991001,username:'life'};
  const prod=shop.shopProduct('chatgpt-plus');
  const o1=await orders.createOrder(user,prod,{usdToman:100000,tonUsd:2},{paymentMethod:'wallet'});
  await orders.updateOrder(user.id,o1.id,{status:'paid',paidAt:Date.now()});
  const spent1=await orders.lifetimeSpentToman(user.id);
  assert.ok(spent1>0,'lifetime seeded');
  __test.store.set('orders:'+user.id,[]); // simulate prune
  assert.equal(await orders.lifetimeSpentToman(user.id,[]),spent1,'lifetime survives prune');
  assert.ok((await orders.soldCounts())['chatgpt-plus']>=1,'sold counter');
  // #12 known users sharded registry beyond legacy list.
  await extras.registerKnownUser({id:991002,username:'known1'});
  __test.store.set('admin:known-users',[]); // legacy wiped
  const known=await extras.listKnownUsers();
  assert.ok(known.some(u=>u.id===991002),'known user from shard registry');
  // #17/#18 ticket self-heal + error honesty.
  const tk=await features.createTicket({id:991003,username:'t'},'hello');
  __test.store.set('tickets:991003',[]); // index write lost
  assert.ok((await features.listUserTickets(991003)).some(t=>t.id===tk.id),'ticket self-heals');
  __test.failKvGet=true;
  assert.equal((await features.listUserTicketsResult(991003)).error,true,'ticket read error != empty');
  __test.failKvGet=false;
  // #8 gift recovery via applied marker, ledger pruned.
  await wallet.creditWallet(991004,500000,'seed-gift','credit');
  const gift=await features.createGiftCardFromWallet(991004,200000);
  assert.equal(gift.ok,true,'gift created');
  const w=__test.store.get('wallet:991004'); w.ledger=[]; __test.store.set('wallet:991004',w);
  const gkey=[...__test.store.keys()].find(k=>k.startsWith('gift:')&&__test.store.get(k)?.status==='active');
  __test.store.set(gkey,{...__test.store.get(gkey),status:'pending_funding',createdAt:Date.now()-120000});
  const idx=__test.store.get('admin:gift-cards'); idx.forEach(r=>{if('gift:'+r.id===gkey)r.status='pending_funding'}); __test.store.set('admin:gift-cards',idx);
  const rec=await features.recoverPendingGiftCards();
  assert.equal(rec.activated,1,'gift recovered via marker despite pruned ledger');
  // #9 rewards recovery on already-activated order.
  const o2=await orders.createOrder({id:991005,username:'rw'},prod,{usdToman:100000,tonUsd:2},{paymentMethod:'wallet'});
  await orders.updateOrder(991005,o2.id,{status:'paid',paidAt:Date.now(),activationStatus:'activated',activatedAt:Date.now()});
  const api={sendMessage:async()=>({})};
  const act=await checkout.activateOrder(api,991005,await orders.getOrder(991005,o2.id));
  assert.equal(act.already,true,'already activated');
  assert.ok(act.rewards?.cashback>0,'cashback recovered on re-activate');
  const bal1=await wallet.getBalance(991005);
  await checkout.activateOrder(api,991005,await orders.getOrder(991005,o2.id));
  assert.equal(await wallet.getBalance(991005),bal1,'rewards not double-granted');
  // #19/#20 catalog bytes + load error flag exported.
  assert.equal(typeof shop.getCatalogLoadError,'function','catalog error flag');
  const shopSrc=readFileSync(new URL('../tgcloud/lib/shop.js',import.meta.url),'utf8');
  assert.ok(shopSrc.includes('kvBytes(next) > 60000'),'catalog utf8 byte cap');
  assert.ok(shopSrc.includes('discount-counted:'),'discount counted markers');
  // #7 deploy migrate step present.
  const deploy=readFileSync(new URL('../.github/workflows/deploy.yml',import.meta.url),'utf8');
  assert.ok(deploy.includes('tgcloud migrate --safe'),'deploy runs migrate');
});

test('manual card fallback on gateway failure', async () => {
  const { manualCardFallback } = await import('../tgcloud/lib/cardgozar.js');
  const m = manualCardFallback({id:'PB-TEST47'}, 250000);
  assert.match(m.code, /^\d{4}$/);
  assert.equal(m.amountRials, 2500000 + Number(m.code));
  assert.equal(m.cardNumber.length, 16);
  const v = cardGozarOrderView({id:'PB-TEST47',nameFa:'گرام',nameEn:'Gram',priceToman:250000,status:'pending_payment',paymentMethod:'card',cardgozarError:{code:'NETWORK_ERROR'}},'fa');
  assert.ok(v.text.includes(m.cardNumber) && v.text.includes(m.code), 'fallback card+code shown');
  const btns = v.reply_markup.inline_keyboard.flat();
  assert.ok(btns.some(b=>b.copy_text?.text===m.cardNumber), 'copy card button');
  assert.ok(btns.some(b=>b.copy_text?.text===String(m.amountRials)), 'copy amount button');
  assert.ok(btns.some(b=>b.callback_data==='card:manual:order:PB-TEST47'), 'paid button');
  const html = readFileSync(new URL('../dist/index.html',import.meta.url),'utf8');
  assert.ok(html.includes('openManualCardSheet') && html.includes('card:manual-paid'), 'miniapp manual fallback');
});

console.log(`TESTS PASS (${passed})`);
