import assert from 'node:assert/strict';
import { __test, kv } from './sdk-stub.mjs';
import { rateCategoryView, fetchJsonWithRetry, getTonUsd, getPricingRates } from '../tgcloud/lib/rates.js';
import { SHOP_PRODUCTS, shopProduct, toggleNotify, isProductAvailable, popularProducts, POPULAR_PRODUCT_IDS, aiHubSubcategories, durationMonthsOf, SHOP_GROUPS, shopGroup, brandsInGroup, groupProducts, groupOfBrand, shopCategory, shopProducts, starsCustomProduct, TELEGRAM_SUBCATEGORIES } from '../tgcloud/lib/shop.js';
import {
  getWallet, createTopup, creditTopup, debitWallet, setWalletLocked, refundWallet,
  claimChargeId, getBalance,
  DAILY_TOPUP_LIMIT_TOMAN, DAILY_DEBIT_LIMIT_TOMAN,
} from '../tgcloud/lib/wallet.js';
import { createOrder, orderFulfillmentStatus, updateOrder, listOrdersResult, soldCounts, getOrder, listAllOrders, rebuildOrderIndex } from '../tgcloud/lib/orders.js';
import { checkoutWallet, checkoutSupport, refundOrder, activateOrder } from '../tgcloud/lib/checkout.js';
import { addToCart, getCartResult, toggleFavorite, getRecentViewed, recordRecentView, maintenanceOn, setMaintenance } from '../tgcloud/lib/extras.js';
import { setPromoApplied } from '../tgcloud/lib/orders.js';
import { api } from 'sdk';
import { statusLabel, trackOrderView, purchasesView, termsView, cartView, topupsView, shopAiHubView, invoiceView, shopView, shopGroupView, shopTelegramView, shopTelegramStarsView, shopProductView, favoritesView, inviteView, promoView, navRow, searchResultsView, cardGozarOrderView, cardGozarTopupView, mainMenu, homeView, profileView, supportView, addFundsView, replyKeyboard } from '../tgcloud/lib/menu.js';
import messageHandler from '../tgcloud/handlers/message.js';
import callbackHandler from '../tgcloud/handlers/callback_query.js';
import preCheckoutHandler from '../tgcloud/handlers/pre_checkout_query.js';
import { ADMIN_CHAT_ID, CARDGOZAR_API_KEY, CARDGOZAR_API_BASE_URL, CARDGOZAR_CREATE_INVOICE_PATH, CARDGOZAR_VERIFY_INVOICE_PATH } from '../tgcloud/lib/config.js';
import { cardGozarConfigured, createCardGozarInvoice, verifyCardGozarInvoice, confirmCardGozarOrder, confirmCardGozarTopup, tomanToRials } from '../tgcloud/lib/cardgozar.js';
import { dailyWalletUsage } from '../tgcloud/lib/wallet.js';
import { paginate, rateLimit, setBlacklisted, isBlacklisted, addAdminNote, listAdminNotes, auditLog, listAuditLog, createTicket, listUserTickets, updateTicket, addReview, productReviews, renewalReminders, monthlySpend, featureOn, setFeatureFlag, featureFlags, grantOrderRewards, referralDiscountPercentForPurchase, listReferralCodes, listReferralEvents, createGiftCard, redeemGiftCard, listGiftCards, spinWheel, spinStatus, spinPrize, setVip, vipStatus, systemStatus, orderInvoiceText, ordersCsv, usersCsv, referralFraudCheck } from '../tgcloud/lib/features.js';
import { creditWallet } from '../tgcloud/lib/wallet.js';
import { parseStartParam, recordStart } from '../tgcloud/lib/referral.js';
import { effectiveDiscount } from '../tgcloud/lib/checkout.js';
import { validateDiscountForUser, searchProducts, createAdminDiscountCode, listAdminDiscountCodes, discountedToman, finalPriceUsd, finalPriceTon, priceTomanFor, SERVICE_MARGIN, roundToman } from '../tgcloud/lib/shop.js';
import { getLang, setLang } from '../tgcloud/lib/user.js';
import { createGiftCardFromWallet, listUserGiftCards, recoverPendingGiftCards } from '../tgcloud/lib/features.js';
import { recordInterest, registerKnownUser } from '../tgcloud/lib/extras.js';
import { runAbandonedNudges, runPromoBroadcast, setMarketingOptOut, isMarketingOptedOut } from '../tgcloud/lib/marketing.js';
import { infoView } from '../tgcloud/lib/menu.js';
import { withLock, journal, listJournal, enqueueNotification, processNotificationQueue, reconciliation, analytics, expirySweep, enqueueBroadcast, runExpirySweep, listNotificationQueue } from '../tgcloud/lib/reliability.js';
import { upsertConfigServer, upsertConfigPlan, upsertDurationOption, upsertVolumeOption, upsertPricingRule, getPricingRules, setConfigFlags, getConfigFlags, getConfigCatalog, pricedCombinations, validateConfigSelection, validateConfigPaymentMethod, createConfigOrder, getConfigOrder, listConfigOrders, listAllConfigOrders, findConfigOrder, payConfigOrderWithWallet, markConfigOrderPaid, deliverConfigOrder, createConfigRenewalOrder, refundConfigOrder, getPrivateConfig, getConfigService, getConfigPlan, getConfigPlans, getConfigServers, listConfigServices, revokeConfigService, expireConfigOrdersForUser, expireConfigServicesForUser, configExpirySweep, reconcileConfigServerCapacity, validateConfigLink, getConfigServer, rejectConfigOrder, cancelConfigOrder, restoreConfigService, removePricingRule, moveConfigPlan, getConfigServiceAdmin, getConfigOrderAdmin, getConfigAdminStats, configPlanLocationIds, listAllConfigServices, findPricingRule } from '../tgcloud/lib/config_store.js';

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

await test('rates force refresh reaches TGJU loader for currency and gold', async () => {
  let usdRial = 2895000;
  __test.fetchHandler = async () => jsonResponse(tgjuPayload(usdRial));
  const first = await rateCategoryView('currency', 'fa', false);
  assert.match(first.text, /289,500/);
  usdRial = 3000000;
  const cached = await rateCategoryView('currency', 'fa', false);
  assert.match(cached.text, /289,500/);
  const refreshed = await rateCategoryView('currency', 'fa', true);
  assert.match(refreshed.text, /300,000/);
  const callsBeforeGold = __test.fetchCalls.length;
  await rateCategoryView('gold', 'fa', true);
  assert.ok(__test.fetchCalls.length > callsBeforeGold, 'gold refresh must refetch TGJU');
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
  assert.ok(SHOP_PRODUCTS.filter((p) => p.category === 'config').every((p) => p.available === false && p.priceUsd == null), 'config plans have no price yet');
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
  assert.deepEqual(parseStartParam('/start prod_claude-pro'), { referrerId: null, productId: 'claude-pro' });
  assert.deepEqual(parseStartParam('/start ref_123'), { referrerId: 123, productId: null });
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
  assert.match(inv, /فاکتور پروبات/); assert.match(inv, /289,500/); assert.match(inv, new RegExp(order.id));
  const csv = ordersCsv([{ id: 'PB-1', userId: 1, username: '=cmd', nameEn: 'a,"b"', priceUsd: 24, status: 'paid', createdAt: Date.now() }]);
  assert.match(csv, /order_id,user_id/);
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
  assert.match(track.payload.text, new RegExp(o.id));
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
  assert.deepEqual(SHOP_GROUPS.map(g=>g.id), ['ai','social','tools','virtualnumbers','config']);
  const shopBtns = shopView('fa').reply_markup.inline_keyboard.flat();
  assert.ok(!shopBtns.some(b=>b.callback_data==='shop:cat:aihub'), 'API keys not on catalog top anymore');
  for (const g of ['ai','social','tools','virtualnumbers','config'])
    assert.ok(shopBtns.some(b=>b.callback_data===`shop:group:${g}`), g);
  assert.ok(!shopBtns.some(b=>b.callback_data==='shop:cat:chatgpt'), 'brands not flat in catalog');
  assert.deepEqual(brandsInGroup('ai').map(c=>c.id).slice(0,4), ['chatgpt','claude','gemini','grok']);
  for (const b of ['lovable','antigravity','huggingface','muse']) assert.ok(brandsInGroup('ai').some(c=>c.id===b), b);
  assert.deepEqual(brandsInGroup('social').map(c=>c.id), ['youtube','telegram','discord','linkedin','x','facebook','tiktok','kick','twitch','spotify','netflix','applemusic','youtubemusic','soundcloud'], 'entertainment brands at end of social');
  assert.deepEqual(brandsInGroup('tools').map(c=>c.id), ['notion','canva','duolingo','capcut','grammarly','tradingview','figma','inshot','adobe','microsoft365','googleone']);
  assert.equal(shopGroup('entertainment'), null, 'no separate entertainment group');
  assert.ok(!shopBtns.some(b=>b.callback_data==='shop:group:entertainment'));
  assert.deepEqual(brandsInGroup('config'), []);
  // The config group opens the dynamic store (Phase 3), not fixed products.
  // With no seed (sales off by default) the store says sales are paused.
  await callbackHandler({ id: 'cb1', data: 'shop:group:config', from: { id: 301, first_name: 'M' }, message: { chat: { id: 301 }, message_id: 1 } });
  const cm = __test.apiCalls.filter((c) => c.name === 'editMessageMedia' && c.payload.chat_id === 301).at(-1)?.payload;
  assert.ok(cm?.media?.media?.endsWith('config-banner.jpg'), 'config store keeps the CONFIG banner');
  assert.match(cm?.media?.caption ?? '', /فروشگاه کانفیگ/);
  assert.match(cm?.media?.caption ?? '', /متوقف است/, 'sales off by default');
  const cbtns = cm?.reply_markup?.inline_keyboard?.flat() ?? [];
  assert.ok(!cbtns.some((b) => String(b.callback_data ?? '').startsWith('shop:product:config-')), 'no fixed config products anymore');
  assert.ok(!cbtns.some((b) => (b.text ?? '').includes('اکانت تست')), 'free test account hidden');
  assert.ok(!cbtns.some((b) => (b.text ?? '').includes('مقدار دلخواه')), 'custom amount removed');
  assert.ok(cbtns.some((b) => b.callback_data === 'vpn:my-services'), 'store links to My Services');
  const grouped = new Set(SHOP_GROUPS.flatMap(g=>g.brands));
  for (const p of SHOP_PRODUCTS) assert.ok(grouped.has(p.category) || p.category==='aihub', `orphan ${p.id}`); // ai hub: custom product not a brand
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
    [50,75,100,150,250,350,500,750,1000,1500,2500].map(n=>`tg-stars-${n}`));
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
    assert.match(p.nameFa, /هر ۱ میلیون توکن/, p.id);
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
  const lastText = () => __test.apiCalls.filter((c) => c.name === 'sendMessage' && c.payload.chat_id === uid).at(-1)?.payload.text ?? '';
  // Screenshot bug: custom-Stars prompt and search prompt both pending,
  // /start shown, then the search query was rejected as invalid Stars.
  __test.store.set(`stars-wait:${uid}`, 1);
  __test.store.set(`search-wait:${uid}`, 1);
  __test.store.set(`ticket-wait:${uid}`, 1);
  await msg('/start');
  for (const k of ['stars-wait','search-wait','ticket-wait','gift-wait','topup-wait','watch-wait','promo-wait'])
    assert.equal(__test.store.get(`${k}:${uid}`) ?? null, null, `${k} cleared by /start`);
  await msg('دولینگو');
  assert.match(lastText(), /نتایج جستجو/, 'plain text after /start searches by default, not eaten by stale Stars prompt');
  // Opening search from the menu replaces a pending Stars prompt (exclusive).
  __test.store.set(`stars-wait:${uid}`, 1);
  await tap('shop:search');
  assert.equal(__test.store.get(`stars-wait:${uid}`) ?? null, null, 'search tap clears Stars prompt');
  assert.equal(__test.store.get(`search-wait:${uid}`), 1, 'search prompt armed');
  await msg('دولینگو');
  assert.match(lastText(), /نتایج جستجو/, 'query runs as search, not Stars amount');
  // Back/home menu tap cancels a pending prompt instead of leaving it armed.
  __test.store.set(`stars-wait:${uid}`, 1);
  __test.store.set(`search-wait:${uid}`, 1);
  await tap('menu');
  assert.equal(__test.store.get(`stars-wait:${uid}`) ?? null, null, 'home tap clears Stars prompt');
  assert.equal(__test.store.get(`search-wait:${uid}`) ?? null, null, 'home tap clears search prompt');
  await msg('دولینگو');
  assert.match(lastText(), /نتایج جستجو/, 'plain text after leaving a section searches by default');
  // Active custom-Stars prompt owns numeric input: 500 means 500 Stars,
  // never a product search, even with a stale search flag also armed.
  __test.store.set(`stars-wait:${uid}`, 1);
  __test.store.set(`search-wait:${uid}`, 1);
  await msg('۵۰۰');
  assert.doesNotMatch(lastText(), /نتایج جستجو/, 'numeric input in Stars prompt is not a search');
  assert.match(lastText(), /استارز/, 'numeric input opens the custom Stars product');
  assert.equal(__test.store.get(`stars-wait:${uid}`) ?? null, null, 'Stars prompt consumed');
  // Both flags armed + non-numeric text: legacy stale state resolves to search.
  __test.store.set(`stars-wait:${uid}`, 1);
  __test.store.set(`search-wait:${uid}`, 1);
  await msg('دولینگو');
  assert.match(lastText(), /نتایج جستجو/, 'non-numeric text with search armed runs as search');
  // Stars prompt alone + non-numeric text stays in the prompt with an
  // error; search resumes only after leaving the section or /start.
  __test.store.set(`stars-wait:${uid}`, 1);
  await msg('دولینگو');
  assert.match(lastText(), /حداقل ۵۰ استارز/, 'non-numeric text in Stars-only prompt errors, no search');
  assert.equal(__test.store.get(`stars-wait:${uid}`), 1, 'Stars prompt stays armed after invalid text');
  await msg('/start');
  await msg('دولینگو');
  assert.match(lastText(), /نتایج جستجو/, 'after /start plain text searches again');
  // A numeric amount under the minimum still errors with back/home buttons.
  __test.store.set(`stars-wait:${uid}`, 1);
  await msg('10');
  const invalid = __test.apiCalls.filter((c) => c.name === 'sendMessage' && c.payload.chat_id === uid).at(-1);
  assert.match(invalid.payload.text, /حداقل ۵۰ استارز/);
  assert.deepEqual(invalid.payload.reply_markup.inline_keyboard.at(-1), navRow('fa', 'shop:tgsub:tg-stars'));
});

await test('recently viewed: max 2 green full-width in catalog above cart/favorites', async () => {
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
  const ent = idx('shop:group:config'), cart = idx('cart');
  assert.ok(ent >= 0 && cart > ent);
  const recentRows = rows.slice(ent+1, cart);
  assert.equal(recentRows.length, 2, 'two recent rows between last group and cart/favorites');
  for (const r of recentRows) { assert.equal(r.length, 1, 'full width'); assert.equal(r[0].style, 'success', 'green'); }
  assert.deepEqual(recentRows.map(r=>r[0].callback_data),
    ['shop:product:netflix-standard','shop:product:claude-pro']);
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
      order_token: 'inv-1', payment_url: 'https://pay.example/inv-1', final_amount: 5000123,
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
  assert.equal(inv.paymentUrl, 'https://pay.example/inv-1');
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

  const uid = 909;
  __test.store.set(`orders:${uid}`, [{
    id: 'PB-CG1', userId: uid, productId: 'claude-pro', nameFa: 'کلاد', nameEn: 'Claude',
    priceUsd: 24, priceToman: 500000, paymentMethod: 'card', status: 'pending_payment',
    activationStatus: 'not_started', createdAt: Date.now(),
    cardgozarInvoiceId: 'inv-1', cardgozarPaymentUrl: 'https://pay.example/inv-1',
  }]);
  const orderView = cardGozarOrderView(__test.store.get(`orders:${uid}`)[0], 'fa');
  assert.equal(orderView.reply_markup.inline_keyboard[0][0].url, 'https://pay.example/inv-1', 'payment_url button');
  assert.equal(orderView.reply_markup.inline_keyboard[1][0].callback_data, 'card:check:order:PB-CG1', 'polling check button');
  const order = __test.store.get(`orders:${uid}`)[0];
  const c1 = await confirmCardGozarOrder(uid, order, verification);
  assert.equal(c1.newlyPaid, true);
  assert.equal(c1.order.status, 'paid');
  const c2 = await confirmCardGozarOrder(uid, c1.order, verification);
  assert.equal(c2.newlyPaid, false, 'second poll is idempotent');

  const topup = await createTopup({ id: uid }, 500000, 289500, 100);
  assert.ok(topup);
  const attachedTopup = { ...topup, cardgozarInvoiceId: 'inv-1', cardgozarPaymentUrl: 'https://pay.example/inv-1' };
  const topupView = cardGozarTopupView(attachedTopup, 'fa', 0);
  assert.equal(topupView.reply_markup.inline_keyboard[0][0].url, 'https://pay.example/inv-1');
  assert.equal(topupView.reply_markup.inline_keyboard[1][0].callback_data, `card:check:topup:${topup.id}`);
  const t1 = await confirmCardGozarTopup(uid, topup, verification);
  assert.equal(t1.newlyPaid, true);
  assert.equal(t1.balance, 500000);
  const t2 = await confirmCardGozarTopup(uid, t1.topup, verification);
  assert.equal(t2.newlyPaid, false, 'second poll does not credit twice');
  assert.equal(await getBalance(uid), 500000);

  // Bot fallback with the shipped empty key: card choice still routes to
  // support instructions and makes no CardGozar fetch.
  __test.store.set('rates:v3:tgju', { at: Date.now(), data: { toman: { USD: 289500 }, changes: {}, _at: Date.now() } });
  __test.fetchHandler = async () => { throw new Error('no network expected'); };
  await callbackHandler({
    id: 'cbCG', data: 'shop:pay:card:claude-pro',
    from: { id: 910, first_name: 'M' }, message: { chat: { id: 910 }, message_id: 1 },
  });
  const edited = __test.apiCalls.filter((c) => c.name === 'editMessageText' && c.payload.chat_id === 910).at(-1);
  assert.match(edited.payload.text, /پشتیبانی/, 'empty key falls back to support flow');
});

await test('cardgozar: sdk json body, provider error detail, transient retry, retry view', async () => {
  // Body must go through fetch.body.json when the runtime provides it.
  let seenBody = null;
  const helperFetch = async (url, options) => { seenBody = options.body; return jsonResponse({ status: 'success', order_token: 'ord_1', payment_url: 'https://pay.example/ord_1', final_amount: 1000 }); };
  helperFetch.body = { json: (v) => ({ __sdkJsonBody: v }) };
  const inv = await createCardGozarInvoice({ amountToman: 100000, reference: 'PB-H' }, { apiKey: 'k', fetchFn: helperFetch });
  assert.equal(inv.ok, true);
  assert.equal(seenBody.__sdkJsonBody.amount, 1000000, 'json body helper used, rials amount');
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
      return jsonResponse({ status: 'success', order_token: 'ord_2', payment_url: 'https://pay.example/ord_2', final_amount: 1000 }); },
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
      return jsonResponse({ status: 'success', order_token: 'ord_3', payment_url: 'https://pay.example/ord_3', final_amount: 1000 }); },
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
  // Rates button is off home for now (code stays behind /rates); cart takes its place.
  assert.ok(!flat.includes('rates')); assert.ok(flat.includes('cart'));
  assert.equal(rows.at(-1)[1].callback_data, 'cart');
  assert.equal(rows.at(-1)[1].text, '🛒 سبد خرید');
  assert.equal(rows.at(-1)[1].style, 'success', 'cart button is green');
  assert.equal(rows[0][0].style, 'primary', 'mini app button is blue');
  assert.ok(mainMenu('en').inline_keyboard.flat().some(b=>b.callback_data==='cart' && b.text==='🛒 Cart'));
  // Bottom reply keyboard is removed, not recreated.
  assert.deepEqual(replyKeyboard('fa'), { remove_keyboard: true });
  const prof = profileView({id:1},'fa',{}).reply_markup.inline_keyboard.flat().map(b=>b.callback_data);
  assert.ok(prof.includes('purchases')); assert.ok(prof.includes('info'));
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
  assert.equal(sup[0][0].callback_data,'ticket:new');
  assert.equal(sup[1][0].url,'https://t.me/prmpli');
  assert.equal(sup[2][0].url,'https://t.me/pgapy');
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
  assert.equal((await validateDiscountForUser('FIRST10',1402)).ok,true,'not consumed before payment');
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
  assert.ok(cbs.includes('ledger'), 'ledger kept: real wallet history');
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
await test('marketing: abandoned interest 10% after a day, promo broadcast every 3 days', async () => {
  const now = Date.now();
  await registerKnownUser({ id: 1605, username: 'buyer' });
  await recordInterest(1605, 'chatgpt-plus', 'cart', now - 25 * 3600000);
  const first = await runAbandonedNudges(now);
  assert.equal(first.sent, 1, 'one abandoned nudge after a day');
  const queue = await listNotificationQueue();
  const msg = queue.find((x) => x.chatId === 1605);
  assert.ok(msg && /WINBACK-/.test(msg.text) && msg.replyMarkup, 'personal 10% code + product button');
  const code = msg.text.match(/WINBACK-[A-Z0-9]+/)[0];
  assert.equal((await validateDiscountForUser(code, 1605)).percent, 10);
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
  const cur = await rateCategoryView('currency', 'fa', true);
  assert.match(cur.text, /TON: 211,335 تومان \(\$0\.7300\)/, 'TON in currency rates');
  // Premium: $28.99 list +10% converted at live TON
  const prem = shopProduct('tg-premium-12m');
  assert.equal(finalPriceTon(prem, 0.73), 43.6836);
  const o1 = await createOrder({ id: 1801 }, prem, rates, { paymentMethod: 'card' });
  assert.equal(o1.priceTon, 43.6836); assert.equal(o1.tonUsdRate, 0.73);
  assert.equal(o1.priceUsd, 31.89);
  assert.equal(o1.priceToman, priceTomanFor(prem, rates));
  // TON package: pay 1.1 TON worth for 1 TON (+10%), USD equiv at live rate
  const ton1 = shopProduct('tg-ton-1');
  assert.equal(finalPriceTon(ton1, 0.73), 1.1);
  assert.equal(finalPriceUsd(ton1, 0.73), 0.8);
  assert.equal(finalPriceUsd(ton1), null, 'fail closed without live TON rate');
  const o2 = await createOrder({ id: 1802 }, ton1, rates, { paymentMethod: 'card' });
  assert.equal(o2.priceTon, 1.1); assert.equal(o2.priceToman, 232469);
  assert.equal(await createOrder({ id: 1803 }, ton1, 289500, { paymentMethod: 'card' }), null, 'no TON rate, no order');
  const view = await shopProductView(prem, 'fa', 'ProBotTest', false);
  assert.match(view.text, /43\.6836 TON/, 'product page shows TON price');
  assert.doesNotMatch(view.text, /کارمزد/, 'no fee lecture on product page');
});

await test('Stars fixed 5,000 Toman each and clean product descriptions', async () => {
  const rates = { usdToman: 289500, tonUsd: 0.73, tonToman: 211335 };
  assert.equal(priceTomanFor(shopProduct('tg-stars-50'), rates), 250000);
  assert.equal(priceTomanFor(shopProduct('tg-stars-100'), rates), 500000);
  assert.equal(priceTomanFor(starsCustomProduct(73), rates), 365000);
  assert.equal(priceTomanFor(shopProduct('tg-stars-50'), rates, 10), 225000, 'discount still applies');
  assert.equal(finalPriceTon(shopProduct('tg-stars-50'), 0.73), null, 'Stars not TON-priced');
  const o = await createOrder({ id: 1804 }, shopProduct('tg-stars-50'), rates, { paymentMethod: 'card' });
  assert.equal(o.priceToman, 250000); assert.equal(o.priceTon, null);
  for (const prod of SHOP_PRODUCTS) {
    assert.ok(prod.descriptionFa.length < 190, prod.id + ' short description');
    assert.doesNotMatch(prod.descriptionFa, /کارمزد|قیمت نهایی شامل/, prod.id);
  }
  const view = await shopProductView(shopProduct('chatgpt-plus'), 'fa', 'ProBotTest', false);
  assert.match(view.text, /💰 قیمت:/); assert.match(view.text, /📅 مدت: یک ماه/);
  assert.match(view.text, /🛡️ اگه فعال نشد/); assert.match(view.text, /⏱️ فعال‌سازی تا ۲۴ ساعت/);
  assert.ok((view.text.match(/⭐/g) ?? []).length <= 1, 'few stars on product page');
  const sv = await shopProductView(shopProduct('tg-stars-50'), 'fa', 'ProBotTest', false);
  assert.match(sv.text, /250,000 تومان/);
});

// ---- Config store backend (Phase 2) ----
const cfgAdmin = ADMIN_CHAT_ID;
const cfgUser = (id) => ({ id, username: `u${id}` });
async function seedConfigCatalog() {
  await setConfigFlags(cfgAdmin, { configSales: true });
  assert.ok((await upsertConfigServer(cfgAdmin, { id: 'srv-de', name: 'Germany 1', country: 'DE', countryFa: 'آلمان', protocols: ['vless'], status: 'online', capacity: 2, published: true })).ok);
  assert.ok((await upsertConfigServer(cfgAdmin, { id: 'srv-nl', name: 'Netherlands 1', country: 'NL', countryFa: 'هلند', protocols: ['vless', 'trojan'], status: 'online', capacity: 1, published: true })).ok);
  assert.ok((await upsertConfigServer(cfgAdmin, { id: 'srv-off', name: 'France 1', country: 'FR', countryFa: 'فرانسه', protocols: ['vless'], status: 'offline', capacity: 5, published: true })).ok);
  assert.ok((await upsertConfigPlan(cfgAdmin, { id: 'plan-eco', nameFa: 'پلن اقتصادی', nameEn: 'Economy', icon: '🌱', serviceType: 'vpn', locationIds: ['srv-de', 'srv-nl', 'srv-off'], available: true, published: true, maxDevices: 2 })).ok);
  assert.ok((await upsertDurationOption(cfgAdmin, { id: 'dur-eco-30', planId: 'plan-eco', durationDays: 30, popular: true, active: true })).ok);
  assert.ok((await upsertDurationOption(cfgAdmin, { id: 'dur-eco-60', planId: 'plan-eco', durationDays: 60, popular: false, active: true })).ok);
  assert.ok((await upsertVolumeOption(cfgAdmin, { id: 'vol-eco-10', planId: 'plan-eco', volumeGb: 10, tier: 'eco', active: true })).ok);
  assert.ok((await upsertVolumeOption(cfgAdmin, { id: 'vol-eco-20', planId: 'plan-eco', volumeGb: 20, tier: 'eco', active: true })).ok);
  assert.ok((await upsertPricingRule(cfgAdmin, { id: 'rule-10-30-any', planId: 'plan-eco', volumeGb: 10, durationDays: 30, location: null, priceToman: 500000, originalPriceToman: 600000, active: true })).ok);
  assert.ok((await upsertPricingRule(cfgAdmin, { id: 'rule-10-30-de', planId: 'plan-eco', volumeGb: 10, durationDays: 30, location: 'srv-de', priceToman: 450000, originalPriceToman: 500000, active: true })).ok);
  assert.ok((await upsertPricingRule(cfgAdmin, { id: 'rule-20-30-any', planId: 'plan-eco', volumeGb: 20, durationDays: 30, location: null, priceToman: 900000, active: true })).ok);
  assert.ok((await upsertPricingRule(cfgAdmin, { id: 'rule-10-60-any', planId: 'plan-eco', volumeGb: 10, durationDays: 60, location: null, priceToman: 900000, active: true })).ok);
  assert.ok((await upsertPricingRule(cfgAdmin, { id: 'rule-20-60-expired', planId: 'plan-eco', volumeGb: 20, durationDays: 60, location: null, priceToman: 800000, active: true, validUntil: Date.now() - 1000 })).ok);
  assert.ok((await upsertPricingRule(cfgAdmin, { id: 'rule-20-60-off', planId: 'plan-eco', volumeGb: 20, durationDays: 60, location: null, priceToman: 800000, active: false })).ok);
}
const cfgSel = (over = {}) => ({ planId: 'plan-eco', volumeGb: 10, durationDays: 30, location: 'srv-de', ...over });

await test('config store catalog: admin seed, validation, pricing, sales flag', async () => {
  await seedConfigCatalog();
  assert.equal((await getConfigFlags()).configSales, true);
  const cat = await getConfigCatalog();
  assert.ok(cat.plans.some((p) => p.id === 'plan-eco'));
  assert.ok(cat.servers.some((s) => s.id === 'srv-de') && cat.servers.some((s) => s.id === 'srv-nl'));
  assert.ok(!cat.servers.some((s) => s.id === 'srv-off'), 'offline server not in catalog');
  assert.equal((await pricedCombinations('plan-eco')).length, 4, 'only live rules are priced');
  // Location-specific rule beats the generic rule.
  const de = await validateConfigSelection(cfgSel());
  assert.equal(de.ok, true); assert.equal(de.priceToman, 450000);
  const nl = await validateConfigSelection(cfgSel({ location: 'srv-nl' }));
  assert.equal(nl.ok, true); assert.equal(nl.priceToman, 500000, 'generic rule for other locations');
  assert.deepEqual(await validateConfigSelection(cfgSel({ volumeGb: 30 })), { ok: false, code: 'VOLUME_INVALID' });
  assert.deepEqual(await validateConfigSelection(cfgSel({ durationDays: 90 })), { ok: false, code: 'DURATION_INVALID' });
  assert.deepEqual(await validateConfigSelection(cfgSel({ location: 'srv-xx' })), { ok: false, code: 'LOCATION_INVALID' });
  assert.deepEqual(await validateConfigSelection(cfgSel({ location: 'srv-off' })), { ok: false, code: 'SERVER_OFFLINE' });
  assert.deepEqual(await validateConfigSelection(cfgSel({ volumeGb: 20, durationDays: 60 })), { ok: false, code: 'NOT_PRICED' }, 'expired + inactive rules do not price a combination');
  assert.deepEqual(await validateConfigSelection(cfgSel({ planId: 'plan-xx' })), { ok: false, code: 'PLAN_NOT_FOUND' });
  assert.deepEqual(validateConfigPaymentMethod('card'), { ok: false, code: 'CARD_NOT_CONFIGURED' }, 'card stays off while the key is empty');
  assert.equal(validateConfigPaymentMethod('wallet').ok, true);
  // Admin-only writes + record validation.
  assert.deepEqual(await upsertConfigServer(999, { id: 'srv-x', name: 'X', country: 'US', countryFa: 'آمریکا', protocols: ['vless'], status: 'online', capacity: 1, published: true }), { ok: false, code: 'FORBIDDEN' });
  assert.equal((await upsertConfigServer(cfgAdmin, { id: 'srv-bad', name: 'B', country: 'US', countryFa: 'آمریکا', protocols: ['unknown-proto'], status: 'online', capacity: 1, published: true })).code, 'INVALID_PROTOCOLS');
  assert.equal((await upsertPricingRule(cfgAdmin, { id: 'rule-zero', planId: 'plan-eco', volumeGb: 10, durationDays: 30, location: null, priceToman: 0, active: true })).code, 'INVALID_PRICE');
  assert.deepEqual(validateConfigLink('vless://abc'), { ok: true, protocol: 'vless' });
  assert.equal(validateConfigLink('https://example.com/x').ok, false);
  // Sales flag off blocks every selection.
  await setConfigFlags(cfgAdmin, { configSales: false });
  assert.deepEqual(await validateConfigSelection(cfgSel()), { ok: false, code: 'SALES_DISABLED' });
  assert.equal((await getConfigCatalog()).salesEnabled, false);
});

await test('config order: snapshot from rule only, reservation, idempotency', async () => {
  await seedConfigCatalog();
  const user = cfgUser(501);
  // A price smuggled in by the caller is ignored: the rule prices it.
  const r1 = await createConfigOrder(user, { ...cfgSel(), priceToman: 1, discountToman: 999999 }, { paymentMethod: 'wallet', idempotencyKey: 'k-1' });
  assert.equal(r1.ok, true);
  assert.equal(r1.order.selection.priceToman, 450000);
  assert.equal(r1.order.selection.originalPriceToman, 500000);
  assert.equal(r1.order.status, 'pending_payment');
  assert.equal(r1.order.selection.pricingRuleId, 'rule-10-30-de');
  assert.equal((await getConfigServer('srv-de')).reservedCount, 1);
  const rDup = await createConfigOrder(user, cfgSel(), { paymentMethod: 'wallet', idempotencyKey: 'k-1' });
  assert.equal(rDup.ok, true); assert.equal(rDup.duplicate, true); assert.equal(rDup.order.id, r1.order.id);
  assert.equal((await getConfigServer('srv-de')).reservedCount, 1, 'retry reserves nothing twice');
  const r2 = await createConfigOrder(user, cfgSel(), { paymentMethod: 'wallet', idempotencyKey: 'k-2' });
  assert.equal(r2.ok, true);
  assert.equal((await getConfigServer('srv-de')).reservedCount, 2);
  const r3 = await createConfigOrder(user, cfgSel(), { paymentMethod: 'wallet', idempotencyKey: 'k-3' });
  assert.deepEqual(r3, { ok: false, code: 'NO_CAPACITY' });
  assert.equal((await getConfigOrder(user.id, r1.order.id)).selection.planNameFa, 'پلن اقتصادی');
  assert.equal((await findConfigOrder(r1.order.id)).userId, user.id);
  assert.equal((await listAllConfigOrders(10)).length, 2);
});

await test('config wallet payment: debit once, idempotent, insufficient fails closed', async () => {
  await seedConfigCatalog();
  const user = cfgUser(502);
  await creditWallet(user.id, 1000000, 'seed-cfg-502');
  const { order } = await createConfigOrder(user, cfgSel(), { paymentMethod: 'wallet', idempotencyKey: 'pay-1' });
  const p1 = await payConfigOrderWithWallet(user.id, order.id);
  assert.equal(p1.ok, true); assert.equal(p1.balance, 550000);
  assert.equal(p1.order.status, 'pending_fulfillment');
  const p2 = await payConfigOrderWithWallet(user.id, order.id);
  assert.equal(p2.ok, true); assert.equal(p2.already, true);
  assert.equal(await getBalance(user.id), 550000, 'retry never charges twice');
  const poor = cfgUser(503);
  await creditWallet(poor.id, 100000, 'seed-cfg-503');
  const { order: o2 } = await createConfigOrder(poor, cfgSel(), { paymentMethod: 'wallet', idempotencyKey: 'pay-2' });
  const p3 = await payConfigOrderWithWallet(poor.id, o2.id);
  assert.equal(p3.ok, false); assert.equal(p3.code, 'INSUFFICIENT');
  assert.equal((await getConfigOrder(poor.id, o2.id)).status, 'pending_payment');
  assert.equal(await getBalance(poor.id), 100000);
});

await test('config manual delivery: admin only, link validation, owner-only secret', async () => {
  await seedConfigCatalog();
  const user = cfgUser(504);
  const { order } = await createConfigOrder(user, cfgSel(), { paymentMethod: 'manual', idempotencyKey: 'd-1' });
  const paid = await markConfigOrderPaid(user.id, order.id, { method: 'manual', actorId: cfgAdmin });
  assert.equal(paid.ok, true); assert.equal(paid.order.status, 'pending_fulfillment');
  assert.deepEqual(await deliverConfigOrder(999, user.id, order.id, 'vless://abc'), { ok: false, code: 'FORBIDDEN' });
  assert.deepEqual(await deliverConfigOrder(cfgAdmin, user.id, order.id, 'https://example.com/x'), { ok: false, code: 'INVALID_CONFIG_LINK' });
  assert.deepEqual(await deliverConfigOrder(cfgAdmin, user.id, order.id, null), { ok: false, code: 'CONFIG_LINK_REQUIRED' });
  const d1 = await deliverConfigOrder(cfgAdmin, user.id, order.id, 'vless://uuid@de.example.com:443?security=tls#de');
  assert.equal(d1.ok, true); assert.equal(d1.service.status, 'active');
  assert.equal(d1.service.volumeGbRemaining, 10);
  assert.equal(d1.order.status, 'active');
  assert.equal((await getConfigServer('srv-de')).reservedCount, 0);
  assert.equal((await getConfigServer('srv-de')).activeCount, 1);
  const d2 = await deliverConfigOrder(cfgAdmin, user.id, order.id, 'vless://other@de.example.com:443#de');
  assert.equal(d2.ok, true); assert.equal(d2.already, true); assert.equal(d2.service.id, d1.service.id);
  assert.equal((await listConfigServices(user.id)).length, 1);
  // The secret is only for the owner of an active service.
  const priv = await getPrivateConfig(user.id, d1.service.id);
  assert.equal(priv.ok, true); assert.equal(priv.configLink, 'vless://uuid@de.example.com:443?security=tls#de');
  assert.deepEqual(await getPrivateConfig(9999, d1.service.id), { ok: false, code: 'NOT_FOUND' });
  const svc = (await listConfigServices(user.id))[0];
  assert.ok(!('configLink' in svc), 'service summary never carries the link');
  const sum = (await listAllConfigOrders(10))[0];
  assert.ok(!('configLink' in sum), 'order index never carries the link');
  const queue = await kv.get('admin:notify-queue');
  const note = (queue ?? []).find((x) => x.dedupeKey === `cfg:deliver:${order.id}`);
  assert.ok(note && !note.text.includes('vless://'), 'delivery notification never contains the link');
  // Revoke: admin only; the link dies immediately, the server-side kill
  // is flagged as still required (no server connection).
  assert.deepEqual(await revokeConfigService(999, user.id, d1.service.id), { ok: false, code: 'FORBIDDEN' });
  const rv = await revokeConfigService(cfgAdmin, user.id, d1.service.id, 'leaked link');
  assert.equal(rv.ok, true); assert.equal(rv.serverActionRequired, true);
  assert.equal(rv.service.status, 'revoked');
  assert.equal((await getConfigServer('srv-de')).activeCount, 0);
  assert.deepEqual(await getPrivateConfig(user.id, d1.service.id), { ok: false, code: 'NOT_ACTIVE' });
});

await test('config refund: wallet once, stars without charge never wallet, service revoked', async () => {
  await seedConfigCatalog();
  const user = cfgUser(505);
  await creditWallet(user.id, 1000000, 'seed-cfg-505');
  const { order } = await createConfigOrder(user, cfgSel(), { paymentMethod: 'wallet', idempotencyKey: 'r-1' });
  await payConfigOrderWithWallet(user.id, order.id);
  const d = await deliverConfigOrder(cfgAdmin, user.id, order.id, 'vless://uuid@de.example.com:443#de');
  const rf1 = await refundConfigOrder(null, cfgAdmin, user.id, order.id);
  assert.equal(rf1.ok, true); assert.equal(rf1.method, 'wallet');
  assert.equal(await getBalance(user.id), 1000000, 'full refund once');
  assert.equal((await getConfigOrder(user.id, order.id)).status, 'refunded');
  assert.equal((await getConfigService(user.id, d.service.id)).status, 'revoked');
  assert.equal((await getConfigServer('srv-de')).activeCount, 0);
  const rf2 = await refundConfigOrder(null, cfgAdmin, user.id, order.id);
  assert.equal(rf2.ok, true); assert.equal(rf2.already, true);
  assert.equal(await getBalance(user.id), 1000000, 'second refund credits nothing');
  // Stars: the same charge id cannot pay two orders.
  const { order: s1 } = await createConfigOrder(user, cfgSel({ location: 'srv-nl' }), { paymentMethod: 'stars', idempotencyKey: 'r-2' });
  const m1 = await markConfigOrderPaid(user.id, s1.id, { method: 'stars', telegramPaymentChargeId: 'CHG-9' });
  assert.equal(m1.ok, true);
  const { order: s2 } = await createConfigOrder(user, cfgSel(), { paymentMethod: 'stars', idempotencyKey: 'r-3' });
  assert.deepEqual(await markConfigOrderPaid(user.id, s2.id, { method: 'stars', telegramPaymentChargeId: 'CHG-9' }), { ok: false, code: 'DUPLICATE_CHARGE' });
  const rfStars = await refundConfigOrder(api, cfgAdmin, user.id, s1.id);
  assert.equal(rfStars.ok, true); assert.equal(rfStars.method, 'stars');
  assert.ok(__test.apiCalls.some((c) => c.name === 'refundStarPayment'), 'stars refund hits Telegram');
  // A stars order whose charge id was never recorded is never refunded
  // to the wallet.
  const { order: s3 } = await createConfigOrder(user, cfgSel(), { paymentMethod: 'stars', idempotencyKey: 'r-4' });
  const stored = await kv.get(`cfg:user:${user.id}:orders:v1`);
  const rec = stored.find((o) => o.id === s3.id);
  rec.paymentMethod = 'stars'; rec.status = 'pending_fulfillment'; rec.paidAt = Date.now();
  await kv.set(`cfg:user:${user.id}:orders:v1`, stored);
  const before = await getBalance(user.id);
  const rf3 = await refundConfigOrder(api, cfgAdmin, user.id, s3.id);
  assert.equal(rf3.ok, false); assert.equal(rf3.code, 'STARS_CHARGE_MISSING');
  assert.equal(await getBalance(user.id), before, 'stars money never converts to wallet');
});

await test('config capacity + expiry: slot freed on order expiry, service expires', async () => {
  await seedConfigCatalog();
  const user = cfgUser(506);
  await creditWallet(user.id, 1000000, 'seed-cfg-506');
  const { order } = await createConfigOrder(user, cfgSel({ location: 'srv-nl' }), { paymentMethod: 'wallet', idempotencyKey: 'e-1' });
  assert.equal((await getConfigServer('srv-nl')).reservedCount, 1);
  const blocked = await createConfigOrder(user, cfgSel({ location: 'srv-nl' }), { paymentMethod: 'wallet', idempotencyKey: 'e-2' });
  assert.deepEqual(blocked, { ok: false, code: 'NO_CAPACITY' });
  const ex1 = await expireConfigOrdersForUser(user.id, Date.now() + 25 * 3600000);
  assert.deepEqual({ expired: ex1.expired, released: ex1.released }, { expired: 1, released: 1 });
  assert.equal((await getConfigServer('srv-nl')).reservedCount, 0);
  const ok2 = await createConfigOrder(user, cfgSel({ location: 'srv-nl' }), { paymentMethod: 'wallet', idempotencyKey: 'e-3' });
  assert.equal(ok2.ok, true);
  await payConfigOrderWithWallet(user.id, ok2.order.id);
  const d = await deliverConfigOrder(cfgAdmin, user.id, ok2.order.id, 'vless://uuid@nl.example.com:443#nl');
  assert.equal(d.ok, true);
  const ex2 = await expireConfigServicesForUser(user.id, Date.now() + 31 * 86400000);
  assert.equal(ex2.expired, 1);
  assert.equal((await getConfigService(user.id, d.service.id)).status, 'expired');
  assert.equal((await getConfigServer('srv-nl')).activeCount, 0);
  assert.deepEqual(await getPrivateConfig(user.id, d.service.id), { ok: false, code: 'NOT_ACTIVE' });
  const sweep = await configExpirySweep([user.id], Date.now() + 32 * 86400000);
  assert.equal(sweep.ok, true);
});

await test('config renewal: same plan/volume/location, extends service, no new link needed', async () => {
  await seedConfigCatalog();
  const user = cfgUser(507);
  await creditWallet(user.id, 2000000, 'seed-cfg-507');
  const { order } = await createConfigOrder(user, cfgSel(), { paymentMethod: 'wallet', idempotencyKey: 'n-1' });
  await payConfigOrderWithWallet(user.id, order.id);
  const d = await deliverConfigOrder(cfgAdmin, user.id, order.id, 'vless://uuid@de.example.com:443#de');
  const oldExpiry = d.service.expiresAt;
  const ren = await createConfigRenewalOrder(user, d.service.id, 60, { paymentMethod: 'wallet', idempotencyKey: 'n-2' });
  assert.equal(ren.ok, true);
  assert.equal(ren.order.selection.durationDays, 60);
  assert.equal(ren.order.selection.volumeGb, 10);
  assert.equal(ren.order.renewalOfServiceId, d.service.id);
  assert.equal(ren.order.selection.priceToman, 900000, 'renewal repriced from the rule');
  const renDup = await createConfigRenewalOrder(user, d.service.id, 60, { paymentMethod: 'wallet', idempotencyKey: 'n-2' });
  assert.equal(renDup.duplicate, true); assert.equal(renDup.order.id, ren.order.id);
  await payConfigOrderWithWallet(user.id, ren.order.id);
  const rd = await deliverConfigOrder(cfgAdmin, user.id, ren.order.id, null);
  assert.equal(rd.ok, true); assert.equal(rd.renewed, true);
  assert.equal(rd.service.id, d.service.id);
  assert.equal(rd.service.renewalCount, 1);
  assert.equal(rd.service.volumeGbRemaining, 20, 'renewal adds its volume');
  assert.ok(rd.service.expiresAt > oldExpiry + 59 * 86400000, 'expiry extended by 60 days');
  const priv = await getPrivateConfig(user.id, d.service.id);
  assert.equal(priv.configLink, 'vless://uuid@de.example.com:443#de', 'same link keeps working');
});

await test('config store KV failure fails closed, never a fake success', async () => {
  await seedConfigCatalog();
  __test.failKvGet = true;
  const cat = await getConfigCatalog();
  assert.deepEqual(cat.plans, [], 'catalog read fails soft to empty');
  assert.equal(cat.salesEnabled, false);
  const r = await createConfigOrder(cfgUser(508), cfgSel(), { paymentMethod: 'wallet' });
  assert.equal(r.ok, false);
  __test.failKvGet = false;
  __test.failKvSet = true;
  assert.equal((await upsertConfigServer(cfgAdmin, { id: 'srv-f', name: 'F', country: 'US', countryFa: 'آمریکا', protocols: ['vless'], status: 'online', capacity: 1, published: true })).code, 'STORE_ERROR');
  __test.failKvSet = false;
});

await test('config reconcile: counters rebuilt from indexes after desync', async () => {
  await seedConfigCatalog();
  const user = cfgUser(509);
  await creditWallet(user.id, 1000000, 'seed-cfg-509');
  const { order } = await createConfigOrder(user, cfgSel(), { paymentMethod: 'wallet', idempotencyKey: 'c-1' });
  await payConfigOrderWithWallet(user.id, order.id);
  await deliverConfigOrder(cfgAdmin, user.id, order.id, 'vless://uuid@de.example.com:443#de');
  // Corrupt the counters directly in KV.
  const servers = await kv.get('cfg:servers:v1');
  const srv = servers.find((s) => s.id === 'srv-de');
  srv.reservedCount = 99; srv.activeCount = 99;
  await kv.set('cfg:servers:v1', servers);
  assert.deepEqual(await reconcileConfigServerCapacity(999, 'srv-de'), { ok: false, code: 'FORBIDDEN' });
  const rec = await reconcileConfigServerCapacity(cfgAdmin, 'srv-de');
  assert.equal(rec.ok, true); assert.equal(rec.reserved, 0); assert.equal(rec.active, 1);
  assert.equal((await getConfigServer('srv-de')).reservedCount, 0);
  assert.equal((await getConfigServer('srv-de')).activeCount, 1);
});


// ---- Config store Telegram UI (Phase 3) ----
const cfgTap = (uid, data, chatType) => callbackHandler({ id: 'cb1', data, from: { id: uid, first_name: 'M' }, message: { chat: { id: uid, ...(chatType ? { type: chatType } : {}) }, message_id: 1 } });
const cfgEditText = (uid) => __test.apiCalls.filter((c) => c.name === 'editMessageText' && c.payload.chat_id === uid).at(-1)?.payload?.text ?? '';
const cfgEditBtns = (uid) => __test.apiCalls.filter((c) => c.name === 'editMessageText' && c.payload.chat_id === uid).at(-1)?.payload?.reply_markup?.inline_keyboard?.flat() ?? [];
const cfgMedia = (uid) => __test.apiCalls.filter((c) => c.name === 'editMessageMedia' && c.payload.chat_id === uid).at(-1)?.payload ?? {};
const cfgSends = (uid) => __test.apiCalls.filter((c) => c.name === 'sendMessage' && c.payload.chat_id === uid);
async function cfgDeliveredService(uid, balance = 2000000) {
  await seedConfigCatalog();
  await creditWallet(uid, balance, 'seed-cfg-ui');
  const r = await createConfigOrder(cfgUser(uid), cfgSel(), {});
  assert.ok(r.ok, r.code);
  assert.ok((await payConfigOrderWithWallet(uid, r.order.id)).ok);
  assert.ok((await deliverConfigOrder(cfgAdmin, uid, r.order.id, 'vless://uuid@de.example.com:443?security=tls#de')).ok);
  return { order: r.order, service: (await listConfigServices(uid))[0] };
}

await test('config UI: store -> plan -> duration -> volume -> location -> summary -> confirm -> wallet pay', async () => {
  await seedConfigCatalog();
  const uid = 601;
  await creditWallet(uid, 1000000, 'seed-cfg-601');
  await cfgTap(uid, 'vpn:store');
  const m = cfgMedia(uid);
  assert.match(m?.media?.caption ?? '', /فروشگاه کانفیگ/);
  assert.ok(m?.reply_markup?.inline_keyboard?.flat().some((b) => b.callback_data === 'vpn:store:plan:plan-eco'), 'plan button on store intro');
  // Selection taps create no order and send no new message.
  await cfgTap(uid, 'vpn:store:plan:plan-eco');
  let btns = cfgEditBtns(uid);
  assert.ok(btns.some((b) => b.text === '✓ ۱ ماه ⭐' && b.callback_data === 'vpn:store:duration:plan-eco:30'), 'selected duration marked, popular starred');
  assert.ok(btns.some((b) => b.text.includes('۱۰ گیگابایت (۱ ماه) — از 450,000 تومان')), 'volume button shows the cheapest live price with از');
  assert.ok(btns.some((b) => b.text.includes('۲۰ گیگابایت (۱ ماه) — 900,000 تومان')), 'exact price when only one rule prices it');
  assert.ok(!btns.some((b) => String(b.callback_data ?? '').startsWith('vpn:store:summary:')), 'no location before a volume is picked');
  assert.equal((await listConfigOrders(uid)).length, 0, 'no order during selection');
  // Duration change re-prices volumes: 60d has only 10GB live.
  await cfgTap(uid, 'vpn:store:duration:plan-eco:60');
  btns = cfgEditBtns(uid);
  assert.ok(btns.some((b) => b.text.includes('۱۰ گیگابایت (۲ ماه) — 900,000 تومان')));
  assert.ok(!btns.some((b) => b.text.includes('۲۰ گیگابایت')), 'unpriced volume disappears on duration change');
  await cfgTap(uid, 'vpn:store:duration:plan-eco:30');
  await cfgTap(uid, 'vpn:store:volume:plan-eco:30:10');
  btns = cfgEditBtns(uid);
  assert.ok(btns.some((b) => b.callback_data === 'vpn:store:summary:plan-eco:30:10:srv-de' && b.text.includes('🇩🇪 آلمان — 450,000 تومان')), 'location-specific price');
  assert.ok(btns.some((b) => b.callback_data === 'vpn:store:summary:plan-eco:30:10:srv-nl' && b.text.includes('🇳🇱 هلند — 500,000 تومان')), 'generic price for other locations');
  assert.ok(!btns.some((b) => String(b.callback_data ?? '').includes('srv-off')), 'offline server never offered');
  await cfgTap(uid, 'vpn:store:summary:plan-eco:30:10:srv-de');
  assert.match(cfgEditText(uid), /خلاصه سفارش کانفیگ/);
  assert.match(cfgEditText(uid), /مبلغ نهایی: 450,000 تومان/);
  assert.match(cfgEditText(uid), /قیمت اصلی: 500,000 تومان/);
  btns = cfgEditBtns(uid);
  assert.ok(btns.some((b) => b.callback_data === 'vpn:store:confirm:plan-eco:30:10:srv-de'), 'confirm button');
  assert.ok(btns.some((b) => b.callback_data === 'vpn:store:plan:plan-eco:30:10'), 'change restores the selection');
  // Double-tap confirm: same order, no duplicate.
  await cfgTap(uid, 'vpn:store:confirm:plan-eco:30:10:srv-de');
  await cfgTap(uid, 'vpn:store:confirm:plan-eco:30:10:srv-de');
  const orders = await listConfigOrders(uid);
  assert.equal(orders.length, 1, 'one order after double-tap confirm');
  const order = orders[0];
  assert.equal(order.status, 'pending_payment');
  assert.equal(order.selection.priceToman, 450000);
  assert.match(cfgEditText(uid), /فاکتور سفارش کانفیگ/);
  assert.match(cfgEditText(uid), new RegExp(order.id));
  btns = cfgEditBtns(uid);
  assert.ok(btns.some((b) => b.callback_data === `vpn:pay:wallet:${order.id}`), 'wallet button');
  assert.ok(btns.some((b) => b.callback_data === `vpn:pay:stars:${order.id}` && b.text.includes('90 ⭐')), 'stars button with computed amount');
  assert.ok(btns.some((b) => b.callback_data === `vpn:pay:manual:${order.id}`), 'manual button');
  assert.ok(!btns.some((b) => String(b.callback_data ?? '').includes('card')), 'no card payment button');
  assert.match(cfgEditText(uid), /پرداخت کارتی فعلاً فعال نیست/, 'card-off note');
  // Wallet pay debits once; the order is now awaiting manual delivery.
  await cfgTap(uid, `vpn:pay:wallet:${order.id}`);
  assert.match(cfgEditText(uid), /پرداخت انجام شد/);
  assert.equal((await getConfigOrder(uid, order.id)).status, 'pending_fulfillment');
  assert.equal((await getWallet(uid)).balance, 550000, 'wallet debited once');
  // No QR / copy-link / cancel-order buttons anywhere in the flow.
  const allBtnTexts = __test.apiCalls.filter((c) => (c.name === 'editMessageText' || c.name === 'editMessageMedia') && c.payload.chat_id === uid)
    .flatMap((c) => (c.payload.reply_markup?.inline_keyboard ?? c.payload.media?.reply_markup?.inline_keyboard ?? []).flat().map((b) => b.text ?? ''));
  assert.ok(!allBtnTexts.some((t) => /QR|کیوآر|کپی لینک|لغو سفارش/.test(t)), 'only implemented buttons are shown');
});

await test('config UI: forged callbacks are fail-closed (NOT_PRICED, LOCATION_INVALID, PLAN_NOT_FOUND)', async () => {
  await seedConfigCatalog();
  const uid = 602;
  await cfgTap(uid, 'vpn:store:summary:plan-eco:60:20:srv-de');
  assert.match(cfgEditText(uid), /برای این ترکیب هنوز قیمتی ثبت نشده/);
  await cfgTap(uid, 'vpn:store:summary:plan-eco:30:10:srv-xx');
  assert.match(cfgEditText(uid), /این لوکیشن برای این پلن مجاز نیست/);
  await cfgTap(uid, 'vpn:store:plan:plan-xx');
  assert.match(cfgEditText(uid), /این پلن پیدا نشد/);
  assert.equal((await listConfigOrders(uid)).length, 0, 'forged callbacks create no order');
});

await test('config UI: my services list, detail, get-config sends the link privately', async () => {
  const uid = 603;
  const { order, service } = await cfgDeliveredService(uid);
  await cfgTap(uid, 'vpn:my-services');
  assert.match(cfgEditText(uid), /کانفیگ‌های من/);
  assert.match(cfgEditText(uid), /پلن اقتصادی/);
  assert.match(cfgEditText(uid), /🇩🇪 آلمان/);
  assert.match(cfgEditText(uid), /✅ فعال/);
  await cfgTap(uid, `vpn:service:${service.id}`);
  assert.match(cfgEditText(uid), /پروتکل: vless/);
  assert.match(cfgEditText(uid), /حجم اولیه: ۱۰ گیگابایت/);
  assert.match(cfgEditText(uid), /مدت: ۱ ماه/);
  assert.match(cfgEditText(uid), /وضعیت: ✅ فعال/);
  assert.doesNotMatch(cfgEditText(uid), /vless:\/\//, 'detail never shows the link');
  const btns = cfgEditBtns(uid);
  assert.ok(btns.some((b) => b.callback_data === `vpn:config:get:${service.id}`), 'get-config button');
  assert.ok(btns.some((b) => b.callback_data === `vpn:renew:${service.id}`), 'renew button');
  assert.ok(btns.some((b) => b.callback_data === `vpn:order:${order.id}`), 'order-details button');
  // The link arrives as a NEW private message, copyable in a code block.
  await cfgTap(uid, `vpn:config:get:${service.id}`);
  const linkMsg = cfgSends(uid).at(-1)?.payload;
  assert.match(linkMsg?.text ?? '', /vless:\/\/uuid@de\.example\.com:443/);
  assert.match(linkMsg?.text ?? '', /<code>/);
  assert.match(cfgEditText(uid), /لینک کانفیگ در پیام جداگانه فرستاده شد/);
  assert.ok(!__test.apiCalls.some((c) => c.payload.chat_id === ADMIN_CHAT_ID && /vless:\/\//.test(c.payload.text ?? '')), 'link never reaches the admin channel');
  // Group chat: the link is refused outright.
  await cfgTap(uid, `vpn:config:get:${service.id}`, 'group');
  assert.match(cfgEditText(uid), /فقط در چت خصوصی/);
  // A revoked service gives no link.
  assert.ok((await revokeConfigService(cfgAdmin, uid, service.id)).ok);
  await cfgTap(uid, `vpn:config:get:${service.id}`);
  assert.match(cfgEditText(uid), /این سرویس فعال نیست/);
  assert.equal(cfgSends(uid).filter((c) => /vless:\/\//.test(c.payload.text ?? '')).length, 1, 'revoked service sends no second link');
});

await test('config UI: other users cannot open, view or fetch someone else’s service or order', async () => {
  const uid = 604;
  const { order, service } = await cfgDeliveredService(uid);
  const other = 699;
  for (const data of [`vpn:service:${service.id}`, `vpn:config:get:${service.id}`, `vpn:order:${order.id}`]) {
    await cfgTap(other, data);
    assert.match(cfgEditText(other), /موردی پیدا نشد/, `${data} is generic-not-found for a stranger`);
  }
  assert.ok(!__test.apiCalls.some((c) => /vless:\/\//.test(JSON.stringify(c.payload ?? {}))), 'no link leaks to the stranger anywhere');
  // Order details work for the owner.
  await cfgTap(uid, `vpn:order:${order.id}`);
  assert.match(cfgEditText(uid), /جزئیات سفارش کانفیگ/);
  assert.match(cfgEditText(uid), new RegExp(order.id));
});

await test('config UI: renewal picker prices from the rule, confirm creates a renewal order', async () => {
  const uid = 605;
  const { service } = await cfgDeliveredService(uid);
  await cfgTap(uid, `vpn:renew:${service.id}`);
  assert.match(cfgEditText(uid), /تمدید کانفیگ/);
  const btns = cfgEditBtns(uid);
  assert.ok(btns.some((b) => b.callback_data === `vpn:renew:confirm:${service.id}:30` && b.text.includes('450,000 تومان')), '30d renewal at the location rule price');
  assert.ok(btns.some((b) => b.callback_data === `vpn:renew:confirm:${service.id}:60` && b.text.includes('900,000 تومان')), '60d renewal at the generic rule price');
  await cfgTap(uid, `vpn:renew:confirm:${service.id}:60`);
  assert.match(cfgEditText(uid), /فاکتور تمدید کانفیگ/);
  const orders = await listConfigOrders(uid);
  const renewal = orders.find((o) => o.renewalOfServiceId === service.id);
  assert.ok(renewal, 'renewal order created');
  assert.equal(renewal.selection.priceToman, 900000);
  assert.equal(renewal.status, 'pending_payment');
  await cfgTap(uid, `vpn:pay:wallet:${renewal.id}`);
  assert.equal((await getConfigOrder(uid, renewal.id)).status, 'pending_fulfillment');
});

await test('config UI: Stars invoice, pre-checkout, successful payment, duplicate guard', async () => {
  await seedConfigCatalog();
  const uid = 606;
  const r = await createConfigOrder(cfgUser(uid), cfgSel(), {});
  assert.ok(r.ok, r.code);
  const order = r.order;
  await cfgTap(uid, `vpn:pay:stars:${order.id}`);
  assert.match(cfgEditText(uid), /90 Stars/);
  await cfgTap(uid, `vpn:stars:pay:${order.id}`);
  const inv = __test.apiCalls.filter((c) => c.name === 'sendInvoice').at(-1)?.payload;
  assert.equal(inv?.payload, order.id, 'invoice payload is the order id');
  assert.equal(inv?.currency, 'XTR');
  assert.equal(inv?.prices?.[0]?.amount, 90, '450,000 / 5,000 = 90 stars');
  await preCheckoutHandler({ id: 'q1', from: { id: uid }, invoice_payload: order.id, currency: 'XTR', total_amount: 90 });
  assert.equal(__test.apiCalls.filter((c) => c.name === 'answerPreCheckoutQuery').at(-1).payload.ok, true, 'exact amount accepted');
  await preCheckoutHandler({ id: 'q2', from: { id: uid }, invoice_payload: order.id, currency: 'XTR', total_amount: 89 });
  assert.equal(__test.apiCalls.filter((c) => c.name === 'answerPreCheckoutQuery').at(-1).payload.ok, false, 'wrong amount rejected');
  await messageHandler({ chat: { id: uid, type: 'private' }, from: { id: uid }, successful_payment: { invoice_payload: order.id, currency: 'XTR', total_amount: 90, telegram_payment_charge_id: 'ch-cfg1' } });
  assert.equal((await getConfigOrder(uid, order.id)).status, 'pending_fulfillment');
  assert.equal((await getConfigOrder(uid, order.id)).paymentMethod, 'stars');
  assert.ok(cfgSends(ADMIN_CHAT_ID).some((c) => /پرداخت موفق استارز \(کانفیگ\)/.test(c.payload.text)), 'admin notified once');
  // A second successful_payment with a different charge id is a duplicate:
  // the order is not re-marked and the admin is warned, not re-notified.
  await messageHandler({ chat: { id: uid, type: 'private' }, from: { id: uid }, successful_payment: { invoice_payload: order.id, currency: 'XTR', total_amount: 90, telegram_payment_charge_id: 'ch-cfg2' } });
  assert.equal((await getConfigOrder(uid, order.id)).telegramPaymentChargeId, 'ch-cfg1', 'original charge id kept');
  assert.ok(cfgSends(ADMIN_CHAT_ID).some((c) => /پرداخت تکراری سفارش کانفیگ/.test(c.payload.text)), 'admin warned about the duplicate');
});

await test('config UI: manual pay notifies admin, /paid confirms and notifies the customer', async () => {
  await seedConfigCatalog();
  const uid = 607;
  const r = await createConfigOrder(cfgUser(uid), cfgSel(), {});
  assert.ok(r.ok, r.code);
  const order = r.order;
  await cfgTap(uid, `vpn:pay:manual:${order.id}`);
  assert.match(cfgEditText(uid), /پرداخت دستی/);
  assert.match(cfgEditText(uid), new RegExp(order.id));
  assert.match(cfgEditText(uid), /@prmpli/);
  const adminMsg = cfgSends(ADMIN_CHAT_ID).find((c) => c.payload.text.includes(order.id));
  assert.ok(adminMsg, 'admin notified about the manual payment');
  assert.match(adminMsg.payload.text, new RegExp(`/paid ${order.id}`));
  assert.doesNotMatch(adminMsg.payload.text, /vless:\/\//, 'admin notice carries no config link');
  await messageHandler({ chat: { id: ADMIN_CHAT_ID, type: 'private' }, from: { id: ADMIN_CHAT_ID }, text: `/paid ${order.id} ${uid}` });
  assert.equal((await getConfigOrder(uid, order.id)).status, 'pending_fulfillment');
  assert.ok(cfgSends(uid).some((c) => /پرداختت تأیید شد/.test(c.payload.text)), 'customer notified');
});

await test('config UI: store and my services stay separate when sales are off; profile links to my services', async () => {
  const uid = 608;
  const { service } = await cfgDeliveredService(uid);
  await setConfigFlags(cfgAdmin, { configSales: false });
  await cfgTap(uid, 'vpn:store');
  assert.match(cfgMedia(uid)?.media?.caption ?? '', /متوقف است/, 'store intro shows the pause');
  await cfgTap(uid, 'vpn:store:plan:plan-eco');
  // A sales-off plan view falls back to the store intro: a photo view.
  assert.match(cfgMedia(uid)?.media?.caption ?? '', /متوقف است/, 'deep-linked plan view also refuses while sales are off');
  await cfgTap(uid, 'vpn:my-services');
  assert.match(cfgEditText(uid), /پلن اقتصادی/, 'my services still work while sales are off');
  assert.equal((await listConfigOrders(uid)).length, 1, 'repeated store taps create no new orders');
  const prof = profileView({ id: uid }, 'fa', {}).reply_markup.inline_keyboard.flat().map((b) => b.callback_data);
  assert.ok(prof.includes('vpn:my-services'), 'profile links to My configs');
});

// ---- Config admin panel (Phase 4) ----
const admMsg = (uid, text) => messageHandler({ chat: { id: uid, type: 'private' }, from: { id: uid }, text });
const admSendText = (uid) => cfgSends(uid).at(-1)?.payload?.text ?? '';

await test('config admin: non-admin is rejected on every admin action; admin opens the dashboard; /admin links to it', async () => {
  await seedConfigCatalog();
  await cfgTap(999, 'admin:vpn:dashboard');
  assert.match(cfgEditText(999), /فقط ادمین/);
  await cfgTap(999, 'admin:vpn:plans');
  assert.match(cfgEditText(999), /فقط ادمین/);
  await cfgTap(999, 'admin:vpn:order:approve:CG-FAKE');
  assert.match(cfgEditText(999), /فقط ادمین/);
  await cfgTap(999, 'admin:vpn:service:revoke:CS-FAKE');
  assert.match(cfgEditText(999), /فقط ادمین/);
  assert.equal((await getConfigPlans()).length, 1);
  assert.equal((await getConfigFlags()).configSales, true);
  await cfgTap(cfgAdmin, 'admin:vpn:dashboard');
  assert.match(cfgEditText(cfgAdmin), /مدیریت کانفیگ/);
  assert.match(cfgEditText(cfgAdmin), /درآمد کل کانفیگ/);
  assert.ok(cfgEditBtns(cfgAdmin).some((b) => b.callback_data === 'admin:vpn:plans'));
  assert.ok(cfgEditBtns(cfgAdmin).some((b) => b.callback_data === 'admin:vpn:servers'));
  assert.ok(cfgEditBtns(cfgAdmin).some((b) => b.callback_data === 'admin:vpn:orders'));
  assert.ok(cfgEditBtns(cfgAdmin).some((b) => b.callback_data === 'admin:vpn:services'));
  await messageHandler({ chat: { id: cfgAdmin, type: 'private' }, from: { id: cfgAdmin }, text: '/admin' });
  const last = cfgSends(cfgAdmin).at(-1)?.payload ?? {};
  assert.match(last.text, /مدیریت کانفیگ/);
  assert.ok((last.reply_markup?.inline_keyboard ?? []).flat().some((b) => b.callback_data === 'admin:vpn:dashboard'));
});

await test('config admin: dashboard stats are separate from the shop (pending, revenue, today, unpriced)', async () => {
  await seedConfigCatalog();
  const user = cfgUser(701);
  await creditWallet(user.id, 2000000, 'seed-cfg-701');
  const paid = await createConfigOrder(user, cfgSel(), { paymentMethod: 'wallet' });
  assert.ok(paid.ok, paid.code);
  assert.ok((await payConfigOrderWithWallet(user.id, paid.order.id)).ok);
  const unpaid = await createConfigOrder(user, cfgSel(), { paymentMethod: 'manual' });
  assert.ok(unpaid.ok, unpaid.code);
  await cfgTap(cfgAdmin, 'admin:vpn:dashboard');
  const text = cfgEditText(cfgAdmin);
  assert.match(text, /۱ در انتظار پرداخت/);
  assert.match(text, /۱ در انتظار تحویل/);
  assert.match(text, /امروز ۲/);
  assert.match(text, /درآمد کل کانفیگ: 450,000 تومان/);
  assert.match(text, /ترکیب‌های فعال بدون قیمت: ۱/);
  const stats = await getConfigAdminStats();
  assert.equal(stats.ordersPendingPayment, 1);
  assert.equal(stats.ordersPendingDelivery, 1);
  assert.equal(stats.ordersToday, 2);
  assert.equal(stats.revenueTotalToman, 450000);
  assert.equal(stats.unpricedCombinations, 1);
});

await test('config admin: plan create/edit/toggle/archive/move; disabling preserves historical orders', async () => {
  const { order, service } = await cfgDeliveredService(702);
  await cfgTap(cfgAdmin, 'admin:vpn:plan:new');
  assert.match(cfgEditText(cfgAdmin), /پلن جدید/);
  await admMsg(cfgAdmin, 'پلن ویژه | Special | 👑 | 3');
  assert.match(admSendText(cfgAdmin), /پلن ویژه/);
  assert.equal((await getConfigPlan('special')).maxDevices, 3);
  await cfgTap(cfgAdmin, 'admin:vpn:plan:toggle:special');
  assert.match(cfgEditText(cfgAdmin), /غیرفعال/);
  assert.equal((await validateConfigSelection({ planId: 'special', durationDays: 30, volumeGb: 10, location: 'srv-de' })).code, 'PLAN_UNAVAILABLE');
  await cfgTap(cfgAdmin, 'admin:vpn:plan:toggle:special');
  assert.match(cfgEditText(cfgAdmin), /فعال/);
  await cfgTap(cfgAdmin, 'admin:vpn:plan:archive:special');
  assert.match(cfgEditText(cfgAdmin), /آرشیو/);
  assert.equal((await getConfigCatalog()).plans.some((p) => p.id === 'special'), false);
  await cfgTap(cfgAdmin, 'admin:vpn:plan:unarchive:special');
  assert.match(cfgEditText(cfgAdmin), /فعال/);
  await cfgTap(cfgAdmin, 'admin:vpn:plan:down:special');
  assert.deepEqual((await getConfigPlans()).map((p) => p.id), ['plan-eco', 'special']);
  await cfgTap(cfgAdmin, 'admin:vpn:plan:up:plan-eco');
  assert.match(cfgEditText(cfgAdmin), /اول یا آخر/);
  // Disabling plan-eco must not touch the delivered order or service.
  await cfgTap(cfgAdmin, 'admin:vpn:plan:toggle:plan-eco');
  assert.match(cfgEditText(cfgAdmin), /غیرفعال/);
  assert.equal((await getConfigOrderAdmin(cfgAdmin, order.id)).order.status, 'active');
  assert.equal((await getConfigService(702, service.id)).status, 'active');
  assert.ok((await getPrivateConfig(702, service.id)).ok);
});

await test('config admin: price grid shows unbuyable cells; edit sets a price; 0 deletes the rule; bad input rejected', async () => {
  await seedConfigCatalog();
  await cfgTap(cfgAdmin, 'admin:vpn:prices:plan-eco');
  assert.match(cfgEditText(cfgAdmin), /۱۰ گیگابایت/);
  assert.match(cfgEditText(cfgAdmin), /500,000 تومان/);
  assert.match(cfgEditText(cfgAdmin), /— غیرقابل خرید/);
  await cfgTap(cfgAdmin, 'admin:vpn:prices:edit:plan-eco:20:60');
  assert.match(cfgEditText(cfgAdmin), /۲۰ گیگابایت/);
  await admMsg(cfgAdmin, '750000');
  assert.match(admSendText(cfgAdmin), /750,000 تومان/);
  assert.equal((await findPricingRule(await getPricingRules(), 'plan-eco', 20, 60, null)).priceToman, 750000);
  await cfgTap(cfgAdmin, 'admin:vpn:prices:edit:plan-eco:20:60');
  await admMsg(cfgAdmin, '0');
  assert.match(admSendText(cfgAdmin), /— غیرقابل خرید/);
  assert.equal(await findPricingRule(await getPricingRules(), 'plan-eco', 20, 60, null), null);
  await cfgTap(cfgAdmin, 'admin:vpn:prices:edit:plan-eco:20:60');
  await admMsg(cfgAdmin, 'abc');
  assert.match(admSendText(cfgAdmin), /قیمت باید عددی/);
});

await test('config admin: server create/edit/toggle/maintenance/archive/reconcile; no fake health shown', async () => {
  await seedConfigCatalog();
  await cfgTap(cfgAdmin, 'admin:vpn:server:new');
  assert.match(cfgEditText(cfgAdmin), /سرور جدید/);
  await admMsg(cfgAdmin, 'Turkey 1 | TR | ترکیه | استانبول | 50 | vless,trojan');
  assert.match(admSendText(cfgAdmin), /ترکیه/);
  assert.equal((await getConfigServer('turkey-1')).city, 'استانبول');
  assert.match(admSendText(cfgAdmin), /vless/);
  assert.match(admSendText(cfgAdmin), /هیچ پینگ یا سرعتی نمایش داده نمی‌شود/);
  assert.doesNotMatch(admSendText(cfgAdmin), /پینگ: |سرعت: |آپتایم: |ms\b|Mbps/);
  await cfgTap(cfgAdmin, 'admin:vpn:server:toggle:turkey-1');
  assert.match(cfgEditText(cfgAdmin), /آفلاین/);
  assert.equal((await getConfigCatalog()).servers.some((s) => s.id === 'turkey-1'), false);
  await cfgTap(cfgAdmin, 'admin:vpn:server:maint:turkey-1');
  assert.match(cfgEditText(cfgAdmin), /تعمیرات/);
  await cfgTap(cfgAdmin, 'admin:vpn:server:edit:city:turkey-1');
  await admMsg(cfgAdmin, 'آنکارا');
  assert.match(admSendText(cfgAdmin), /آنکارا/);
  await cfgTap(cfgAdmin, 'admin:vpn:server:edit:capacity:turkey-1');
  await admMsg(cfgAdmin, '75');
  assert.equal((await getConfigServer('turkey-1')).capacity, 75);
  await cfgTap(cfgAdmin, 'admin:vpn:server:edit:note:turkey-1');
  await admMsg(cfgAdmin, 'سرور تست');
  assert.match(admSendText(cfgAdmin), /سرور تست/);
  await cfgTap(cfgAdmin, 'admin:vpn:server:archive:turkey-1');
  assert.match(cfgEditText(cfgAdmin), /آرشیو/);
  const servers = await kv.get('cfg:servers:v1');
  const srv = servers.find((s) => s.id === 'srv-de');
  srv.reservedCount = 99; srv.activeCount = 99;
  await kv.set('cfg:servers:v1', servers);
  await cfgTap(cfgAdmin, 'admin:vpn:server:reconcile:srv-de');
  assert.match(cfgEditText(cfgAdmin), /۲ آزاد/);
  assert.equal((await getConfigServer('srv-de')).reservedCount, 0);
});

await test('config admin: orders list; manual payment approve/reject/cancel; slots released', async () => {
  await seedConfigCatalog();
  const user = cfgUser(703);
  await creditWallet(user.id, 2000000, 'seed-cfg-703');
  const manual = await createConfigOrder(user, cfgSel(), { paymentMethod: 'manual' });
  assert.ok(manual.ok, manual.code);
  await cfgTap(cfgAdmin, 'admin:vpn:orders:pending_payment');
  assert.match(cfgEditText(cfgAdmin), new RegExp(manual.order.id));
  await cfgTap(cfgAdmin, `admin:vpn:order:approve:${manual.order.id}`);
  assert.match(cfgEditText(cfgAdmin), /در انتظار تحویل/);
  assert.equal(cfgSends(user.id).filter((c) => c.payload.text.includes('پرداختت تأیید شد')).length, 1);
  await cfgTap(cfgAdmin, `admin:vpn:order:approve:${manual.order.id}`);
  assert.equal(cfgSends(user.id).filter((c) => c.payload.text.includes('پرداختت تأیید شد')).length, 1);
  await cfgTap(cfgAdmin, `admin:vpn:order:reject:${manual.order.id}`);
  assert.match(cfgEditText(cfgAdmin), /رد شد/);
  assert.equal((await getConfigServer('srv-de')).reservedCount, 0);
  const c1 = await createConfigOrder(user, cfgSel(), { paymentMethod: 'manual' });
  assert.ok(c1.ok, c1.code);
  await cfgTap(cfgAdmin, `admin:vpn:order:cancel:${c1.order.id}`);
  assert.match(cfgEditText(cfgAdmin), /لغوشده/);
  assert.equal((await getConfigServer('srv-de')).reservedCount, 0);
  const c2 = await createConfigOrder(user, cfgSel(), { paymentMethod: 'manual' });
  assert.ok(c2.ok, c2.code);
  await cfgTap(cfgAdmin, `admin:vpn:order:reject:${c2.order.id}`);
  assert.match(cfgEditText(cfgAdmin), /قابل رد نیست/);
  const walletOrder = await createConfigOrder(user, cfgSel(), { paymentMethod: 'wallet' });
  assert.ok(walletOrder.ok, walletOrder.code);
  assert.ok((await payConfigOrderWithWallet(user.id, walletOrder.order.id)).ok);
  await cfgTap(cfgAdmin, `admin:vpn:order:cancel:${walletOrder.order.id}`);
  assert.match(cfgEditText(cfgAdmin), /قابل لغو نیست/);
  assert.equal((await rejectConfigOrder(999, user.id, c2.order.id, 'x')).code, 'FORBIDDEN');
  assert.equal((await cancelConfigOrder(999, user.id, c2.order.id, 'x')).code, 'FORBIDDEN');
});

await test('config admin: manual delivery from the panel; repeat delivery returns the same service; no secret in admin views', async () => {
  await seedConfigCatalog();
  const user = cfgUser(704);
  await creditWallet(user.id, 2000000, 'seed-cfg-704');
  const r = await createConfigOrder(user, cfgSel(), { paymentMethod: 'wallet' });
  assert.ok(r.ok, r.code);
  assert.ok((await payConfigOrderWithWallet(user.id, r.order.id)).ok);
  await cfgTap(cfgAdmin, `admin:vpn:deliver:${r.order.id}`);
  assert.match(cfgEditText(cfgAdmin), /لینک واقعی کانفیگ/);
  await admMsg(cfgAdmin, 'vless://uuid@de.example.com:443?security=tls#de');
  assert.match(admSendText(cfgAdmin), /فعال/);
  const services = await listConfigServices(user.id);
  assert.equal(services.length, 1);
  const service = services[0];
  assert.doesNotMatch(admSendText(cfgAdmin), /vless:\/\//);
  assert.equal(cfgSends(user.id).filter((c) => c.payload.text.includes('vless://')).length, 0);
  const queued = await listNotificationQueue();
  assert.ok(queued.some((q) => q.chatId === user.id && q.text.includes('کانفیگت آماده‌ست')));
  assert.ok(queued.every((q) => !q.text.includes('vless://')));
  // Repeat delivery: same service, no duplicate.
  await cfgTap(cfgAdmin, `admin:vpn:deliver:${r.order.id}`);
  await admMsg(cfgAdmin, 'vless://uuid@de.example.com:443?security=tls#de');
  assert.equal((await listConfigServices(user.id)).length, 1);
  assert.equal((await listConfigServices(user.id))[0].id, service.id);
  // Bad link: rejected, order stays pending_fulfillment.
  const r2 = await createConfigOrder(user, cfgSel({ location: 'srv-nl' }), { paymentMethod: 'wallet' });
  assert.ok(r2.ok, r2.code);
  assert.ok((await payConfigOrderWithWallet(user.id, r2.order.id)).ok);
  await cfgTap(cfgAdmin, `admin:vpn:deliver:${r2.order.id}`);
  await admMsg(cfgAdmin, 'https://example.com/x');
  assert.match(admSendText(cfgAdmin), /فرمت لینک کانفیگ نامعتبر است/);
  assert.equal((await getConfigOrderAdmin(cfgAdmin, r2.order.id)).order.status, 'pending_fulfillment');
  // Secret-leak sweep across every admin view.
  const views = [];
  await cfgTap(cfgAdmin, 'admin:vpn:dashboard'); views.push(cfgEditText(cfgAdmin));
  await cfgTap(cfgAdmin, 'admin:vpn:plans'); views.push(cfgEditText(cfgAdmin));
  await cfgTap(cfgAdmin, 'admin:vpn:servers'); views.push(cfgEditText(cfgAdmin));
  await cfgTap(cfgAdmin, 'admin:vpn:orders'); views.push(cfgEditText(cfgAdmin));
  await cfgTap(cfgAdmin, `admin:vpn:order:${r.order.id}`); views.push(cfgEditText(cfgAdmin));
  await cfgTap(cfgAdmin, 'admin:vpn:services'); views.push(cfgEditText(cfgAdmin));
  await cfgTap(cfgAdmin, `admin:vpn:service:${service.id}`); views.push(cfgEditText(cfgAdmin));
  await cfgTap(cfgAdmin, `admin:vpn:history:order:${r.order.id}`); views.push(cfgEditText(cfgAdmin));
  await cfgTap(cfgAdmin, `admin:vpn:history:service:${service.id}`); views.push(cfgEditText(cfgAdmin));
  for (const v of views) assert.doesNotMatch(v, /vless:\/\//);
  assert.equal((await getConfigServiceAdmin(cfgAdmin, user.id, service.id)).service.configLink, undefined);
});

await test('config admin: service revoke/restore; expired or full server blocks restore; history without secrets', async () => {
  const { order, service } = await cfgDeliveredService(705);
  await cfgTap(cfgAdmin, `admin:vpn:service:${service.id}`);
  assert.match(cfgEditText(cfgAdmin), /فعال/);
  assert.doesNotMatch(cfgEditText(cfgAdmin), /vless:\/\//);
  await cfgTap(cfgAdmin, `admin:vpn:service:revoke:${service.id}`);
  assert.match(cfgEditText(cfgAdmin), /لغوشده/);
  assert.equal((await getPrivateConfig(705, service.id)).code, 'NOT_ACTIVE');
  await cfgTap(cfgAdmin, `admin:vpn:service:restore:${service.id}`);
  assert.match(cfgEditText(cfgAdmin), /فعال/);
  assert.ok((await getPrivateConfig(705, service.id)).ok);
  await cfgTap(cfgAdmin, `admin:vpn:history:service:${service.id}`);
  assert.match(cfgEditText(cfgAdmin), /تحویل سرویس/);
  assert.match(cfgEditText(cfgAdmin), /لغو سرویس/);
  assert.match(cfgEditText(cfgAdmin), /بازگردانی سرویس/);
  assert.doesNotMatch(cfgEditText(cfgAdmin), /vless:\/\//);
  await cfgTap(cfgAdmin, `admin:vpn:history:order:${order.id}`);
  assert.match(cfgEditText(cfgAdmin), /ایجاد سفارش/);
  assert.match(cfgEditText(cfgAdmin), /پرداخت با کیف پول/);
  assert.match(cfgEditText(cfgAdmin), /تحویل سرویس/);
  // Expired revoked service cannot be restored.
  await cfgTap(cfgAdmin, `admin:vpn:service:revoke:${service.id}`);
  const full = await getConfigService(705, service.id);
  full.expiresAt = Date.now() - 1000;
  await kv.set('cfg:user:705:services:v1', [full]);
  assert.equal((await restoreConfigService(cfgAdmin, 705, service.id)).code, 'SERVICE_EXPIRED');
  // Full server blocks restore: fill srv-nl, then restore a revoked service on it.
  await seedConfigCatalog();
  const u2 = cfgUser(706);
  await creditWallet(u2.id, 2000000, 'seed-cfg-706');
  const a = await createConfigOrder(u2, cfgSel({ location: 'srv-nl' }), { paymentMethod: 'wallet' });
  assert.ok(a.ok, a.code);
  assert.ok((await payConfigOrderWithWallet(u2.id, a.order.id)).ok);
  assert.ok((await deliverConfigOrder(cfgAdmin, u2.id, a.order.id, 'vless://uuid@nl.example.com:443#nl')).ok);
  const svcA = (await listConfigServices(u2.id))[0];
  assert.ok((await revokeConfigService(cfgAdmin, u2.id, svcA.id)).ok);
  const b = await createConfigOrder(u2, cfgSel({ location: 'srv-nl' }), { paymentMethod: 'wallet' });
  assert.ok(b.ok, b.code);
  assert.ok((await payConfigOrderWithWallet(u2.id, b.order.id)).ok);
  assert.ok((await deliverConfigOrder(cfgAdmin, u2.id, b.order.id, 'vless://uuid@nl.example.com:443#nl')).ok);
  assert.equal((await restoreConfigService(cfgAdmin, u2.id, svcA.id)).code, 'NO_CAPACITY');
  assert.equal((await restoreConfigService(999, u2.id, svcA.id)).code, 'FORBIDDEN');
});

await test('config admin: refund from the panel revokes the delivered service and returns wallet money', async () => {
  const { order, service } = await cfgDeliveredService(707);
  await cfgTap(cfgAdmin, `admin:vpn:order:refund:${order.id}`);
  assert.match(cfgEditText(cfgAdmin), /بازپرداخت‌شده/);
  assert.equal((await getConfigService(707, service.id)).status, 'revoked');
  assert.equal((await getWallet(707)).balance, 2000000);
});

await test('config admin: sales flag toggle and location modes (all/selected/none)', async () => {
  await seedConfigCatalog();
  await cfgTap(cfgAdmin, 'admin:vpn:sales:off');
  assert.match(cfgEditText(cfgAdmin), /متوقف/);
  assert.equal((await getConfigFlags()).configSales, false);
  await cfgTap(cfgAdmin, 'admin:vpn:sales:on');
  assert.match(cfgEditText(cfgAdmin), /فعال/);
  assert.equal((await getConfigFlags()).configSales, true);
  // all: a server outside locationIds is accepted (offline one fails on status, not location).
  await cfgTap(cfgAdmin, 'admin:vpn:plan:locmode:plan-eco:all');
  assert.match(cfgEditText(cfgAdmin), /همه سرورها/);
  assert.equal((await validateConfigSelection({ planId: 'plan-eco', durationDays: 30, volumeGb: 10, location: 'srv-off' })).code, 'SERVER_OFFLINE');
  // none: every location is rejected.
  await cfgTap(cfgAdmin, 'admin:vpn:plan:locmode:plan-eco:none');
  assert.match(cfgEditText(cfgAdmin), /بدون انتخاب/);
  assert.equal((await validateConfigSelection({ planId: 'plan-eco', durationDays: 30, volumeGb: 10, location: 'srv-de' })).code, 'LOCATION_INVALID');
  // selected: per-server toggle removes/adds a location.
  await cfgTap(cfgAdmin, 'admin:vpn:plan:locmode:plan-eco:selected');
  await cfgTap(cfgAdmin, 'admin:vpn:plan:loc:plan-eco:srv-nl');
  assert.equal((await validateConfigSelection({ planId: 'plan-eco', durationDays: 30, volumeGb: 10, location: 'srv-nl' })).code, 'LOCATION_INVALID');
  await cfgTap(cfgAdmin, 'admin:vpn:plan:loc:plan-eco:srv-nl');
  assert.equal((await validateConfigSelection({ planId: 'plan-eco', durationDays: 30, volumeGb: 10, location: 'srv-nl' })).code, undefined);
  assert.deepEqual(configPlanLocationIds(await getConfigPlan('plan-eco'), await getConfigServers()), ['srv-de', 'srv-off', 'srv-nl']);
});

// ---- Config store hardening (Phase 6): §21 gaps ----
await test('config phase6: terminal orders cannot be paid or delivered; unpaid cannot be delivered', async () => {
  await seedConfigCatalog();
  const user = cfgUser(801);
  await creditWallet(user.id, 2000000, 'seed-cfg-801');
  // Cancelled order: no payment, no delivery, no refund.
  const c1 = await createConfigOrder(user, cfgSel(), { paymentMethod: 'manual', idempotencyKey: 'p6-1' });
  assert.ok(c1.ok, c1.code);
  assert.ok((await cancelConfigOrder(cfgAdmin, user.id, c1.order.id)).ok);
  assert.equal((await getConfigOrder(user.id, c1.order.id)).status, 'cancelled');
  assert.deepEqual(await payConfigOrderWithWallet(user.id, c1.order.id), { ok: false, code: 'NOT_PAYABLE' });
  assert.deepEqual(await markConfigOrderPaid(user.id, c1.order.id, { method: 'manual', actorId: cfgAdmin }), { ok: false, code: 'NOT_PAYABLE' });
  assert.deepEqual(await deliverConfigOrder(cfgAdmin, user.id, c1.order.id, 'vless://uuid@de.example.com:443#de'), { ok: false, code: 'NOT_DELIVERABLE' });
  assert.deepEqual(await refundConfigOrder(null, cfgAdmin, user.id, c1.order.id), { ok: false, code: 'NOT_REFUNDABLE' });
  // Rejected order: no payment, no delivery.
  const c2 = await createConfigOrder(user, cfgSel(), { paymentMethod: 'wallet', idempotencyKey: 'p6-2' });
  assert.ok(c2.ok, c2.code);
  assert.ok((await payConfigOrderWithWallet(user.id, c2.order.id)).ok);
  assert.ok((await rejectConfigOrder(cfgAdmin, user.id, c2.order.id)).ok);
  assert.deepEqual(await payConfigOrderWithWallet(user.id, c2.order.id), { ok: false, code: 'NOT_PAYABLE' });
  assert.deepEqual(await deliverConfigOrder(cfgAdmin, user.id, c2.order.id, 'vless://uuid@de.example.com:443#de'), { ok: false, code: 'NOT_DELIVERABLE' });
  // Unpaid order: delivery refused, order stays pending_payment, no service.
  const c3 = await createConfigOrder(user, cfgSel({ location: 'srv-nl' }), { paymentMethod: 'wallet', idempotencyKey: 'p6-3' });
  assert.ok(c3.ok, c3.code);
  assert.deepEqual(await deliverConfigOrder(cfgAdmin, user.id, c3.order.id, 'vless://uuid@nl.example.com:443#nl'), { ok: false, code: 'NOT_DELIVERABLE' });
  assert.equal((await getConfigOrder(user.id, c3.order.id)).status, 'pending_payment');
  assert.equal((await listConfigServices(user.id)).length, 0, 'no service from an unpaid order');
});

await test('config phase6: order snapshot is immutable after plan and price edits', async () => {
  await seedConfigCatalog();
  const user = cfgUser(802);
  await creditWallet(user.id, 2000000, 'seed-cfg-802');
  const r = await createConfigOrder(user, cfgSel(), { paymentMethod: 'wallet', idempotencyKey: 'p6-4' });
  assert.ok(r.ok, r.code);
  const before = r.order.selection;
  // Admin renames the plan and reprices the rule afterwards.
  assert.ok((await upsertConfigPlan(cfgAdmin, { id: 'plan-eco', nameFa: 'پلن اقتصادی جدید', nameEn: 'Economy New', icon: '🌱', serviceType: 'vpn', locationIds: ['srv-de', 'srv-nl', 'srv-off'], available: true, published: true, maxDevices: 2 })).ok);
  assert.ok((await upsertPricingRule(cfgAdmin, { id: 'rule-10-30-de', planId: 'plan-eco', volumeGb: 10, durationDays: 30, location: 'srv-de', priceToman: 999000, originalPriceToman: 1000000, active: true })).ok);
  assert.equal((await validateConfigSelection(cfgSel())).priceToman, 999000, 'catalog moved on');
  const kept = (await getConfigOrder(user.id, r.order.id)).selection;
  assert.equal(kept.planNameFa, before.planNameFa, 'plan name snapshot kept');
  assert.equal(kept.priceToman, before.priceToman, 'price snapshot kept');
  assert.equal(kept.pricingRuleId, before.pricingRuleId, 'rule snapshot kept');
  assert.ok((await payConfigOrderWithWallet(user.id, r.order.id)).ok);
  assert.equal((await getConfigOrder(user.id, r.order.id)).selection.priceToman, 450000, 'payment charges the snapshot, not the new rule');
  assert.equal(await getBalance(user.id), 1550000);
});

await test('config phase6: failed wallet payment stays payable; top-up then pays', async () => {
  await seedConfigCatalog();
  const user = cfgUser(803);
  await creditWallet(user.id, 100000, 'seed-cfg-803');
  const r = await createConfigOrder(user, cfgSel(), { paymentMethod: 'wallet', idempotencyKey: 'p6-5' });
  assert.ok(r.ok, r.code);
  assert.deepEqual(await payConfigOrderWithWallet(user.id, r.order.id), { ok: false, code: 'INSUFFICIENT', totalToman: 450000, balance: 100000 });
  assert.equal((await getConfigOrder(user.id, r.order.id)).status, 'pending_payment');
  await creditWallet(user.id, 400000, 'seed-cfg-803b');
  const p = await payConfigOrderWithWallet(user.id, r.order.id);
  assert.equal(p.ok, true); assert.equal(p.balance, 50000);
  assert.equal((await getConfigOrder(user.id, r.order.id)).status, 'pending_fulfillment');
});

await test('config phase6: stars amount mismatch is rejected and the charge is not claimed', async () => {
  await seedConfigCatalog();
  const uid = 804;
  const r = await createConfigOrder(cfgUser(uid), cfgSel(), { paymentMethod: 'stars', idempotencyKey: 'p6-6' });
  assert.ok(r.ok, r.code);
  const order = r.order;
  await messageHandler({ chat: { id: uid, type: 'private' }, from: { id: uid }, successful_payment: { invoice_payload: order.id, currency: 'XTR', total_amount: 89, telegram_payment_charge_id: 'ch-wrong-amount' } });
  assert.equal((await getConfigOrder(uid, order.id)).status, 'pending_payment', 'wrong amount never marks paid');
  assert.match(cfgSends(uid).at(-1)?.payload?.text ?? '', /مطابقت نداشت/);
  assert.equal(await claimChargeId('ch-wrong-amount', 'probe'), true, 'mismatched payment never claimed its charge id');
  // The correct payment afterwards still works.
  await messageHandler({ chat: { id: uid, type: 'private' }, from: { id: uid }, successful_payment: { invoice_payload: order.id, currency: 'XTR', total_amount: 90, telegram_payment_charge_id: 'ch-right-amount' } });
  assert.equal((await getConfigOrder(uid, order.id)).status, 'pending_fulfillment');
  assert.equal((await getConfigOrder(uid, order.id)).telegramPaymentChargeId, 'ch-right-amount');
});

await test('config phase6: rate limit on secret retrieval (vpn:config:get)', async () => {
  const uid = 805;
  const { service } = await cfgDeliveredService(uid);
  for (let i = 0; i < 15; i++) await cfgTap(uid, `vpn:config:get:${service.id}`);
  assert.equal(cfgSends(uid).filter((c) => /vless:\/\//.test(c.payload.text ?? '')).length, 15, 'fifteen retrievals go through');
  await cfgTap(uid, `vpn:config:get:${service.id}`);
  assert.match(cfgEditText(uid), /آروم‌تر/, 'sixteenth retrieval in a minute is rate-limited');
  assert.equal(cfgSends(uid).filter((c) => /vless:\/\//.test(c.payload.text ?? '')).length, 15, 'rate-limited tap sends no link');
});

await test('config phase6: concurrent orders compete for the last slot; concurrent delivery creates one service', async () => {
  await seedConfigCatalog();
  const a = cfgUser(806), b = cfgUser(807);
  const [r1, r2] = await Promise.all([
    createConfigOrder(a, cfgSel({ location: 'srv-nl' }), { paymentMethod: 'wallet', idempotencyKey: 'p6-7a' }),
    createConfigOrder(b, cfgSel({ location: 'srv-nl' }), { paymentMethod: 'wallet', idempotencyKey: 'p6-7b' }),
  ]);
  const oks = [r1, r2].filter((r) => r.ok);
  assert.equal(oks.length, 1, 'exactly one order wins the last srv-nl slot');
  assert.ok(['NO_CAPACITY', 'LOCKED'].includes([r1, r2].find((r) => !r.ok).code), 'loser fails closed');
  assert.equal((await getConfigServer('srv-nl')).reservedCount, 1, 'no double booking');
  assert.equal((await listAllConfigOrders(10)).filter((o) => o.location === 'srv-nl').length, 1);
  // Same user, two concurrent orders on srv-de (capacity 2): each is ok or
  // lock-limited, and the counter always matches the successes.
  const c = cfgUser(808);
  const [r3, r4] = await Promise.all([
    createConfigOrder(c, cfgSel(), { paymentMethod: 'wallet', idempotencyKey: 'p6-8a' }),
    createConfigOrder(c, cfgSel(), { paymentMethod: 'wallet', idempotencyKey: 'p6-8b' }),
  ]);
  for (const r of [r3, r4]) assert.ok(r.ok || r.code === 'LOCKED', `concurrent same-user order: ${r.code ?? 'ok'}`);
  const oks2 = [r3, r4].filter((r) => r.ok);
  assert.ok(oks2.length >= 1, 'at least one same-user order lands');
  assert.equal((await getConfigServer('srv-de')).reservedCount, oks2.length, 'counter matches successes');
  // Concurrent delivery of the same paid order: one service, no double slot.
  const winner = oks[0].order;
  await creditWallet(winner.userId, 1000000, 'seed-cfg-806');
  assert.ok((await payConfigOrderWithWallet(winner.userId, winner.id)).ok);
  const [d1, d2] = await Promise.all([
    deliverConfigOrder(cfgAdmin, winner.userId, winner.id, 'vless://uuid@nl.example.com:443#nl'),
    deliverConfigOrder(cfgAdmin, winner.userId, winner.id, 'vless://uuid@nl.example.com:443#nl'),
  ]);
  assert.ok(d1.ok || d2.ok, 'at least one delivery lands');
  assert.equal((await listConfigServices(winner.userId)).length, 1, 'concurrent delivery creates exactly one service');
  assert.equal((await getConfigServer('srv-nl')).activeCount, 1);
});

await test('config phase6: KV write failure during order creation fails closed, no slot leak', async () => {
  await seedConfigCatalog();
  const user = cfgUser(809);
  __test.failKvSet = true;
  let r;
  try { r = await createConfigOrder(user, cfgSel(), { paymentMethod: 'wallet', idempotencyKey: 'p6-9' }); }
  catch (e) { r = { ok: false, code: 'THREW:' + (e?.message ?? String(e)) }; }
  __test.failKvSet = false;
  assert.equal(r.ok, false, 'no order on write failure');
  assert.equal(r.code, 'LOCKED', 'lock acquisition fails closed while KV writes fail');
  assert.equal((await getConfigServer('srv-de')).reservedCount, 0, 'no slot held for a failed order');
  assert.equal((await listConfigOrders(user.id)).length, 0);
  // The store recovers as soon as KV is back.
  const r2 = await createConfigOrder(user, cfgSel(), { paymentMethod: 'wallet', idempotencyKey: 'p6-9b' });
  assert.equal(r2.ok, true, r2.code);
});

await test('config phase6: renewal of revoked service denied; renewal after expiry works; exact expiry math', async () => {
  await seedConfigCatalog();
  const user = cfgUser(810);
  await creditWallet(user.id, 3000000, 'seed-cfg-810');
  const { order } = await createConfigOrder(user, cfgSel(), { paymentMethod: 'wallet', idempotencyKey: 'p6-10' });
  assert.ok((await payConfigOrderWithWallet(user.id, order.id)).ok);
  const d = await deliverConfigOrder(cfgAdmin, user.id, order.id, 'vless://uuid@de.example.com:443#de');
  assert.ok(d.ok, d.code);
  const service = d.service;
  assert.equal(service.expiresAt - service.activatedAt, 30 * 86400000, 'expiry is exactly durationDays');
  // Revoked service cannot be renewed (store + UI).
  assert.ok((await revokeConfigService(cfgAdmin, user.id, service.id)).ok);
  assert.deepEqual(await createConfigRenewalOrder(user, service.id, 30, { paymentMethod: 'wallet', idempotencyKey: 'p6-11' }), { ok: false, code: 'SERVICE_NOT_RENEWABLE' });
  await cfgTap(user.id, `vpn:renew:${service.id}`);
  assert.match(cfgEditText(user.id), /قابل تمدید نیست/);
  // Restore, then expire, then renew: the expired service renews and extends.
  assert.ok((await restoreConfigService(cfgAdmin, user.id, service.id)).ok);
  assert.equal((await expireConfigServicesForUser(user.id, Date.now() + 31 * 86400000)).expired, 1);
  const ren = await createConfigRenewalOrder(user, service.id, 30, { paymentMethod: 'wallet', idempotencyKey: 'p6-12' });
  assert.equal(ren.ok, true, ren.code);
  assert.ok((await payConfigOrderWithWallet(user.id, ren.order.id)).ok);
  const rd = await deliverConfigOrder(cfgAdmin, user.id, ren.order.id, null);
  assert.equal(rd.ok, true, rd.code);
  assert.equal(rd.renewed, true);
  const renewed = await getConfigService(user.id, service.id);
  assert.equal(renewed.status, 'active');
  assert.ok(renewed.expiresAt > service.expiresAt, 'expiry extended past the old date');
  assert.equal(renewed.volumeGbRemaining, 20, 'renewal adds its volume');
  assert.equal((await getPrivateConfig(user.id, service.id)).configLink, 'vless://uuid@de.example.com:443#de', 'same link keeps working');
});

await test('config phase6: expiry notifies the customer once; audit log never carries the secret', async () => {
  await seedConfigCatalog();
  const user = cfgUser(811);
  await creditWallet(user.id, 2000000, 'seed-cfg-811');
  const { order } = await createConfigOrder(user, cfgSel(), { paymentMethod: 'wallet', idempotencyKey: 'p6-13' });
  assert.ok((await payConfigOrderWithWallet(user.id, order.id)).ok);
  const d = await deliverConfigOrder(cfgAdmin, user.id, order.id, 'vless://uuid@de.example.com:443#de');
  assert.ok(d.ok, d.code);
  const service = d.service;
  // Near-expiry shows up in the admin stats before it expires. The stats
  // read the admin index, so the direct edit must touch both records.
  const near = await getConfigService(user.id, service.id);
  near.expiresAt = Date.now() + 5 * 86400000;
  await kv.set(`cfg:user:${user.id}:services:v1`, [near]);
  const idx = await kv.get('cfg:services:v1');
  const hit = (idx ?? []).find((s) => s.id === service.id);
  if (hit) { hit.expiresAt = near.expiresAt; await kv.set('cfg:services:v1', idx); }
  assert.equal((await getConfigAdminStats()).servicesNearExpiry, 1);
  const ex = await expireConfigServicesForUser(user.id, Date.now() + 31 * 86400000);
  assert.equal(ex.expired, 1);
  const notes = (await listNotificationQueue(200)).filter((q) => q.dedupeKey === `cfg:expired:${service.id}`);
  assert.equal(notes.length, 1, 'one expiry notification');
  assert.match(notes[0].text, /منقضی شد/);
  assert.doesNotMatch(notes[0].text, /vless:\/\//, 'expiry notice never carries the link');
  assert.equal((await expireConfigServicesForUser(user.id, Date.now() + 32 * 86400000)).expired, 0);
  assert.equal((await listNotificationQueue(200)).filter((q) => q.dedupeKey === `cfg:expired:${service.id}`).length, 1, 'second sweep does not re-notify');
  assert.equal((await getConfigAdminStats()).servicesExpired, 1);
  // Audit log across delivery + revoke carries no secret: revoke a second,
  // still-active service (an expired one is already dead, not revokable).
  const r2 = await createConfigOrder(user, cfgSel(), { paymentMethod: 'wallet', idempotencyKey: 'p6-13b' });
  assert.ok(r2.ok, r2.code);
  assert.ok((await payConfigOrderWithWallet(user.id, r2.order.id)).ok);
  const d2 = await deliverConfigOrder(cfgAdmin, user.id, r2.order.id, 'vless://uuid@de.example.com:443#de');
  assert.ok(d2.ok, d2.code);
  assert.ok((await revokeConfigService(cfgAdmin, user.id, d2.service.id)).ok);
  const audit = await listAuditLog(200);
  assert.ok(audit.length > 0);
  for (const entry of audit) assert.doesNotMatch(JSON.stringify(entry), /vless:\/\//, `audit entry ${entry.action} leaks the link`);
});

await test('config phase6: empty catalog and disabled plan are hidden; profile never carries the secret', async () => {
  // No seed: sales on, zero plans -> the store says so, with no plan buttons.
  await setConfigFlags(cfgAdmin, { configSales: true });
  const uid = 812;
  await cfgTap(uid, 'vpn:store');
  const m = cfgMedia(uid);
  assert.match(m?.media?.caption ?? '', /هنوز پلنی ثبت نشده/);
  assert.ok(!(m?.reply_markup?.inline_keyboard ?? []).flat().some((b) => String(b.callback_data ?? '').startsWith('vpn:store:plan:')), 'no plan buttons without plans');
  // Seed, then disable the only plan: it disappears from the catalog.
  await seedConfigCatalog();
  assert.equal((await getConfigCatalog()).plans.length, 1);
  const plan = await getConfigPlan('plan-eco');
  assert.ok((await upsertConfigPlan(cfgAdmin, { ...plan, available: false })).ok);
  assert.equal((await getConfigCatalog()).plans.length, 0, 'disabled plan hidden from catalog');
  assert.equal((await validateConfigSelection(cfgSel())).code, 'PLAN_UNAVAILABLE');
  // Re-upserting the same plan replaces it, never duplicates it.
  assert.ok((await upsertConfigPlan(cfgAdmin, { ...plan, available: true })).ok);
  assert.equal((await getConfigPlans()).length, 1, 'upsert replaces, never duplicates');
  // Profile never carries the secret, even for a delivered service.
  const { service } = await cfgDeliveredService(uid);
  const prof = profileView({ id: uid }, 'fa', {});
  assert.doesNotMatch(JSON.stringify(prof), /vless:\/\//, 'profile never carries the config link');
  assert.ok((prof.reply_markup?.inline_keyboard ?? []).flat().some((b) => b.callback_data === 'vpn:my-services'), 'profile still links to My configs');
});

console.log(`TESTS PASS (${passed})`);


