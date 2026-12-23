import { api } from 'sdk';
import {
  t, mainMenu, replyKeyboard, REPLY_ACTIONS, profileView, inviteView,
  channelsView, supportView, helpView, settingsView, shopView,
  addFundsView, purchasesView, topupsView, promoView, preorderView,
  apiKeyView, infoView, topupInvoiceView, starsForUsd,
  searchPromptView, searchResultsView, popularView, trackOrderView, trackPromptView, faqView, cartView, compareView, watchlistView, ledgerView, maintenanceView,
} from '../lib/menu.js';
import { ratesView } from '../lib/rates.js';
import { getLang, getBotUsername } from '../lib/user.js';
import { parseReferrer, recordStart, referralCount, referralStats, joinDate } from '../lib/referral.js';
import { listOrders, listOrdersResult, getPromoWaiting, clearPromoWaiting, getOrder, updateOrder, setPromoApplied, listAllOrders } from '../lib/orders.js';
import { activateOrder, refundOrder } from '../lib/checkout.js';
import { shopProduct, validateDiscount, checkDiscountLimits, redeemDiscount, searchProducts, popularProducts, finalPriceUsd } from '../lib/shop.js';
import { getCart, getCompare, getWatchlist, addWatch, evaluateWatchlist, getSearchWaiting, setSearchWaiting, clearSearchWaiting, getWatchWaiting, clearWatchWaiting, registerKnownUser, listKnownUsers, firstSeen, maintenanceOn, setMaintenance } from '../lib/extras.js';
import { currentPrices } from '../lib/rates.js';
import { invoiceView } from '../lib/menu.js';
import { ADMIN_CHAT_ID } from '../lib/config.js';
import { getWallet, getBalance, createTopup, creditTopup, parseAmount, getTopupWaiting, clearTopupWaiting, claimChargeId, getTopup, isExpired, refundWallet, setWalletLocked } from '../lib/wallet.js';
import { getUsdToman } from '../lib/rates.js';

export default async function (payload) {
  const chatId = payload?.chat?.id;
  if (!chatId) return;
  const user = payload.from ?? {};
  const lang = await getLang(user);
  const text = (payload.text ?? '').trim();
  const command = text.split(/\s+/)[0].split('@')[0].toLowerCase();
  const send = (view) => api.sendMessage({ chat_id: chatId, ...view });

  const payment = payload.successful_payment;
  if (payment && String(payment.invoice_payload ?? '').startsWith('TU-')) {
    const expected = await getTopup(user.id, payment.invoice_payload);
    // Same charge redelivered = idempotent success. A DIFFERENT charge for
    // an already-paid top-up is a duplicate payment: never credit twice,
    // tell the customer and alert admin for manual refund.
    if (expected?.status === 'paid' && payment.telegram_payment_charge_id
        && expected.telegramPaymentChargeId !== payment.telegram_payment_charge_id) {
      const fa = lang === 'fa';
      try { await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: `⚠️ پرداخت تکراری شارژ\n🧾 ${expected.id}\n⭐ ${payment.total_amount} Stars\n🆔 مشتری: ${user.id}\nنیازمند بازپرداخت دستی استارز.` }); } catch {}
      return send({ text: fa ? '⚠️ این شارژ قبلاً پرداخت شده و پرداخت دوم دوباره شارژ نشد. برای برگشت استارز با پشتیبانی در تماس باش.' : '⚠️ This top-up was already paid; the second payment was not credited again. Contact support for a Stars refund.', reply_markup: mainMenu(lang) });
    }
    const validTopup = expected && payment.currency === 'XTR' && payment.total_amount === expected.stars
      && (expected.status === 'pending_payment' || expected.status === 'paid') && !isExpired(expected)
      && await claimChargeId(payment.telegram_payment_charge_id, expected.id);
    if (!validTopup) {
      const fa = lang === 'fa';
      return send({ text: fa ? '❌ پرداخت با فاکتور مطابقت نداشت و شارژی ثبت نشد. با پشتیبانی در تماس باش.' : '❌ Payment did not match the invoice; no credit was applied. Contact support.', reply_markup: mainMenu(lang) });
    }
    const { topup, balance, credited } = await creditTopup(user.id, payment.invoice_payload, {
      paymentMethod: 'stars', stars: payment.total_amount,
      telegramPaymentChargeId: payment.telegram_payment_charge_id ?? null,
      providerPaymentChargeId: payment.provider_payment_charge_id ?? null,
    });
    const fa = lang === 'fa';
    if (topup && credited) {
      try {
        await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: [
          '⭐ شارژ موفق کیف پول با استارز', '',
          `🧾 شماره شارژ: ${topup.id}`,
          `💵 مبلغ شارژ: ${topup.amountToman.toLocaleString('en-US')} تومان`,
          `⭐ مبلغ: ${payment.total_amount} Stars`,
          `👤 مشتری: ${user.username ? '@' + user.username : (user.first_name ?? '—')}`,
          `🆔 شناسه مشتری: ${user.id}`,
        ].join('\n') });
      } catch { /* admin unreachable must not break customer confirmation */ }
    }
    return send({ text: [
      fa ? '✅ پرداخت استارز با موفقیت انجام شد!' : '✅ Stars payment successful!',
      ...(topup ? ['', `🧾 ${fa?'شماره شارژ':'Top-up ID'}: ${topup.id}`,
        `💵 ${fa?'مبلغ شارژ':'Top-up amount'}: ${topup.amountToman.toLocaleString('en-US')} ${fa?'تومان':'Toman'}`,
        `👛 ${fa?'موجودی کیف پول':'Wallet balance'}: ${balance.toLocaleString('en-US')} ${fa?'تومان':'Toman'}`] : []),
    ].join('\n'), reply_markup: mainMenu(lang) });
  }
  if (payment) {
    const orderId = payment.invoice_payload;
    let order = orderId ? await getOrder(user.id, orderId) : null;
    if (order?.status === 'paid' && payment.telegram_payment_charge_id
        && order.telegramPaymentChargeId !== payment.telegram_payment_charge_id) {
      const fa = lang === 'fa';
      try { await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: `⚠️ پرداخت تکراری سفارش\n🧾 ${order.id}\n🛍 ${order.nameFa}\n⭐ ${payment.total_amount} Stars\n🆔 مشتری: ${user.id}\nنیازمند بازپرداخت دستی استارز.` }); } catch {}
      return send({ text: fa ? '⚠️ این سفارش قبلاً پرداخت شده و پرداخت دوم ثبت نشد. برای برگشت استارز با پشتیبانی در تماس باش.' : '⚠️ This order was already paid; the second payment was not recorded. Contact support for a Stars refund.', reply_markup: mainMenu(lang) });
    }
    const validOrder = order && payment.currency === 'XTR' && payment.total_amount === starsForUsd(order.priceUsd)
      && (order.status === 'pending_payment' || order.status === 'paid') && !isExpired(order)
      && await claimChargeId(payment.telegram_payment_charge_id, order.id);
    if (order && !validOrder) {
      const fa = lang === 'fa';
      return send({ text: fa ? '❌ پرداخت با فاکتور مطابقت نداشت و سفارش پرداخت‌شده ثبت نشد. با پشتیبانی در تماس باش.' : '❌ Payment did not match the invoice; the order was not marked paid. Contact support.', reply_markup: mainMenu(lang) });
    }
    if (validOrder) {
      const wasPaid = order.status === 'paid';
      order = await updateOrder(user.id, order.id, {
        status: 'paid', paidAt: Date.now(), paymentMethod: 'stars',
        stars: payment.total_amount,
        telegramPaymentChargeId: payment.telegram_payment_charge_id ?? null,
        providerPaymentChargeId: payment.provider_payment_charge_id ?? null,
      });
      // Admin notification: successful Stars payment only, once per order.
      if (order && !wasPaid) {
        try {
          await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: [
            '⭐ پرداخت موفق استارز',
            '',
            `🧾 شماره سفارش: ${order.id}`,
            `🛍 محصول: ${order.nameFa}`,
            `⭐ مبلغ: ${payment.total_amount} Stars`,
            `👤 مشتری: ${user.username ? '@' + user.username : (user.first_name ?? '—')}`,
            `🆔 شناسه مشتری: ${user.id}`,
          ].join('\n') });
        } catch { /* admin unreachable must not break customer confirmation */ }
      }
    }
    const fa = lang === 'fa';
    return send({ text: [
      fa ? '✅ پرداخت استارز با موفقیت انجام شد!' : '✅ Stars payment successful!',
      ...(order ? ['', `🧾 ${fa?'شماره سفارش':'Order ID'}: ${order.id}`,
        `⭐ ${fa?order.nameFa:order.nameEn}`,
        `⭐ ${payment.total_amount} Stars`] : []),
      '', fa ? 'سفارش ثبت شد و فعال‌سازی شروع می‌شود. برای پیگیری با پشتیبانی در تماس باش.' : 'Your order is confirmed and activation will start. Contact support to follow up.',
    ].join('\n'), reply_markup: mainMenu(lang) });
  }
  registerKnownUser(user);
  const isAdmin = user.id === ADMIN_CHAT_ID;
  if (!isAdmin && await maintenanceOn() && !['/support','/info','/faq','/help','/channels'].includes(command) && !['support','info','help','channels'].includes(REPLY_ACTIONS[text] ?? '')) {
    return send(maintenanceView(lang));
  }
  const menu = () => send({ text: t(lang).welcome(user.first_name ?? ''), reply_markup: mainMenu(lang) });

  const views = {
    rates: () => ratesView(lang),
    shop: () => shopView(lang),
    addfunds: async () => addFundsView(lang, await getBalance(user.id)),
    purchases: async () => { const r = await listOrdersResult(user.id); return purchasesView(r.orders, lang, r.error); },
    topups: async () => { const w = await getWallet(user.id); return topupsView(w.topups, lang, w.balance); },
    promo: () => promoView(lang),
    preorder: () => preorderView(lang),
    apikey: () => apiKeyView(lang),
    info: () => infoView(lang),
    profile: async () => { const [w, orders, jd, fs] = await Promise.all([getWallet(user.id), listOrders(user.id), joinDate(user.id), firstSeen(user)]);
      const paid = orders.filter((o) => o.status === 'paid');
      return profileView(user, lang, { balance: w.error ? null : w.balance, orders: orders.length, successfulOrders: paid.length, joinDate: jd ?? fs,
        spent: paid.reduce((a, o) => a + (o.priceToman ?? 0), 0) }); },
    invite: async () => inviteView(await getBotUsername(), user.id, lang, await referralCount(user.id), await referralStats(user.id)),
    faq: () => faqView(lang),
    search: async () => { await setSearchWaiting(user.id); return searchPromptView(lang); },
    popular: () => popularView(popularProducts(), lang),
    cart: async () => cartView((await getCart(user.id)).map((id) => shopProduct(id)).filter(Boolean), lang, await getBalance(user.id)),
    compare: async () => compareView((await getCompare(user.id)).map((id) => shopProduct(id)).filter(Boolean), lang),
    watchlist: async () => watchlistView(evaluateWatchlist(await getWatchlist(user.id), await currentPrices()), lang),
    ledger: async () => { const w = await getWallet(user.id); return ledgerView(w.ledger ?? [], w.balance, lang); },
    channels: () => channelsView(lang),
    support: () => supportView(lang),
    settings: () => settingsView(lang),
    help: () => helpView(lang),
  };

  const action = REPLY_ACTIONS[text];
  if (action || command.startsWith('/')) { await clearPromoWaiting(user.id); await clearTopupWaiting(user.id); await clearSearchWaiting(user.id); await clearWatchWaiting(user.id); }
  if (action === 'menu') return menu();
  if (action && views[action]) return send(await views[action]());

  const commands = {
    '/rates': 'rates', '/shop': 'shop', '/catalog': 'shop', '/credit': 'addfunds', '/addfunds': 'addfunds',
    '/purchases': 'purchases', '/topups': 'topups', '/promo': 'promo',
    '/preorder': 'preorder', '/apikey': 'apikey', '/info': 'info',
    '/profile': 'profile', '/invite': 'invite', '/channels': 'channels',
    '/support': 'support', '/settings': 'settings', '/help': 'help',
    '/faq': 'faq', '/search': 'search', '/popular': 'popular', '/cart': 'cart',
    '/compare': 'compare', '/watchlist': 'watchlist', '/ledger': 'ledger',
  };
  if (command === '/track') {
    const id = text.split(/\s+/)[1];
    if (!id) { await setSearchWaiting(user.id); return send(trackPromptView(lang)); }
    return send(trackOrderView(await getOrder(user.id, id), lang));
  }
  if (isAdmin && (command === '/admin' || command === '/stats' || command === '/orders' || command === '/broadcast' || command === '/refund' || command === '/activate' || command === '/maintenance' || command === '/walletlock')) {
    const arg = text.slice(command.length).trim();
    if (command === '/walletlock') {
      const [uidRaw, stateRaw] = arg.split(/\s+/);
      const uid = Number(uidRaw);
      const locked = /^(on|lock|1|true|قفل)$/i.test(stateRaw ?? '');
      const unlocked = /^(off|unlock|0|false|باز)$/i.test(stateRaw ?? '');
      if (!Number.isInteger(uid) || uid <= 0 || (!locked && !unlocked))
        return send({ text: 'استفاده: /walletlock USER_ID on|off' });
      const wallet = await setWalletLocked(uid, locked);
      if (!wallet) return send({ text: '❌ تغییر وضعیت قفل کیف پول انجام نشد.' });
      return send({ text: locked ? `🔒 کیف پول کاربر ${uid} قفل شد.` : `🔓 قفل کیف پول کاربر ${uid} باز شد.` });
    }
    if (command === '/maintenance') {
      const on = /^(on|1|true|روشن)$/i.test(arg);
      await setMaintenance(on);
      return send({ text: on ? '🛠️ حالت تعمیر روشن شد.' : '✅ حالت تعمیر خاموش شد.' });
    }
    if (command === '/broadcast') {
      if (!arg) return send({ text: 'استفاده: /broadcast متن پیام' });
      const users = await listKnownUsers();
      let sent = 0, failed = 0;
      for (const u of users.slice(0, 500)) {
        try { await api.sendMessage({ chat_id: u.id, text: arg }); sent++; } catch { failed++; }
      }
      return send({ text: `📣 پیام همگانی فرستاده شد: ${sent} موفق، ${failed} ناموفق (از ${Math.min(users.length, 500)} کاربر شناخته‌شده).` });
    }
    if (command === '/refund' || command === '/activate') {
      const [orderId, uidRaw] = arg.split(/\s+/);
      const all = await listAllOrders(500);
      const summary = all.find((o) => o.id === orderId);
      const uid = Number(uidRaw) || summary?.userId;
      if (!orderId || !uid) return send({ text: `استفاده: ${command} ORDER_ID [USER_ID]` });
      const order = await getOrder(uid, orderId);
      if (!order) return send({ text: 'سفارش پیدا نشد.' });
      if (command === '/activate') {
        const r = await activateOrder(api, uid, order);
        if (!r.ok) return send({ text: `❌ فعال‌سازی انجام نشد (${r.code}). وضعیت سفارش: ${order.status}` });
        return send({ text: r.already ? `ℹ️ سفارش ${orderId} قبلاً فعال شده بود؛ اعلان تکراری ارسال نشد.` : `✅ فعال‌سازی ${orderId} ثبت شد.` });
      }
      const r = await refundOrder(api, uid, order);
      if (!r.ok) return send({ text: `❌ بازپرداخت انجام نشد (${r.code}). سفارش هنوز پرداخت‌شده است و می‌توانی دوباره تلاش کنی.` });
      return send({ text: r.already ? `ℹ️ سفارش ${orderId} قبلاً بازپرداخت شده بود؛ مبلغ دوباره برنگشت.` : `↩️ بازپرداخت ${orderId} انجام شد (${r.method === 'stars' ? 'استارز' : 'کیف پول'}).` });
    }
    const [all, users] = await Promise.all([listAllOrders(500), listKnownUsers()]);
    if (command === '/orders' || arg === 'orders') {
      const lines = ['🧾 آخرین سفارش‌ها', ''];
      for (const o of all.slice(0, 20)) lines.push(`${o.id} · ${o.nameFa} · $${o.priceUsd} · ${o.status} · کاربر ${o.userId}${o.username ? ' @' + o.username : ''}`);
      if (!all.length) lines.push('سفارشی ثبت نشده.');
      return send({ text: lines.join('\n') });
    }
    const paid = all.filter((o) => o.status === 'paid');
    return send({ text: ['📊 آمار پروبات', '',
      `👥 کاربران شناخته‌شده: ${users.length}`,
      `🧾 کل سفارش‌ها: ${all.length}`,
      `✅ پرداخت‌شده: ${paid.length}`,
      `⏳ در انتظار پرداخت: ${all.filter((o) => o.status === 'pending_payment').length}`,
      `↩️ بازپرداخت‌شده: ${all.filter((o) => o.status === 'refunded').length}`,
      `💵 مجموع فروش پرداخت‌شده: $${paid.reduce((a, o) => a + (o.priceUsd ?? 0), 0).toFixed(2)}`,
      '', 'دستورها: /orders · /broadcast متن · /refund ORDER_ID · /activate ORDER_ID · /maintenance on|off · /walletlock USER_ID on|off'].join('\n') });
  }
  if (commands[command]) return send(await views[commands[command]]());

  if (!command.startsWith('/') && !action && await getTopupWaiting(user.id)) {
    const amount = parseAmount(text);
    if (!amount) return send({ text: lang==='fa'
      ? '❌ مبلغ معتبر نیست. یه عدد به تومان بفرست، حداقل ۱۰۰٬۰۰۰.'
      : '❌ Invalid amount. Send a number in Toman, minimum 100,000.' });
    await clearTopupWaiting(user.id);
    const rate = await getUsdToman();
    const topup = await createTopup(user, amount, rate, rate ? starsForUsd(amount / rate) : null);
    if (!topup) return send({ text: lang==='fa' ? '❌ الان نمی‌تونم شارژ بسازم. یه کم دیگه تلاش کن.' : '❌ Could not create the top-up right now. Try again shortly.' });
    return send(topupInvoiceView(topup, lang, await getBalance(user.id)));
  }
  if (!command.startsWith('/') && !action && await getWatchWaiting(user.id)) {
    const asset = await getWatchWaiting(user.id);
    await clearWatchWaiting(user.id);
    const target = Number(text.replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[,٬\s]/g, ''));
    if (!(target > 0)) return send({ text: lang==='fa' ? '❌ قیمت هدف معتبر نیست.' : '❌ Invalid target price.' });
    await addWatch(user.id, asset, target);
    return send(watchlistView(evaluateWatchlist(await getWatchlist(user.id), await currentPrices()), lang));
  }
  if (!command.startsWith('/') && !action && await getSearchWaiting(user.id)) {
    await clearSearchWaiting(user.id);
    if (/^PB-/i.test(text)) return send(trackOrderView(await getOrder(user.id, text), lang));
    return send(await searchResultsView(text, searchProducts(text), lang));
  }
  if (!command.startsWith('/') && !action) {
    const promoProductId = await getPromoWaiting(user.id);
    if (promoProductId && shopProduct(promoProductId)) {
      await clearPromoWaiting(user.id);
      const product = shopProduct(promoProductId);
      const check = validateDiscount(text, { priceUsd: finalPriceUsd(product) });
      const limits = check.ok ? await checkDiscountLimits(text, user.id) : check;
      if (!check.ok || !limits.ok) {
        const reason = !check.ok ? check.reason : limits.reason;
        const msg = { expired: lang==='fa'?'❌ این کد تخفیف منقضی شده.':'❌ This code has expired.',
          exhausted: lang==='fa'?'❌ ظرفیت استفاده از این کد تموم شده.':'❌ This code is fully used.',
          perUser: lang==='fa'?'❌ قبلاً از این کد استفاده کردی.':'❌ You already used this code.',
          min: lang==='fa'?`❌ این کد برای خریدهای بالای $${check.minUsd} است.`:`❌ This code needs a purchase over $${check.minUsd}.`,
        }[reason] ?? (lang==='fa' ? '❌ این کد تخفیف معتبر نیست.' : '❌ This discount code is not valid.');
        await send({ text: msg });
        return send(await invoiceView(product, lang, 0, await getBalance(user.id)));
      }
      const pct = check.percent;
      await redeemDiscount(text, user.id);
      await setPromoApplied(user.id, promoProductId, pct);
      await send({ text: lang==='fa' ? `✅ کد تخفیف ${pct}٪ اعمال شد.` : `✅ ${pct}% discount applied.` });
      return send(await invoiceView(shopProduct(promoProductId), lang, pct, await getBalance(user.id)));
    }
  }
  if (command === '/start' || command === '/menu') {
    if (command === '/start') await recordStart(user, parseReferrer(text));
    return menu();
  }
  if (payload.chat.type === 'private') {
    return send({ text: t(lang).unknown, reply_markup: mainMenu(lang) });
  }
}
