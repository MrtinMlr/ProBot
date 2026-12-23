import assert from 'node:assert/strict';
import { __test } from './sdk-stub.mjs';
import { rateCategoryView } from '../tgcloud/lib/rates.js';
import { SHOP_PRODUCTS, shopProduct, toggleNotify, isProductAvailable } from '../tgcloud/lib/shop.js';
import {
  getWallet, createTopup, creditTopup, debitWallet, setWalletLocked,
  DAILY_TOPUP_LIMIT_TOMAN, DAILY_DEBIT_LIMIT_TOMAN,
} from '../tgcloud/lib/wallet.js';
import { createOrder, orderFulfillmentStatus, updateOrder } from '../tgcloud/lib/orders.js';
import { statusLabel, trackOrderView } from '../tgcloud/lib/menu.js';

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
  const product = shopProduct('chatgpt-plus');
  const order = await createOrder({ id: 7, username: 'martin' }, product, 289500, { paymentMethod: 'card' });
  assert.equal(order.productSnapshot.id, product.id);
  assert.equal(order.productSnapshot.listPriceUsd, product.priceUsd);
  assert.equal(order.usdTomanRate, 289500);
  assert.equal(order.priceUsd, 24);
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

console.log(`TESTS PASS (${passed})`);
