import { api, InputFile } from 'sdk';
import {
  t, mainMenu, homeView, navRow, replyKeyboard, REPLY_ACTIONS, profileView, inviteView,
  channelsView, supportView, helpView, settingsView, shopView,
  addFundsView, purchasesView, topupsView, promoView,
  apiKeyView, infoView, topupInvoiceView, starsForUsd,
  searchPromptView, searchResultsView, popularView, trackOrderView, trackPromptView, faqView, cartView, watchlistView, ledgerView, maintenanceView, onboardingView, termsView, aboutView, favoritesView, ticketPromptView, ticketsView, renewalsView, shopProductView, spinView, giftCardView, giftPromptView, giftCreateView, giftCreatePromptView, vipView, systemStatusView, invoiceTextView,
} from '../lib/menu.js';
import { ratesView } from '../lib/rates.js';
import { getLang, getBotUsername } from '../lib/user.js';
import { parseReferrer, parseStartParam, recordStart, referralCount, referralStats, joinDate, listReferrals } from '../lib/referral.js';
import { listOrders, listOrdersResult, getPromoWaiting, getOrder, updateOrder, setPromoApplied, listAllOrders, rebuildOrderIndex } from '../lib/orders.js';
import { activateOrder, refundOrder, effectiveDiscount, notifyPendingTopup } from '../lib/checkout.js';
import { shopProduct, starsCustomProduct, validateDiscountForUser, checkDiscountLimits, searchProducts, popularProducts, finalPriceUsd, createAdminDiscountCode, listAdminDiscountCodes } from '../lib/shop.js';
import { getCart, getWatchlist, addWatch, evaluateWatchlist, getSearchWaiting, setSearchWaiting, getWatchWaiting, getStarsWaiting, registerKnownUser, listKnownUsers, firstSeen, maintenanceOn, setMaintenance, getRecentViewed, recordRecentView, setLastSearchQuery } from '../lib/extras.js';
import { currentPrices } from '../lib/rates.js';
import { invoiceView } from '../lib/menu.js';
import { ADMIN_CHAT_ID } from '../lib/config.js';
import { getWallet, getBalance, createTopup, creditTopup, parseAmount, getTopupWaiting, claimChargeId, getTopup, isExpired, refundWallet, setWalletLocked } from '../lib/wallet.js';
import { getUsdToman, getPricingRates } from '../lib/rates.js';
import { enqueueBroadcast, processNotificationQueue } from '../lib/reliability.js';
import { getConfigOrder, findConfigOrder, markConfigOrderPaid, deliverConfigOrder, getConfigPlan, getConfigPlans, getConfigServer, getConfigServers, getConfigDurations, getConfigVolumes, getPricingRules, findPricingRule, upsertConfigPlan, upsertConfigServer, upsertPricingRule, removePricingRule, getConfigOrderAdmin, listAllConfigServices } from '../lib/config_store.js';
import { getCfgAdminWaiting, slugify, parseToman, parseProtocols, adminConfigPlanView, adminConfigPricesView, adminConfigServerView, adminConfigOrderView, adminConfigErrorText } from '../lib/config_admin.js';
import { configStarsForToman } from '../lib/config_ui.js';
import { clearAllWaiting } from '../lib/waiting.js';
import { setMarketingOptOut } from '../lib/marketing.js';
import { rateLimit, isBlacklisted, setBlacklisted, addAdminNote, listAdminNotes, listAuditLog, auditLog, onboardingSeen, markOnboarded, createTicket, listTickets, listUserTickets, updateTicket, getTicketWaiting, setTicketWaiting, featureFlags, setFeatureFlag, featureOn, spinStatus, spinWheel, redeemGiftCard, createGiftCard, createGiftCardFromWallet, listGiftCards, listUserGiftCards, setGiftWaiting, getGiftWaiting, setGiftCreateWaiting, getGiftCreateWaiting, vipStatus, setVip, systemStatus, orderInvoiceText, ordersCsv, usersCsv, listReferralCodes, listReferralEvents } from '../lib/features.js';

export default async function (payload) {
  const chatId = payload?.chat?.id;
  if (!chatId) return;
  const user = payload.from ?? {};
  const lang = await getLang(user);
  const text = (payload.text ?? '').trim();
  const command = text.split(/\s+/)[0].split('@')[0].toLowerCase();
  const send = (view) => view?.photo ? api.sendPhoto({ chat_id: chatId, ...view }) : api.sendMessage({ chat_id: chatId, ...view });
  const runSearch = async (query) => { await setLastSearchQuery(user.id, query); return send(await searchResultsView(query, searchProducts(query, 500), lang)); };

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
  if (payment && String(payment.invoice_payload ?? '').startsWith('CG-')) {
    const orderId = payment.invoice_payload;
    const order = await getConfigOrder(user.id, orderId);
    if (order && (order.status === 'pending_fulfillment' || order.status === 'active')
        && payment.telegram_payment_charge_id && order.telegramPaymentChargeId !== payment.telegram_payment_charge_id) {
      try { await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: `⚠️ پرداخت تکراری سفارش کانفیگ\n🧾 ${order.id}\n⭐ ${payment.total_amount} Stars\n🆔 مشتری: ${user.id}\nنیازمند بازپرداخت دستی استارز.` }); } catch {}
      return send({ text: lang==='fa' ? '⚠️ این سفارش کانفیگ قبلاً پرداخت شده و پرداخت دوم ثبت نشد. برای برگشت استارز با پشتیبانی در تماس باش.' : '⚠️ This config order was already paid; the second payment was not recorded. Contact support for a Stars refund.', reply_markup: mainMenu(lang) });
    }
    const expectedStars = order ? configStarsForToman(order.selection?.priceToman) : null;
    const valid = order && payment.currency === 'XTR' && payment.total_amount === expectedStars
      && order.status === 'pending_payment' && !isExpired(order)
      && await claimChargeId(payment.telegram_payment_charge_id, order.id);
    if (!order) {
      try { await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: `🚨 پرداخت استارز بدون سفارش کانفیگ پیدا‌شده\n🧾 payload: ${orderId}\n⭐ ${payment.total_amount} Stars\n🆔 مشتری: ${user.id}${user.username ? ' @' + user.username : ''}\n🔖 charge: ${payment.telegram_payment_charge_id ?? '—'}\nنیازمند بررسی و بازپرداخت دستی استارز.` }); } catch {}
      return send({ text: lang==='fa' ? '⚠️ پرداخت استارز دریافت شد ولی سفارش کانفیگت پیدا نشد و چیزی ثبت نشد. ادمین خبردار شد؛ برای برگشت استارز با پشتیبانی در تماس باش.' : '⚠️ Stars payment received but your config order was not found and nothing was recorded. Admin was alerted; contact support for a refund.', reply_markup: mainMenu(lang) });
    }
    if (!valid) {
      return send({ text: lang==='fa' ? '❌ پرداخت با فاکتور مطابقت نداشت و سفارش کانفیگ پرداخت‌شده ثبت نشد. با پشتیبانی در تماس باش.' : '❌ Payment did not match the invoice; the config order was not marked paid. Contact support.', reply_markup: mainMenu(lang) });
    }
    const marked = await markConfigOrderPaid(user.id, order.id, { method: 'stars', telegramPaymentChargeId: payment.telegram_payment_charge_id });
    if (!marked.ok) {
      try { await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: `🚨 پرداخت استارز کانفیگ ثبت نشد\n🧾 ${orderId}\n⭐ ${payment.total_amount} Stars\n🆔 مشتری: ${user.id}\nکد: ${marked.code}\nنیازمند بررسی دستی.` }); } catch {}
      return send({ text: lang==='fa' ? '⚠️ پرداخت استارز دریافت شد ولی ثبت سفارش کانفیگ انجام نشد. ادمین خبردار شد؛ با پشتیبانی در تماس باش.' : '⚠️ Stars payment received but the config order could not be recorded. Admin was alerted; contact support.', reply_markup: mainMenu(lang) });
    }
    if (!marked.already) {
      try {
        await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: [
          '⭐ پرداخت موفق استارز (کانفیگ)', '',
          `🧾 شماره سفارش: ${order.id}`,
          `🛍 پلن: ${order.selection?.planNameFa ?? order.selection?.planId}`,
          `⭐ مبلغ: ${payment.total_amount} Stars`,
          `👤 مشتری: ${user.username ? '@' + user.username : (user.first_name ?? '—')}`,
          `🆔 شناسه مشتری: ${user.id}`,
        ].join('\n') });
      } catch {}
    }
    return send({ text: [
      lang==='fa' ? '✅ پرداخت استارز با موفقیت انجام شد!' : '✅ Stars payment successful!',
      '', `🧾 ${lang==='fa'?'شماره سفارش':'Order ID'}: ${order.id}`,
      `🛍 ${lang==='fa' ? order.selection?.planNameFa : order.selection?.planNameEn}`,
      `⭐ ${payment.total_amount} Stars`,
      '', lang==='fa' ? 'سفارش کانفیگ ثبت شد و تحویل دستی شروع می‌شود. برای پیگیری با پشتیبانی در تماس باش.' : 'Your config order is confirmed and manual delivery will start. Contact support to follow up.',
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
    const expectedStars = order ? (order.stars ?? starsForUsd(order.priceUsd)) : null;
    const validOrder = order && payment.currency === 'XTR' && payment.total_amount === expectedStars
      && (order.status === 'pending_payment' || order.status === 'paid') && !isExpired(order)
      && await claimChargeId(payment.telegram_payment_charge_id, order.id);
    if (!order) {
      // Money arrived for an order we cannot find (e.g. aged out of the
      // capped history): never claim success; alert admin for manual refund.
      const fa = lang === 'fa';
      try { await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: `🚨 پرداخت استارز بدون سفارش پیدا‌شده\n🧾 payload: ${orderId ?? '—'}\n⭐ ${payment.total_amount} Stars\n🆔 مشتری: ${user.id}${user.username ? ' @' + user.username : ''}\n🔖 charge: ${payment.telegram_payment_charge_id ?? '—'}\nنیازمند بررسی و بازپرداخت دستی استارز.` }); } catch {}
      return send({ text: fa ? '⚠️ پرداخت استارز دریافت شد ولی سفارشت پیدا نشد و چیزی ثبت نشد. ادمین خبردار شد؛ برای برگشت استارز با پشتیبانی در تماس باش.' : '⚠️ Stars payment received but your order was not found and nothing was recorded. Admin was alerted; contact support for a refund.', reply_markup: mainMenu(lang) });
    }
    if (!validOrder) {
      const fa = lang === 'fa';
      return send({ text: fa ? '❌ پرداخت با فاکتور مطابقت نداشت و سفارش پرداخت‌شده ثبت نشد. با پشتیبانی در تماس باش.' : '❌ Payment did not match the invoice; the order was not marked paid. Contact support.', reply_markup: mainMenu(lang) });
    }
    if (validOrder) {
      const wasPaid = order.status === 'paid';
      const beforeId = order.id;
      order = await updateOrder(user.id, order.id, {
        status: 'paid', paidAt: Date.now(), paymentMethod: 'stars',
        stars: payment.total_amount,
        telegramPaymentChargeId: payment.telegram_payment_charge_id ?? null,
        providerPaymentChargeId: payment.provider_payment_charge_id ?? null,
      });
      if (!order || order.status !== 'paid') {
        const fa = lang === 'fa';
        try { await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: `🚨 پرداخت استارز ثبت نشد\n🧾 ${beforeId}\n⭐ ${payment.total_amount} Stars\n🆔 مشتری: ${user.id}\nنیازمند بررسی دستی.` }); } catch {}
        return send({ text: fa ? '⚠️ پرداخت استارز دریافت شد ولی ثبت سفارش انجام نشد. ادمین خبردار شد؛ با پشتیبانی در تماس باش.' : '⚠️ Stars payment received but the order could not be recorded. Admin was alerted; contact support.', reply_markup: mainMenu(lang) });
      }
      // Admin notification: successful Stars payment only, once per order.
      if (!wasPaid) {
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
  const action = REPLY_ACTIONS[text];
  // Any command (/start included) or reply-keyboard menu tap cancels every
  // pending text prompt up front, even if blacklist/maintenance then blocks
  // the view, so no stale prompt can hijack the next plain text. Prompts
  // opened by this very command (/search, /track) set their flag afterwards.
  if (action || command.startsWith('/')) await clearAllWaiting(user.id);
  const isAdmin = user.id === ADMIN_CHAT_ID;
  if (!isAdmin && await isBlacklisted(user.id) && !['/support','/terms','/about','/status'].includes(command))
    return send({ text: lang==='fa'?'⛔ حسابت محدود شده. برای پیگیری با پشتیبانی در تماس باش.':'⛔ Your account is restricted. Contact support.', reply_markup: supportView(lang).reply_markup });
  if (!isAdmin && command.startsWith('/')) {
    const rl = await rateLimit(user.id, 'command', 30, 60000);
    if (!rl.ok) return send({ text: lang==='fa'?'⏳ کمی آروم‌تر؛ چند ثانیه بعد دوباره تلاش کن.':'⏳ Slow down; try again in a few seconds.' });
  }
  if (!isAdmin && await maintenanceOn() && !['/support','/info','/faq','/help','/channels','/status'].includes(command) && !['support','info','help','channels'].includes(REPLY_ACTIONS[text] ?? '')) {
    return send(maintenanceView(lang));
  }
  const menu = async () => {
    // Clear any persistent bottom reply keyboard left on the phone. The
    // removal only applies on a newly sent message, so send a throwaway
    // one and delete it right away before the home photo.
    try {
      const removal = await api.sendMessage({ chat_id: chatId, text: '⌨️', reply_markup: replyKeyboard() });
      if (removal?.message_id) await api.deleteMessage({ chat_id: chatId, message_id: removal.message_id });
    } catch { /* home must still open */ }
    return api.sendPhoto({ chat_id: chatId, ...homeView(lang, user.first_name ?? '') });
  };

  const views = {
    rates: () => ratesView(lang),
    shop: async () => shopView(lang, (await getRecentViewed(user.id)).map((id) => shopProduct(id)).filter(Boolean)),
    addfunds: async () => addFundsView(lang, await getBalance(user.id)),
    purchases: async () => { const r = await listOrdersResult(user.id); return purchasesView(r.orders, lang, r.error); },
    topups: async () => { const w = await getWallet(user.id); return topupsView(w.topups, lang, w.balance); },
    promo: async () => promoView(lang, await listReferralCodes(user.id)),
    apikey: () => apiKeyView(lang),
    info: () => infoView(lang),
    profile: async () => { const [w, orders, jd, fs] = await Promise.all([getWallet(user.id), listOrders(user.id), joinDate(user.id), firstSeen(user)]);
      const paid = orders.filter((o) => o.status === 'paid');
      return profileView(user, lang, { balance: w.error ? null : w.balance, orders: orders.length, successfulOrders: paid.length, joinDate: jd ?? fs,
        spent: paid.reduce((a, o) => a + (o.priceToman ?? 0), 0) }); },
    invite: async () => inviteView(await getBotUsername(), user.id, lang, await referralCount(user.id), await referralStats(user.id), await listReferrals(user.id), await listReferralEvents(user.id)),
    faq: () => faqView(lang),
    search: async () => { await setSearchWaiting(user.id); return searchPromptView(lang); },
    popular: () => popularView(popularProducts(), lang),
    cart: async () => { const items = (await getCart(user.id)).map((id) => shopProduct(id)).filter(Boolean);
      const discounts = []; for (const p of items) discounts.push(await effectiveDiscount(user.id, p.id));
      return cartView(items, lang, await getBalance(user.id), discounts); },
    watchlist: async () => watchlistView(evaluateWatchlist(await getWatchlist(user.id), await currentPrices()), lang),
    ledger: async () => { const w = await getWallet(user.id); return ledgerView(w.ledger ?? [], w.balance, lang); },
    channels: () => channelsView(lang),
    support: () => supportView(lang),
    settings: () => settingsView(lang),
    help: () => helpView(lang),
    terms: () => termsView(lang), about: () => aboutView(lang),
    favorites: () => favoritesView(user.id, lang),
    ticket: async () => ticketsView(await listUserTickets(user.id), lang),
    renewals: async () => renewalsView(await listOrders(user.id), lang),
    spin: async () => spinView(await spinStatus(user.id), lang),
    gift: async () => giftCardView(lang, await getBalance(user.id), await listUserGiftCards(user.id).catch(() => [])),
    'gift:create': async () => giftCreateView(lang, await getBalance(user.id)),
    vip: async () => { const orders = await listOrders(user.id); const spent = orders.filter(o=>o.status==='paid').reduce((a,o)=>a+(o.priceToman??0),0); return vipView(await vipStatus(user.id, spent), lang); },
    status: async () => systemStatusView(systemStatus({ maintenance: await maintenanceOn(), usdToman: await getUsdToman().catch(()=>null), flags: await featureFlags() }), lang),
  };

  if (action === 'menu') return menu();
  if (action && views[action]) return send(await views[action]());

  const commands = {
    '/rates': 'rates', '/shop': 'shop', '/catalog': 'shop', '/credit': 'addfunds', '/addfunds': 'addfunds',
    '/purchases': 'purchases', '/topups': 'topups', '/promo': 'promo',
'/apikey': 'apikey', '/info': 'info',
    '/profile': 'profile', '/invite': 'invite', '/channels': 'channels',
    '/support': 'support', '/settings': 'settings', '/help': 'help',
    '/faq': 'faq', '/search': 'search', '/popular': 'popular', '/cart': 'cart',
    '/watchlist': 'watchlist', '/ledger': 'ledger', '/terms': 'terms', '/about': 'about', '/favorites': 'favorites', '/ticket': 'ticket', '/renewals': 'renewals', '/spin': 'spin', '/gift': 'gift', '/vip': 'vip', '/status': 'status',
  };
  if (command === '/invoice') {
    const id = text.split(/\s+/)[1];
    if (!id) return send({ text: lang==='fa' ? 'استفاده: /invoice ORDER_ID' : 'Usage: /invoice ORDER_ID' });
    const order = await getOrder(user.id, id);
    return send(invoiceTextView(order ? orderInvoiceText(order, lang) : null, id, lang));
  }
  if (command === '/track') {
    const id = text.split(/\s+/)[1];
    if (!id) { await setSearchWaiting(user.id); return send(trackPromptView(lang)); }
    return send(trackOrderView(await getOrder(user.id, id.toUpperCase()), lang));
  }
  // Direct order-id tracking: sending PB-... anytime shows the order.
  if (/^PB-[A-Za-z0-9-]+$/i.test(text))
    return send(trackOrderView(await getOrder(user.id, text.toUpperCase()), lang));
  if (isAdmin && (command === '/admin' || command === '/stats' || command === '/orders' || command === '/broadcast' || command === '/refund' || command === '/activate' || command === '/paid' || command === '/maintenance' || command === '/walletlock' || command === '/note' || command === '/notes' || command === '/blacklist' || command === '/audit' || command === '/tickets' || command === '/replyticket' || command === '/closeticket' || command === '/flag' || command === '/flags' || command === '/giftcard' || command === '/giftcards' || command === '/discountcode' || command === '/discountcodes' || command === '/vipgrant' || command === '/export' || command === '/rebuildindex')) {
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
      if (!await setMaintenance(on)) return send({ text: '❌ تغییر حالت تعمیر ذخیره نشد؛ دوباره تلاش کن.' });
      return send({ text: on ? '🛠️ حالت تعمیر روشن شد.' : '✅ حالت تعمیر خاموش شد.' });
    }
    if (command === '/broadcast') {
      if (!arg) return send({ text: 'استفاده: /broadcast متن پیام' });
      const users=await listKnownUsers(); const q=await enqueueBroadcast(users,arg); await processNotificationQueue(api,20); return send({text:`📣 پیام همگانی در صف قرار گرفت: ${q.queued} پیام.`});
    }
    if (command === '/paid') {
      // Manual payment confirmation (card / USDT / TON / TRX) for orders
      // and top-ups: /paid ORDER_ID [USER_ID] or /paid TU-... [USER_ID].
      const [targetId, uidRaw] = arg.split(/\s+/);
      if (!targetId) return send({ text: 'استفاده: /paid ORDER_ID [USER_ID] یا /paid TU-ID [USER_ID]' });
      if (/^TU-/i.test(targetId)) {
        let uid = Number(uidRaw) || null;
        let topup = uid ? await getTopup(uid, targetId.toUpperCase()) : null;
        if (!topup && !uid) {
          for (const u of (await listKnownUsers()).slice(0, 500)) {
            topup = await getTopup(u.id, targetId.toUpperCase());
            if (topup) { uid = u.id; break; }
          }
        }
        if (!topup || !uid) return send({ text: 'شارژ پیدا نشد. شناسه کاربر رو هم بده: /paid TU-ID USER_ID' });
        if (topup.status === 'paid') return send({ text: `ℹ️ شارژ ${topup.id} قبلاً پرداخت‌شده بود؛ دوباره شارژ نشد.` });
        if (topup.status !== 'pending_payment') return send({ text: `❌ شارژ ${topup.id} وضعیت ${topup.status} داره و قابل تأیید نیست.` });
        const r = await creditTopup(uid, topup.id, { paymentMethod: topup.paymentMethod ?? 'manual' });
        if (!r.topup || r.topup.status !== 'paid') return send({ text: '❌ ثبت شارژ انجام نشد.' });
        await auditLog('topup.paid.manual', user.id, { topupId: topup.id, uid }).catch(() => {});
        try { await api.sendMessage({ chat_id: uid, text: `✅ پرداختت تأیید شد و کیف پولت شارژ شد.\n🧾 ${topup.id}\n💵 ${topup.amountToman.toLocaleString('en-US')} تومان\n👛 موجودی: ${r.balance.toLocaleString('en-US')} تومان` }); } catch {}
        return send({ text: `✅ شارژ ${topup.id} تأیید و کیف پول کاربر ${uid} شارژ شد.` });
      }
      if (/^CG-/i.test(targetId)) {
        const summary = await findConfigOrder(targetId.toUpperCase());
        const uid = Number(uidRaw) || summary?.userId;
        if (!uid) return send({ text: 'سفارش کانفیگ پیدا نشد. شناسه کاربر رو هم بده: /paid CG-ID USER_ID' });
        const r = await markConfigOrderPaid(uid, targetId.toUpperCase(), { method: 'manual', actorId: user.id });
        if (!r.ok) return send({ text: `❌ تأیید پرداخت کانفیگ انجام نشد (${r.code}).` });
        if (r.already) return send({ text: `ℹ️ سفارش کانفیگ ${targetId} قبلاً پرداخت‌شده بود.` });
        await auditLog('config.order.paid.manual', user.id, { orderId: targetId.toUpperCase(), uid }).catch(() => {});
        try { await api.sendMessage({ chat_id: uid, text: `✅ پرداختت تأیید شد و سفارش کانفیگت ثبت شد. تحویل دستی شروع می‌شود.\n🧾 ${targetId}` }); } catch {}
        return send({ text: `✅ پرداخت سفارش کانفیگ ${targetId} تأیید شد و وضعیتش «در انتظار تحویل» شد.` });
      }
      const all = await listAllOrders(500);
      const summary = all.find((o) => o.id === targetId.toUpperCase());
      const uid = Number(uidRaw) || summary?.userId;
      if (!uid) return send({ text: 'سفارش پیدا نشد. شناسه کاربر رو هم بده: /paid ORDER_ID USER_ID' });
      const order = await getOrder(uid, targetId.toUpperCase());
      if (!order) return send({ text: 'سفارش پیدا نشد.' });
      if (order.status === 'paid') return send({ text: `ℹ️ سفارش ${order.id} قبلاً پرداخت‌شده بود.` });
      if (order.status !== 'pending_payment') return send({ text: `❌ سفارش ${order.id} وضعیت ${order.status} داره و قابل تأیید نیست.` });
      if (order.paymentMethod === 'stars') return send({ text: '❌ سفارش استارزی فقط با پرداخت خودکار استارز تأیید می‌شه، نه دستی.' });
      const updated = await updateOrder(uid, order.id, { status: 'paid', paidAt: Date.now(), paymentMethod: order.paymentMethod ?? 'manual' });
      if (!updated || updated.status !== 'paid') return send({ text: '❌ ثبت پرداخت انجام نشد.' });
      await auditLog('order.paid.manual', user.id, { orderId: order.id, uid, method: updated.paymentMethod }).catch(() => {});
      try { await api.sendMessage({ chat_id: uid, text: `✅ پرداختت تأیید شد و سفارشت ثبت شد. فعال‌سازی شروع می‌شود.\n🧾 ${order.id}\n🛍 ${order.nameFa}` }); } catch {}
      return send({ text: `✅ پرداخت سفارش ${order.id} تأیید شد. برای فعال‌سازی: /activate ${order.id}` });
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
    if (command === '/note' || command === '/notes') {
      const [uidRaw, ...rest] = arg.split(/\s+/); const uid = Number(uidRaw);
      if (!uid) return send({ text: 'استفاده: /note USER_ID متن · /notes USER_ID' });
      if (command === '/note') { if (!rest.length) return send({ text: 'متن یادداشت خالیه.' });
        await addAdminNote(uid, rest.join(' '), user.id); await auditLog('admin.note', user.id, { uid });
        return send({ text: `📝 یادداشت برای کاربر ${uid} ثبت شد.` }); }
      const notes = await listAdminNotes(uid);
      return send({ text: notes.length ? notes.map(n=>`📝 ${new Date(n.at).toISOString().slice(0,10)} ${n.text}`).join('\n') : 'یادداشتی نیست.' });
    }
    if (command === '/blacklist') {
      const [uidRaw, stateRaw, ...rest] = arg.split(/\s+/); const uid = Number(uidRaw);
      if (!uid || !['on','off'].includes(stateRaw)) return send({ text: 'استفاده: /blacklist USER_ID on|off [دلیل]' });
      await setBlacklisted(uid, stateRaw==='on', rest.join(' ')); await auditLog('admin.blacklist', user.id, { uid, on: stateRaw==='on' });
      return send({ text: stateRaw==='on' ? `⛔ کاربر ${uid} در لیست سیاه قرار گرفت.` : `✅ کاربر ${uid} از لیست سیاه خارج شد.` });
    }
    if (command === '/audit') {
      const log = await listAuditLog(20);
      return send({ text: log.length ? ['🧾 لاگ اقدامات','',...log.map(x=>`${new Date(x.at).toISOString().slice(0,16)} · ${x.action} · ${JSON.stringify(x.detail)}`)].join('\n') : 'لاگی نیست.' });
    }
    if (command === '/tickets' || command === '/replyticket' || command === '/closeticket') {
      if (command === '/tickets') { const list = await listTickets(20);
        return send({ text: list.length ? list.map(x=>`🎫 ${x.id} · ${x.status} · کاربر ${x.userId}${x.username?' @'+x.username:''}\n${x.text.slice(0,150)}`).join('\n\n') : 'تیکتی نیست.' }); }
      const [tid, ...rest] = arg.split(/\s+/);
      if (!tid) return send({ text: `استفاده: ${command} TICKET_ID ${command==='/replyticket'?'متن پاسخ':''}` });
      const ticket = (await listTickets(500)).find(x=>x.id===tid);
      if (!ticket) return send({ text: 'تیکت پیدا نشد.' });
      if (command === '/closeticket') { await updateTicket(tid,{status:'closed'}); await auditLog('ticket.close',user.id,{tid});
        try{ await api.sendMessage({chat_id:ticket.userId,text:`🎫 تیکت ${tid} بسته شد.`}); }catch{}
        return send({ text: `✅ تیکت ${tid} بسته شد.` }); }
      if (!rest.length) return send({ text: 'متن پاسخ خالیه.' });
      await updateTicket(tid,{status:'open',replies:[...(ticket.replies??[]),{text:rest.join(' '),by:'admin',at:Date.now()}]});
      await auditLog('ticket.reply',user.id,{tid});
      try{ await api.sendMessage({chat_id:ticket.userId,text:`💬 پاسخ پشتیبانی به تیکت ${tid}:\n${rest.join(' ')}`}); }catch{}
      return send({ text: `✅ پاسخ به تیکت ${tid} ارسال شد.` });
    }
    if (command === '/flag' || command === '/flags') {
      if (command === '/flags') return send({ text: Object.entries(await featureFlags()).map(([k,v])=>`${v?'🟢':'🔴'} ${k}`).join('\n') });
      const [name, stateRaw] = arg.split(/\s+/);
      const flags = await setFeatureFlag(name, stateRaw==='on');
      if (!flags) return send({ text: 'استفاده: /flag shop|cart|reviews|tickets|cashback|referralRewards|favorites|watchlist on|off' });
      await auditLog('admin.flag', user.id, { name, on: stateRaw==='on' });
      return send({ text: `🚩 ${name} ${stateRaw==='on'?'روشن':'خاموش'} شد.` });
    }
    if (command === '/giftcard') {
      const [amountRaw, daysRaw, ...rest] = arg.split(/\s+/);
      const card = await createGiftCard(Number(amountRaw), { expiresDays: Number(daysRaw) || 90, note: rest.join(' '), by: user.id });
      if (!card) return send({ text: 'استفاده: /giftcard AMOUNT_TOMAN [DAYS] [note] (حداقل ۱۰۰٬۰۰۰)' });
      return send({ text: `🎁 کارت هدیه ساخته شد\nکد: ${card.code}\nمبلغ: ${card.amountToman.toLocaleString('en-US')} تومان\nانقضا: ${new Date(card.expiresAt).toISOString().slice(0,10)}\nاین کد رو فقط به گیرنده بده؛ دیگه نشون داده نمی‌شه.` });
    }
    if (command === '/giftcards') {
      const list = await listGiftCards();
      return send({ text: list.length ? list.slice(0,20).map(x=>`🎁 ${x.amountToman.toLocaleString('en-US')} تومان · ${x.status}${x.redeemedBy?` · کاربر ${x.redeemedBy}`:''} · انقضا ${new Date(x.expiresAt).toISOString().slice(0,10)}`).join('\n') : 'کارت هدیه‌ای ساخته نشده.' });
    }
    if (command === '/discountcode') {
      const [code,percentRaw,daysRaw,maxUsesRaw]=arg.split(/\s+/);
      const entry=await createAdminDiscountCode({code,percent:Number(percentRaw),days:Number(daysRaw)||30,maxUses:Number(maxUsesRaw)||0,perUserLimit:1,by:user.id});
      if(!entry)return send({text:'استفاده: /discountcode CODE PERCENT [DAYS] [MAX_USES]  مثال: /discountcode FIRST10 10 30 1'});
      await auditLog('admin.discount-code',user.id,{code:entry.code,percent:entry.percent});
      return send({text:`🏷️ کد تخفیف ساخته شد\nکد: ${entry.code}\nتخفیف: ${entry.percent}٪\nانقضا: ${entry.expiresAt?new Date(entry.expiresAt).toISOString().slice(0,10):'بدون انقضا'}\nسقف استفاده: ${entry.maxUses??'نامحدود'} · هر کاربر ۱ بار`});
    }
    if (command === '/discountcodes') {
      const list=await listAdminDiscountCodes();
      return send({text:list.length?list.slice(0,30).map(x=>`🏷️ ${x.code} · ${x.percent}٪ · استفاده ${x.uses}${x.maxUses?'/'+x.maxUses:''}`).join('\n'):'کد تخفیفی ساخته نشده.'});
    }
    if (command === '/vipgrant') {
      const [uidRaw, daysRaw] = arg.split(/\s+/); const uid = Number(uidRaw);
      const rec = await setVip(uid, Number(daysRaw ?? 30), user.id);
      if (!rec) return send({ text: 'استفاده: /vipgrant USER_ID DAYS (۰ = لغو)' });
      return send({ text: rec.vip ? `💎 VIP کاربر ${uid} تا ${new Date(rec.expiresAt).toISOString().slice(0,10)} فعال شد.` : `VIP کاربر ${uid} لغو شد.` });
    }
    if (command === '/export') {
      const kind = arg === 'users' ? 'users' : 'orders';
      const csv = kind === 'users' ? usersCsv(await listKnownUsers()) : ordersCsv(await listAllOrders(500));
      const filename = `probot-${kind}.csv`;
      try {
        await api.sendDocument({ chat_id: chatId, caption: `📥 خروجی ${kind} (${csv.split('\r\n').length - 2} ردیف)`,
          document: new InputFile(new TextEncoder().encode('\ufeff' + csv), filename, { type: 'text/csv' }) });
        await auditLog('admin.export', user.id, { kind });
        return;
      } catch {
        return send({ text: `📥 خروجی ${kind} آماده‌ست ولی ارسال فایل انجام نشد. از پنل مینی‌اپ دانلود کن.` });
      }
    }
    if (command === '/rebuildindex') {
      const r = await rebuildOrderIndex(await listKnownUsers());
      return send({ text: r.ok ? `🧾 شاخص سفارش‌ها بازسازی شد: ${r.orders} سفارش از ${r.users} کاربر، شاخص الان ${r.indexed} رکورد دارد.` : `⚠️ بازسازی شاخص کامل نشد (${r.errors} خطا؛ ${r.orders} سفارش از ${r.users} کاربر خوانده شد، شاخص ${r.indexed} رکورد دارد). دوباره تلاش کن.` });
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
      '', '🚀 مدیریت کانفیگ: دکمه زیر', 'دستورها: /orders · /paid ORDER_ID · /broadcast متن · /refund ORDER_ID · /activate ORDER_ID · /maintenance on|off · /walletlock USER_ID on|off · /giftcard AMOUNT · /vipgrant USER_ID DAYS · /export orders|users'].join('\n'),
      reply_markup: { inline_keyboard: [[{ text: '🚀 مدیریت کانفیگ', callback_data: 'admin:vpn:dashboard' }]] } });
  }
  if (commands[command]) return send(await views[commands[command]]());

  // Config admin text input (Phase 4): the admin's next plain text
  // answers a prompt opened from the admin panel. Admin only, ahead of
  // every other prompt: an admin typing a price or a config link must
  // never be treated as a discount code or a product search. The link
  // itself is never echoed back in any reply.
  if (!command.startsWith('/') && !action && isAdmin) {
    const waiting = await getCfgAdminWaiting(user.id);
    if (waiting) {
      await clearAllWaiting(user.id);
      const errView = (code, back) => ({ text: `❌ ${adminConfigErrorText(code, lang)}`, reply_markup: { inline_keyboard: [navRow(lang, back)] } });
      const planViewFor = async (planId) => {
        const plan = await getConfigPlan(planId);
        if (!plan) return errView('NOT_FOUND', 'admin:vpn:plans');
        const [servers, durations, volumes, rules] = await Promise.all([getConfigServers(), getConfigDurations(), getConfigVolumes(), getPricingRules()]);
        return adminConfigPlanView(plan, servers, durations, volumes, rules, lang);
      };
      const pricesViewFor = async (planId) => {
        const plan = await getConfigPlan(planId);
        if (!plan) return errView('NOT_FOUND', 'admin:vpn:plans');
        const [durations, volumes, rules] = await Promise.all([getConfigDurations(), getConfigVolumes(), getPricingRules()]);
        return adminConfigPricesView(plan, durations, volumes, rules, lang);
      };
      const serverViewFor = async (serverId) => {
        const server = await getConfigServer(serverId);
        if (!server) return errView('NOT_FOUND', 'admin:vpn:servers');
        const [plans, services] = await Promise.all([getConfigPlans(), listAllConfigServices(200)]);
        return adminConfigServerView(server, plans, services, lang);
      };
      const orderViewFor = async (orderId) => {
        const r = await getConfigOrderAdmin(user.id, orderId);
        if (!r.ok) return errView(r.code, 'admin:vpn:orders');
        return adminConfigOrderView(r.order, lang);
      };
      if (waiting.kind === 'plan-new') {
        const parts = text.split('|').map((x) => x.trim());
        const [nameFa, nameEn, icon, devicesRaw] = parts;
        const devices = Number(devicesRaw);
        const id = slugify(nameEn);
        if (parts.length !== 4 || !nameFa || !nameEn || !icon || !id || !Number.isInteger(devices) || devices < 1)
          return send(errView('INVALID_NAME', 'admin:vpn:plans'));
        if (await getConfigPlan(id)) return send(errView('DUPLICATE_ID', 'admin:vpn:plans'));
        const r = await upsertConfigPlan(user.id, { id, nameFa, nameEn, icon: icon.slice(0, 20), serviceType: 'vpn', locationIds: [], locationMode: 'selected', available: true, published: true, maxDevices: devices });
        if (!r.ok) return send(errView(r.code, 'admin:vpn:plans'));
        return send(await planViewFor(id));
      }
      if (waiting.kind === 'plan-name' || waiting.kind === 'plan-icon' || waiting.kind === 'plan-devices') {
        const plan = await getConfigPlan(waiting.planId);
        if (!plan) return send(errView('NOT_FOUND', 'admin:vpn:plans'));
        let patch = null;
        if (waiting.kind === 'plan-name') {
          const [nameFa, nameEn] = text.split('|').map((x) => x.trim());
          if (!nameFa || !nameEn) return send(errView('INVALID_NAME', `admin:vpn:plan:${plan.id}`));
          patch = { nameFa, nameEn };
        } else if (waiting.kind === 'plan-icon') {
          if (!text.trim()) return send(errView('INVALID_NAME', `admin:vpn:plan:${plan.id}`));
          patch = { icon: text.trim().slice(0, 20) };
        } else {
          const devices = Number(text.replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[,٬\s]/g, ''));
          if (!Number.isInteger(devices) || devices < 1) return send(errView('INVALID_MAX_DEVICES', `admin:vpn:plan:${plan.id}`));
          patch = { maxDevices: devices };
        }
        const r = await upsertConfigPlan(user.id, { ...plan, ...patch });
        if (!r.ok) return send(errView(r.code, `admin:vpn:plan:${plan.id}`));
        return send(await planViewFor(plan.id));
      }
      if (waiting.kind === 'server-new') {
        const parts = text.split('|').map((x) => x.trim());
        const [name, countryRaw, countryFa, city, capacityRaw, protocolsRaw] = parts;
        const country = (countryRaw ?? '').toUpperCase();
        const capacity = parseToman(capacityRaw);
        const protocols = parseProtocols(protocolsRaw ?? 'vless');
        const id = slugify(name);
        if (parts.length < 5 || !name || !/^[A-Z]{2}$/.test(country) || !countryFa || !id)
          return send(errView('INVALID_COUNTRY', 'admin:vpn:servers'));
        if (capacity == null || capacity < 0) return send(errView('INVALID_CAPACITY', 'admin:vpn:servers'));
        if (!protocols) return send(errView('INVALID_PROTOCOLS', 'admin:vpn:servers'));
        if (await getConfigServer(id)) return send(errView('DUPLICATE_ID', 'admin:vpn:servers'));
        const r = await upsertConfigServer(user.id, { id, name, country, countryFa, city: city || null, protocols, status: 'online', capacity, published: true, note: null });
        if (!r.ok) return send(errView(r.code, 'admin:vpn:servers'));
        return send(await serverViewFor(id));
      }
      if (waiting.kind === 'server-name' || waiting.kind === 'server-city' || waiting.kind === 'server-capacity' || waiting.kind === 'server-note') {
        const server = await getConfigServer(waiting.serverId);
        if (!server) return send(errView('NOT_FOUND', 'admin:vpn:servers'));
        let patch = null;
        if (waiting.kind === 'server-name') {
          if (!text.trim()) return send(errView('INVALID_NAME', `admin:vpn:server:${server.id}`));
          patch = { name: text.trim().slice(0, 100) };
        } else if (waiting.kind === 'server-city') patch = { city: text.trim().slice(0, 100) || null };
        else if (waiting.kind === 'server-capacity') {
          const capacity = parseToman(text);
          if (capacity == null || capacity < 0) return send(errView('INVALID_CAPACITY', `admin:vpn:server:${server.id}`));
          patch = { capacity };
        } else patch = { note: text.trim().slice(0, 500) || null };
        const r = await upsertConfigServer(user.id, { ...server, ...patch });
        if (!r.ok) return send(errView(r.code, `admin:vpn:server:${server.id}`));
        return send(await serverViewFor(server.id));
      }
      if (waiting.kind === 'price') {
        const price = parseToman(text);
        if (price == null) return send(errView('INVALID_PRICE', `admin:vpn:prices:${waiting.planId}`));
        const rules = await getPricingRules();
        const existing = findPricingRule(rules, waiting.planId, waiting.gb, waiting.days, null);
        if (price === 0) {
          if (existing) {
            const r = await removePricingRule(user.id, existing.id);
            if (!r.ok) return send(errView(r.code, `admin:vpn:prices:${waiting.planId}`));
          }
        } else {
          const r = existing
            ? await upsertPricingRule(user.id, { ...existing, priceToman: price })
            : await upsertPricingRule(user.id, { id: `ru-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, planId: waiting.planId, volumeGb: waiting.gb, durationDays: waiting.days, location: null, priceToman: price, active: true });
          if (!r.ok) return send(errView(r.code, `admin:vpn:prices:${waiting.planId}`));
        }
        return send(await pricesViewFor(waiting.planId));
      }
      if (waiting.kind === 'deliver') {
        const r = await deliverConfigOrder(user.id, waiting.userId, waiting.orderId, text);
        if (!r.ok) return send(errView(r.code, `admin:vpn:order:${waiting.orderId}`));
        return send(await orderViewFor(waiting.orderId));
      }
    }
  }
  // An active discount-code prompt owns the next plain text, ahead of
  // every other prompt and the default product search: a code like
  // "Golden" must never be treated as a search query, even if a stale
  // search flag is also armed.
  if (!command.startsWith('/') && !action) {
    const promoProductId = await getPromoWaiting(user.id);
    if (promoProductId && shopProduct(promoProductId)) {
      await clearAllWaiting(user.id);
      const product = shopProduct(promoProductId);
      const check = await validateDiscountForUser(text, user.id, { priceUsd: finalPriceUsd(product, (await getPricingRates()).tonUsd) });
      const limits = check.ok ? await checkDiscountLimits(text, user.id) : check;
      if (!check.ok || !limits.ok) {
        const reason = !check.ok ? check.reason : limits.reason;
        const msg = { expired: lang==='fa'?'❌ این کد تخفیف منقضی شده.':'❌ This code has expired.',
          exhausted: lang==='fa'?'❌ ظرفیت استفاده از این کد تموم شده.':'❌ This code is fully used.',
          perUser: lang==='fa'?'❌ قبلاً از این کد استفاده کردی.':'❌ You already used this code.',
          min: lang==='fa'?`❌ این کد برای خریدهای بالای $${check.minUsd} است.`:`❌ This code needs a purchase over $${check.minUsd}.`,
          not_yours: lang==='fa'?'❌ این کد تخفیف شخصی و مال کاربر دیگه‌ایه.':'❌ This is a personal code belonging to another user.',
          reserved: lang==='fa'?'❌ این کد برای یه سفارش در انتظار رزرو شده.':'❌ This code is reserved by a pending order.',
        }[reason] ?? (lang==='fa' ? '❌ این کد تخفیف معتبر نیست.' : '❌ This discount code is not valid.');
        await send({ text: msg });
        return send(await invoiceView(product, lang, 0, await getBalance(user.id)));
      }
      const pct = check.percent;
      // Quota is NOT consumed here; only when the order is actually paid.
      await setPromoApplied(user.id, promoProductId, pct, text);
      await send({ text: lang==='fa' ? `✅ کد تخفیف ${pct}٪ اعمال شد.` : `✅ ${pct}% discount applied.` });
      return send(await invoiceView(shopProduct(promoProductId), lang, pct, await getBalance(user.id)));
    }
    if (promoProductId) {
      // Prompt was armed but its product no longer resolves: consume the
      // text as a discount-code attempt, never as a product search.
      await clearAllWaiting(user.id);
      return send({ text: lang==='fa' ? '❌ این کد تخفیف معتبر نیست.' : '❌ This discount code is not valid.', reply_markup: mainMenu(lang) });
    }
  }
  // An active custom-Stars prompt owns numeric input, even if a stale
  // search flag is also present: "500" there means 500 Stars, not a search
  // for products containing 500. Non-numeric text only falls back to
  // search when a search prompt is also armed (legacy stale state);
  // otherwise it stays in the Stars prompt with an error. Leaving the
  // section (back/home) or /start clears the prompt, after which plain
  // text is a product search by default (below).
  if (!command.startsWith('/') && !action && await getStarsWaiting(user.id)) {
    const normalized = text.replace(/[۰-۹]/g,(d)=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[,٬\s]/g,'');
    if (!/^\d+$/.test(normalized)) {
      if (await getSearchWaiting(user.id)) {
        await clearAllWaiting(user.id);
        if (/^PB-/i.test(text)) return send(trackOrderView(await getOrder(user.id, text), lang));
        return runSearch(text);
      }
      return send({ text: lang==='fa'?'❌ تعداد معتبر نیست. حداقل ۵۰ استارز بفرست، یا با دکمه‌های پایین برگرد.':'❌ Invalid amount. Minimum is 50 Stars, or go back with the buttons below.', reply_markup: { inline_keyboard: [navRow(lang, 'shop:tgsub:tg-stars')] } });
    }
    const amount = Number(normalized);
    const product = starsCustomProduct(amount);
    if (!product) return send({ text: lang==='fa'?'❌ تعداد معتبر نیست. حداقل ۵۰ استارز بفرست، یا با دکمه‌های پایین برگرد.':'❌ Invalid amount. Minimum is 50 Stars, or go back with the buttons below.', reply_markup: { inline_keyboard: [navRow(lang, 'shop:tgsub:tg-stars')] } });
    await clearAllWaiting(user.id);
    await recordRecentView(user.id, product.id);
    return send(await shopProductView(product, lang, await getBotUsername()));
  }
  if (!command.startsWith('/') && !action && await getSearchWaiting(user.id)) {
    await clearAllWaiting(user.id);
    if (/^PB-/i.test(text)) return send(trackOrderView(await getOrder(user.id, text), lang));
    return runSearch(text);
  }
  if (!command.startsWith('/') && !action && await getGiftCreateWaiting(user.id)) {
    const amount = parseAmount(text);
    if (!amount) return send({ text: lang==='fa' ? '❌ مبلغ معتبر نیست. یه عدد به تومان بفرست، حداقل ۱۰۰٬۰۰۰، یا با دکمه‌های پایین برگرد.' : '❌ Invalid amount. Send a number in Toman, minimum 100,000, or go back below.',
      reply_markup: { inline_keyboard: [navRow(lang, 'gift:create')] } });
    await clearAllWaiting(user.id);
    const r = await createGiftCardFromWallet(user.id, amount);
    if (!r.ok) return send({ text: r.code === 'INSUFFICIENT'
      ? (lang==='fa' ? `❌ موجودی کیف پولت کافی نیست. موجودی: ${(r.balance ?? 0).toLocaleString('en-US')} تومان` : `❌ Insufficient wallet balance: ${(r.balance ?? 0).toLocaleString('en-US')} Toman`)
      : (lang==='fa' ? '❌ ساخت کارت هدیه انجام نشد و چیزی از کیف پولت کم نشد. دوباره تلاش کن.' : '❌ Could not create the gift card; nothing was deducted. Try again.'),
      reply_markup: { inline_keyboard: [navRow(lang, 'gift')] } });
    return send({ text: lang==='fa'
      ? `🎁 کارت هدیه ساخته شد!\n\nکد: ${r.code}\nمبلغ: ${r.amountToman.toLocaleString('en-US')} تومان\nموجودی کیف پول: ${r.balance.toLocaleString('en-US')} تومان\n\nاین کد رو به دوستت بده؛ فقط یک‌بار و تا ${new Date(r.expiresAt).toISOString().slice(0,10)} قابل استفاده‌ست. خودت نمی‌تونی استفاده‌ش کنی.`
      : `🎁 Gift card created!\n\nCode: ${r.code}\nAmount: ${r.amountToman.toLocaleString('en-US')} Toman\nWallet balance: ${r.balance.toLocaleString('en-US')} Toman\n\nGive this code to your friend; single use, valid until ${new Date(r.expiresAt).toISOString().slice(0,10)}. You cannot redeem it yourself.`,
      reply_markup: { inline_keyboard: [navRow(lang, 'gift')] } });
  }
  if (!command.startsWith('/') && !action && await getGiftWaiting(user.id)) {
    await clearAllWaiting(user.id);
    const r = await redeemGiftCard(user.id, text);
    if (!r.ok) return send({ text: { INVALID: lang==='fa'?'❌ این کد کارت هدیه معتبر نیست.':'❌ Invalid gift card code.',
      USED: lang==='fa'?'❌ این کارت هدیه قبلاً استفاده شده.':'❌ This gift card was already used.',
      ALREADY_YOURS: lang==='fa'?'ℹ️ این کارت هدیه قبلاً به کیف پول خودت اضافه شده.':'ℹ️ Already redeemed to your wallet.',
      EXPIRED: lang==='fa'?'❌ این کارت هدیه منقضی شده.':'❌ This gift card has expired.',
      DISABLED: lang==='fa'?'🛠️ کارت هدیه موقتاً غیرفعاله.':'🛠️ Gift cards are temporarily disabled.', SELF: lang==='fa'?'ℹ️ کارتی که خودت ساختی رو نمی‌تونی استفاده کنی؛ کد رو به دوستت بده.':'ℹ️ You cannot redeem a card you created yourself; give the code to your friend.' }[r.code]
      ?? (lang==='fa'?'❌ ثبت کارت هدیه انجام نشد. دوباره تلاش کن.':'❌ Could not redeem. Try again.'), reply_markup: mainMenu(lang) });
    return send({ text: lang==='fa' ? `🎁 ${r.amountToman.toLocaleString('en-US')} تومان به کیف پولت اضافه شد. موجودی: ${r.balance.toLocaleString('en-US')} تومان` : `🎁 ${r.amountToman.toLocaleString('en-US')} Toman added to your wallet. Balance: ${r.balance.toLocaleString('en-US')} Toman`, reply_markup: mainMenu(lang) });
  }
  if (!command.startsWith('/') && !action && await getTicketWaiting(user.id)) {
    const waiting = await getTicketWaiting(user.id);
    await clearAllWaiting(user.id);
    if (!await featureOn('tickets')) return send(supportView(lang));
    const ticket = await createTicket(user, text, typeof waiting === 'string' ? waiting : null);
    if (!ticket) return send({ text: lang==='fa'?'❌ ثبت تیکت انجام نشد. دوباره تلاش کن.':'❌ Could not create the ticket. Try again.' });
    try { await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: `🎫 تیکت جدید ${ticket.id}\n👤 ${user.username?'@'+user.username:user.id} (${user.id})${ticket.orderId?`\n🧾 سفارش: ${ticket.orderId}`:''}\n${ticket.text}` }); } catch {}
    return send({ text: lang==='fa'?`✅ تیکتت ثبت شد: ${ticket.id}`:`✅ Ticket created: ${ticket.id}`, reply_markup: mainMenu(lang) });
  }
  if (!command.startsWith('/') && !action && await getTopupWaiting(user.id)) {
    const amount = parseAmount(text);
    if (!amount) return send({ text: lang==='fa'
      ? '❌ مبلغ معتبر نیست. یه عدد به تومان بفرست، حداقل ۱۰۰٬۰۰۰، یا با دکمه‌های پایین برگرد.'
      : '❌ Invalid amount. Send a number in Toman, minimum 100,000, or go back with the buttons below.',
      reply_markup: { inline_keyboard: [navRow(lang, 'addfunds')] } });
    await clearAllWaiting(user.id);
    const rate = await getUsdToman();
    const topup = await createTopup(user, amount, rate, rate ? starsForUsd(amount / rate) : null);
    if (!topup) return send({ text: lang==='fa' ? '❌ الان نمی‌تونم شارژ بسازم. یه کم دیگه تلاش کن.' : '❌ Could not create the top-up right now. Try again shortly.' });
    return send(topupInvoiceView(topup, lang, await getBalance(user.id)));
  }
  if (!command.startsWith('/') && !action && await getWatchWaiting(user.id)) {
    const asset = await getWatchWaiting(user.id);
    await clearAllWaiting(user.id);
    const target = Number(text.replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[,٬\s]/g, ''));
    if (!(target > 0)) return send({ text: lang==='fa' ? '❌ قیمت هدف معتبر نیست.' : '❌ Invalid target price.' });
    await addWatch(user.id, asset, target);
    return send(watchlistView(evaluateWatchlist(await getWatchlist(user.id), await currentPrices()), lang));
  }
  if (command === '/stop') {
    await setMarketingOptOut(user.id, true);
    return send({ text: lang==='fa' ? '🔕 پیام‌های تبلیغاتی خاموش شد. پیام‌های سفارش و پرداخت همچنان می‌رسن. برای روشن‌کردن دوباره /start رو بفرست.' : '🔕 Marketing messages are off. Order and payment messages still arrive. Send /start to turn them back on.' });
  }
  if (command === '/start' || command === '/menu') {
    if (command === '/start') {
      await setMarketingOptOut(user.id, false);
      const { referrerId, productId } = parseStartParam(text);
      await recordStart(user, referrerId);
      if (productId && shopProduct(productId)) {
        await recordRecentView(user.id, productId);
        return send(await shopProductView(shopProduct(productId), lang, await getBotUsername()));
      }
      if (!await onboardingSeen(user.id)) { await markOnboarded(user.id); return send(onboardingView(lang, user.first_name ?? '')); }
    }
    return menu();
  }
  // No prompt is active (e.g. after /start or leaving a section): plain
  // text in a private chat is a product search by default.
  if (payload.chat.type === 'private' && text && !command.startsWith('/') && !action) {
    return runSearch(text);
  }
  if (payload.chat.type === 'private') {
    return send({ text: t(lang).unknown, reply_markup: mainMenu(lang) });
  }
}
