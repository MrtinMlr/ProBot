import { api, tasks, InputFile } from 'sdk';
import {
  t, mainMenu, homeView, navRow, replyKeyboard, REPLY_ACTIONS, profileView, inviteView,
  channelsView, supportView, helpView, settingsView, shopView,
  addFundsView, purchasesView, topupsView, promoView,
  apiKeyView, infoView, topupInvoiceView, starsForUsd,
  shopTelegramView, shopTelegramStarsView, shopTelegramGramView, shopTelegramPremiumView, shopAiHubView, shopProductListView, shopCategoryView, searchPromptView, searchResultsView, popularView, trackOrderView, trackPromptView, faqView, cartView, watchlistView, ledgerView, maintenanceView, onboardingView, termsView, aboutView, favoritesView, ticketPromptView, ticketsView, renewalsView, shopProductView, spinView, giftCardView, giftPromptView, giftCreateView, giftCreatePromptView, vipView, systemStatusView, invoiceTextView, paymentSuccessView, paymentInstructionsView, starsInvoiceView, cardGozarOrderView, tonOrderView, usdtOrderView,
} from '../lib/menu.js';
import { getLang, getBotUsername } from '../lib/user.js';
import { parseReferrer, parseStartParam, recordStart, referralCount, referralStats, joinDate, listReferrals } from '../lib/referral.js';
import { createOrder, listOrders, listOrdersResult, getPromoWaiting, setPromoWaiting, getOrder, updateOrder, setPromoApplied, listAllOrders, rebuildOrderIndex, getTgTargetWaiting, setTgTargetWaiting, normalizeTelegramUsername, normalizeTonWallet, cancelSupersededPending, orderLabel, ensureOrderDisplayNumbers, cancelOrder, deactivateOrder, expirePendingOrders, expireAllPendingOrders, getOrderByRef, findOrderSummaryByRef } from '../lib/orders.js';
import { activateOrder, refundOrder, effectiveDiscount, effectiveDiscountInfo, notifyPendingTopup, notifyPendingOrder, notifyPaidOrder, checkoutWallet, checkoutSupport } from '../lib/checkout.js';
import { createCardGozarInvoice } from '../lib/cardgozar.js';
import { tonNanoForOrder, tonInvoicePatch, usdtMicroForOrder, usdtInvoicePatch } from '../lib/ton.js';
import { shopProduct, starsCustomProduct, gramCustomProduct, validateDiscountForUser, checkDiscountLimits, searchProducts, popularProducts, finalPriceUsd, createAdminDiscountCode, listAdminDiscountCodes, isStarsProduct, isTelegramProduct, isGramProduct, isPremiumProduct, isFixedTomanProduct, isCryptoProduct, normalizeCryptoWallet, shopProducts, shopCategory, groupOfBrand, aiSubcategory, aiHubSubcategories, telegramSubcategory, isNotified, SHOP_CATEGORIES, loadCatalog, } from '../lib/shop.js';
import { getCart, clearCart, getWatchlist, addWatch, evaluateWatchlist, getSearchWaiting, setSearchWaiting, getWatchWaiting, setWatchWaiting, getStarsWaiting, setStarsWaiting, getGramWaiting, setGramWaiting, registerKnownUser, listKnownUsers, firstSeen, maintenanceOn, setMaintenance, getRecentViewed, recordRecentView, setLastSearchQuery } from '../lib/extras.js';
import { currentPrices } from '../lib/rates.js';
import { invoiceView } from '../lib/menu.js';
import { ADMIN_CHAT_ID } from '../lib/config.js';
import { getWallet, getBalance, createTopup, creditTopup, parseAmount, normalizeDigits, getTopupWaiting, setTopupWaiting, claimChargeId, getTopup, updateTopup, isExpired, refundWallet, setWalletLocked, starsForTopupToman } from '../lib/wallet.js';
import { getUsdToman, getPricingRates } from '../lib/rates.js';
import { handleAdminCallback, handleAdminText, isAdminUser } from '../lib/adminpanel.js';
import { enqueueBroadcast, processNotificationQueue } from '../lib/reliability.js';
import { clearAllWaiting, clearLegacyWaiting } from '../lib/waiting.js';
import { getInputState } from '../lib/inputstate.js';
import { setMarketingOptOut, isMarketingOptedOut } from '../lib/marketing.js';
import { rateLimit, isBlacklisted, setBlacklisted, addAdminNote, listAdminNotes, listAuditLog, auditLog, onboardingSeen, markOnboarded, createTicket, listTickets, listUserTickets, updateTicket, getTicketWaiting, setTicketWaiting, featureFlags, setFeatureFlag, featureOn, spinStatus, spinWheel, redeemGiftCard, createGiftCard, createGiftCardFromWallet, listGiftCards, listUserGiftCards, setGiftWaiting, getGiftWaiting, setGiftCreateWaiting, getGiftCreateWaiting, vipStatus, setVip, systemStatus, orderInvoiceText, ordersCsv, usersCsv, listReferralCodes, listReferralEvents } from '../lib/features.js';

export default async function (payload) {
  const chatId = payload?.chat?.id;
  if (!chatId) return;
  // Buyer data (profile, balance, orders, gift codes, admin lists) must
  // never render in a group/channel: the shop only works in private chat.
  // successful_payment is always private, but keep it exempt so a payment
  // can never be dropped by this guard.
  if (payload.chat.type && payload.chat.type !== 'private' && !payload.successful_payment) return;
  const user = payload.from ?? {};
  const lang = await getLang(user);
  const text = (payload.text ?? '').trim();
  const command = text.split(/\s+/)[0].split('@')[0].toLowerCase();
  const send = (view) => view?.photo ? api.sendPhoto({ chat_id: chatId, ...view }) : api.sendMessage({ chat_id: chatId, ...view });
  await loadCatalog();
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
      return send({ text: fa ? '⚠️ این شارژ قبلاً پرداخت شده و پرداخت دوم دوباره شارژ نشد. برای برگشت استارز با پشتیبانی در تماس باش.' : '⚠️ This top-up was already paid; the second payment was not credited again. Contact support for a Stars refund.', reply_markup: mainMenu(lang, isAdminUser(user)) });
    }
    const validTopup = expected && payment.currency === 'XTR' && payment.total_amount === expected.stars
      && (expected.status === 'pending_payment' || expected.status === 'paid') && !isExpired(expected)
      && await claimChargeId(payment.telegram_payment_charge_id, expected.id);
    if (!validTopup) {
      const fa = lang === 'fa';
      // Money may have arrived for an expired/mismatched invoice: alert
      // admin once per charge (claim makes redelivery idempotent) so it
      // enters the manual-refund queue instead of vanishing silently.
      if (!expected && await claimChargeId(payment.telegram_payment_charge_id, payment.invoice_payload)) {
        try { await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: `🚨 پرداخت استارز شارژ بدون رکورد پیدا‌شده\n🧾 payload: ${payment.invoice_payload}\n⭐ ${payment.total_amount} Stars\n🆔 مشتری: ${user.id}${user.username ? ' @' + user.username : ''}\n🔖 charge: ${payment.telegram_payment_charge_id ?? '—'}\nنیازمند بررسی و بازپرداخت دستی استارز.` }); } catch {}
      }
      if (expected && expected.telegramPaymentChargeId !== payment.telegram_payment_charge_id
          && await claimChargeId(payment.telegram_payment_charge_id, payment.invoice_payload)) {
        await updateTopup(user.id, expected.id, { telegramPaymentChargeId: payment.telegram_payment_charge_id ?? null });
        try { await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: `🚨 پرداخت استارز شارژ ثبت نشد (منقضی/ناهماهنگ)\n🧾 ${payment.invoice_payload}\n⭐ ${payment.total_amount} Stars\n🆔 مشتری: ${user.id}${user.username ? ' @' + user.username : ''}\n🔖 charge: ${payment.telegram_payment_charge_id ?? '—'}\nنیازمند بررسی و بازپرداخت دستی استارز.` }); } catch {}
      }
      return send({ text: fa ? '❌ پرداخت با فاکتور مطابقت نداشت و شارژی ثبت نشد. ادمین خبردار شد؛ با پشتیبانی در تماس باش.' : '❌ Payment did not match the invoice; no credit was applied. Admin was alerted; contact support.', reply_markup: mainMenu(lang, isAdminUser(user)) });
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
    ].join('\n'), reply_markup: mainMenu(lang, isAdminUser(user)) });
  }
  if (payment) {
    const orderId = payment.invoice_payload;
    let order = orderId ? await getOrder(user.id, orderId) : null;
    if (order?.status === 'paid' && payment.telegram_payment_charge_id
        && order.telegramPaymentChargeId !== payment.telegram_payment_charge_id) {
      const fa = lang === 'fa';
      try { await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: `⚠️ پرداخت تکراری سفارش\n🧾 ${orderLabel(order)}\n🛍 ${order.nameFa}\n⭐ ${payment.total_amount} Stars\n🆔 مشتری: ${user.id}\nنیازمند بازپرداخت دستی استارز.` }); } catch {}
      return send({ text: fa ? '⚠️ این سفارش قبلاً پرداخت شده و پرداخت دوم ثبت نشد. برای برگشت استارز با پشتیبانی در تماس باش.' : '⚠️ This order was already paid; the second payment was not recorded. Contact support for a Stars refund.', reply_markup: mainMenu(lang, isAdminUser(user)) });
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
      return send({ text: fa ? '⚠️ پرداخت استارز دریافت شد ولی سفارشت پیدا نشد و چیزی ثبت نشد. ادمین خبردار شد؛ برای برگشت استارز با پشتیبانی در تماس باش.' : '⚠️ Stars payment received but your order was not found and nothing was recorded. Admin was alerted; contact support for a refund.', reply_markup: mainMenu(lang, isAdminUser(user)) });
    }
    if (!validOrder) {
      const fa = lang === 'fa';
      if (order.telegramPaymentChargeId !== payment.telegram_payment_charge_id
          && await claimChargeId(payment.telegram_payment_charge_id, order.id)) {
        await updateOrder(user.id, order.id, { telegramPaymentChargeId: payment.telegram_payment_charge_id ?? null });
        try { await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: `🚨 پرداخت استارز سفارش ثبت نشد (منقضی/ناهماهنگ)\n🧾 ${orderLabel(order)}\n🛍 ${order.nameFa}\n⭐ ${payment.total_amount} Stars\n🆔 مشتری: ${user.id}${user.username ? ' @' + user.username : ''}\n🔖 charge: ${payment.telegram_payment_charge_id ?? '—'}\nنیازمند بررسی و بازپرداخت دستی استارز.` }); } catch {}
      }
      return send({ text: fa ? '❌ پرداخت با فاکتور مطابقت نداشت و سفارش پرداخت‌شده ثبت نشد. ادمین خبردار شد؛ با پشتیبانی در تماس باش.' : '❌ Payment did not match the invoice; the order was not marked paid. Admin was alerted; contact support.', reply_markup: mainMenu(lang, isAdminUser(user)) });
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
        try { await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: `🚨 پرداخت استارز ثبت نشد\n🧾 ${orderLabel(order)}\n⭐ ${payment.total_amount} Stars\n🆔 مشتری: ${user.id}\nنیازمند بررسی دستی.` }); } catch {}
        return send({ text: fa ? '⚠️ پرداخت استارز دریافت شد ولی ثبت سفارش انجام نشد. ادمین خبردار شد؛ با پشتیبانی در تماس باش.' : '⚠️ Stars payment received but the order could not be recorded. Admin was alerted; contact support.', reply_markup: mainMenu(lang, isAdminUser(user)) });
      }
      // Admin notification: successful Stars payment only, once per order.
      if (!wasPaid) {
        try {
          await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: [
            '⭐ پرداخت موفق استارز',
            '',
            `🧾 شماره سفارش: ${orderLabel(order)}`,
            `🛍 محصول: ${order.nameFa}`,
            ...(order.targetWallet?[`👛 کیف پول مقصد: ${order.targetWallet}`]:order.targetUsername?[`👤 اکانت مقصد: @${order.targetUsername}`]:[]),
            `⭐ مبلغ: ${payment.total_amount} Stars`,
            `👤 مشتری: ${user.username ? '@' + user.username : (user.first_name ?? '—')}`,
            `🆔 شناسه مشتری: ${user.id}`,
          ].join('\n') });
        } catch { /* admin unreachable must not break customer confirmation */ }
      }
    }
    return send(paymentSuccessView(order,lang));
  }
  await registerKnownUser(user).catch(() => {});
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
    return api.sendPhoto({ chat_id: chatId, ...homeView(lang, user.first_name ?? '', isAdminUser(user)) });
  };

  const views = {
    shop: async () => shopView(lang, (await getRecentViewed(user.id)).map((id) => shopProduct(id)).filter(Boolean)),
    addfunds: async () => addFundsView(lang, await getBalance(user.id)),
    purchases: async () => { await ensureOrderDisplayNumbers().catch(() => 0); const r = await listOrdersResult(user.id); return purchasesView(r.error ? r.orders : await expirePendingOrders(user.id, r.orders), lang, r.error); },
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
    renewals: async () => { await ensureOrderDisplayNumbers().catch(() => 0); return renewalsView(await listOrders(user.id), lang); },
    spin: async () => spinView(await spinStatus(user.id), lang),
    gift: async () => giftCardView(lang, await getBalance(user.id), await listUserGiftCards(user.id).catch(() => [])),
    'gift:create': async () => giftCreateView(lang, await getBalance(user.id)),
    vip: async () => { const orders = await listOrders(user.id); const spent = orders.filter(o=>o.status==='paid').reduce((a,o)=>a+(o.priceToman??0),0); return vipView(await vipStatus(user.id, spent), lang); },
    status: async () => systemStatusView(systemStatus({ maintenance: await maintenanceOn(), usdToman: await getUsdToman().catch(()=>null), flags: await featureFlags() }), lang),
  };

  if (action === 'menu') return menu();
  if (!isAdmin && (action==='cart' && !await featureOn('cart')))
    return send({text:lang==='fa'?'🛠️ این بخش موقتاً غیرفعاله.':'🛠️ This section is temporarily disabled.',reply_markup:mainMenu(lang, isAdminUser(user))});
  if (action && views[action]) return send(await views[action]());

  const commands = {
'/shop': 'shop', '/catalog': 'shop', '/credit': 'addfunds', '/addfunds': 'addfunds',
    '/purchases': 'purchases', '/topups': 'topups', '/promo': 'promo',
'/apikey': 'apikey', '/info': 'info',
    '/profile': 'profile', '/invite': 'invite', '/channels': 'channels',
    '/support': 'support', '/settings': 'settings', '/help': 'help',
    '/faq': 'faq', '/search': 'search', '/popular': 'popular', '/cart': 'cart',
    '/watchlist': 'watchlist', '/ledger': 'ledger', '/terms': 'terms', '/about': 'about', '/favorites': 'favorites', '/ticket': 'ticket', '/renewals': 'renewals', '/spin': 'spin', '/gift': 'gift', '/vip': 'vip', '/status': 'status',
  };
  if (command === '/invoice') {
    const id = text.split(/\s+/)[1];
    if (!id) return send({ text: lang==='fa' ? 'استفاده: /invoice #1' : 'Usage: /invoice #1' });
    await ensureOrderDisplayNumbers().catch(() => 0);
    const order = await getOrderByRef(user.id, id);
    return send(invoiceTextView(order ? orderInvoiceText(order, lang) : null, id, lang));
  }
  if (command === '/track') {
    const id = text.split(/\s+/)[1];
    if (!id) { await setSearchWaiting(user.id); return send(trackPromptView(lang)); }
    await ensureOrderDisplayNumbers().catch(() => 0);
    const found = await getOrderByRef(user.id, id);
    return send(trackOrderView(found ? (await expirePendingOrders(user.id, [found]))[0] : null, lang));
  }
  if (isAdmin && command === '/admin') return send(await handleAdminCallback('adm:home', user, chatId));
  if (isAdmin && (command === '/stats' || command === '/orders' || command === '/broadcast' || command === '/refund' || command === '/activate' || command === '/cancel' || command === '/deactivate' || command === '/paid' || command === '/maintenance' || command === '/walletlock' || command === '/note' || command === '/notes' || command === '/blacklist' || command === '/audit' || command === '/tickets' || command === '/replyticket' || command === '/closeticket' || command === '/flag' || command === '/flags' || command === '/giftcard' || command === '/giftcards' || command === '/discountcode' || command === '/discountcodes' || command === '/vipgrant' || command === '/export' || command === '/rebuildindex' || command === '/links')) {
    const arg = text.slice(command.length).trim();
    if (command === '/walletlock') {
      const [uidRaw, stateRaw] = arg.split(/\s+/);
      const uid = Number(normalizeDigits(uidRaw));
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
      const allUsers=await listKnownUsers(); const users=[]; let skippedOptOut=0;
      for(const u of allUsers){if(await isMarketingOptedOut(u.id)){skippedOptOut++;continue;}users.push(u);}
      const q=await enqueueBroadcast(users,arg); await tasks.enqueue('notify',{}).catch(()=>null); await auditLog('admin.broadcast',user.id,{queued:q.queued,skippedOptOut,total:allUsers.length}).catch(()=>{});
      await processNotificationQueue(api,20); return send({text:`📣 پیام همگانی در صف قرار گرفت: ${q.queued} پیام.${skippedOptOut?` (${skippedOptOut} نفر به‌خاطر لغو پیام تبلیغاتی رد شدن)`:''}`});
    }
    if (command === '/paid') {
      // Manual payment confirmation (card / USDT / TON) for orders
      // and top-ups: /paid ORDER_ID [USER_ID] or /paid TU-... [USER_ID].
      const [targetId, uidRaw] = arg.split(/\s+/);
      if (!targetId) return send({ text: 'استفاده: /paid ORDER_ID [USER_ID] یا /paid TU-ID [USER_ID]' });
      if (/^TU-/i.test(targetId)) {
        let uid = Number(normalizeDigits(uidRaw)) || null;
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
      await ensureOrderDisplayNumbers().catch(() => 0);
      const all = await listAllOrders(2000);
      const summary = findOrderSummaryByRef(all, targetId);
      const uid = Number(normalizeDigits(uidRaw)) || summary?.userId;
      if (!uid || !summary) return send({ text: 'سفارش پیدا نشد. مثال: /paid #1' });
      const order = await getOrder(uid, summary.id);
      if (!order) return send({ text: 'سفارش پیدا نشد.' });
      if (order.status === 'paid') return send({ text: `ℹ️ سفارش ${orderLabel(order)} قبلاً پرداخت‌شده بود.` });
      if (order.status !== 'pending_payment') return send({ text: `❌ سفارش ${orderLabel(order)} وضعیت ${order.status} داره و قابل تأیید نیست.` });
      if (order.paymentMethod === 'stars') return send({ text: '❌ سفارش استارزی فقط با پرداخت خودکار استارز تأیید می‌شه، نه دستی.' });
      const updated = await updateOrder(uid, order.id, { status: 'paid', paidAt: Date.now(), paymentMethod: order.paymentMethod ?? 'manual' });
      if (!updated || updated.status !== 'paid') return send({ text: '❌ ثبت پرداخت انجام نشد.' });
      await auditLog('order.paid.manual', user.id, { orderId: order.id, uid, method: updated.paymentMethod }).catch(() => {});
      try { await api.sendMessage({ chat_id: uid, text: `✅ پرداختت تأیید شد و سفارشت ثبت شد. فعال‌سازی شروع می‌شود.\n🧾 ${orderLabel(order)}\n🛍 ${order.nameFa}` }); } catch {}
      return send({ text: `✅ پرداخت سفارش ${orderLabel(order)} تأیید شد. برای فعال‌سازی: /activate ${orderLabel(order)}` });
    }
    if (command === '/refund' || command === '/activate' || command === '/cancel' || command === '/deactivate') {
      const [orderId, uidRaw] = arg.split(/\s+/);
      await ensureOrderDisplayNumbers().catch(() => 0);
      const all = await listAllOrders(2000);
      const summary = orderId ? findOrderSummaryByRef(all, orderId) : null;
      const uid = Number(normalizeDigits(uidRaw)) || summary?.userId;
      if (!orderId || !uid || !summary) return send({ text: `استفاده: ${command} #1` });
      const order = await getOrder(uid, summary.id);
      if (!order) return send({ text: 'سفارش پیدا نشد.' });
      if (command === '/activate') {
        const r = await activateOrder(api, uid, order);
        if (!r.ok) return send({ text: `❌ فعال‌سازی انجام نشد (${r.code}). وضعیت سفارش: ${order.status}` });
        return send({ text: r.already ? `ℹ️ سفارش ${orderLabel(order)} قبلاً فعال شده بود؛ اعلان تکراری ارسال نشد.` : `✅ فعال‌سازی ${orderLabel(order)} ثبت شد.` });
      }
      if (command === '/cancel') {
        const r = await cancelOrder(uid, order.id, { by: 'admin' });
        if (!r.ok) return send({ text: r.code === 'EXPIRED' ? `⌛ سفارش ${orderLabel(order)} منقضی شده.` : r.code === 'NOT_PENDING' ? `❌ فقط سفارش در انتظار پرداخت لغو می‌شه؛ برای ${orderLabel(order)} از /deactivate یا /refund استفاده کن.` : `❌ لغو انجام نشد (${r.code}).` });
        await auditLog('order.cancel', user.id, { orderId: order.id, displayNo: r.order.displayNo ?? null }).catch(() => {});
        if (!r.already) { try { await api.sendMessage({ chat_id: uid, text: '❌ سفارش ' + orderLabel(r.order) + ' لغو شد.\n🛍 ' + r.order.nameFa }); } catch {} }
        return send({ text: r.already ? `ℹ️ سفارش ${orderLabel(order)} قبلاً لغو شده بود.` : `❌ سفارش ${orderLabel(order)} لغو شد.` });
      }
      if (command === '/deactivate') {
        const r = await deactivateOrder(uid, order.id, { by: 'admin' });
        if (!r.ok) return send({ text: r.code === 'NOT_PAID' ? `❌ فقط سفارش پرداخت‌شده غیرفعال می‌شه؛ برای ${orderLabel(order)} از /cancel استفاده کن.` : `❌ غیرفعال‌سازی انجام نشد (${r.code}).` });
        await auditLog('order.deactivate', user.id, { orderId: order.id, displayNo: r.order.displayNo ?? null }).catch(() => {});
        if (!r.already) { try { await api.sendMessage({ chat_id: uid, text: '⛔ سفارش ' + orderLabel(r.order) + ' غیرفعال شد. برای بررسی با پشتیبانی در تماس باش.\n🛍 ' + r.order.nameFa }); } catch {} }
        return send({ text: r.already ? `ℹ️ سفارش ${orderLabel(order)} قبلاً غیرفعال بود.` : `⛔ سفارش ${orderLabel(order)} غیرفعال شد.` });
      }
      const r = await refundOrder(api, uid, order);
      if (!r.ok) return send({ text: `❌ بازپرداخت انجام نشد (${r.code}). سفارش هنوز پرداخت‌شده است و می‌توانی دوباره تلاش کنی.` });
      return send({ text: r.already ? `ℹ️ سفارش ${orderLabel(order)} قبلاً بازپرداخت شده بود؛ مبلغ دوباره برنگشت.` : `↩️ بازپرداخت ${orderLabel(order)} انجام شد (${r.method === 'stars' ? 'استارز' : 'کیف پول'}).` });
    }
    if (command === '/note' || command === '/notes') {
      const [uidRaw, ...rest] = arg.split(/\s+/); const uid = Number(normalizeDigits(uidRaw));
      if (!uid) return send({ text: 'استفاده: /note USER_ID متن · /notes USER_ID' });
      if (command === '/note') { if (!rest.length) return send({ text: 'متن یادداشت خالیه.' });
        await addAdminNote(uid, rest.join(' '), user.id); await auditLog('admin.note', user.id, { uid });
        return send({ text: `📝 یادداشت برای کاربر ${uid} ثبت شد.` }); }
      const notes = await listAdminNotes(uid);
      return send({ text: notes.length ? notes.map(n=>`📝 ${new Date(n.at).toISOString().slice(0,10)} ${n.text}`).join('\n') : 'یادداشتی نیست.' });
    }
    if (command === '/blacklist') {
      const [uidRaw, stateRaw, ...rest] = arg.split(/\s+/); const uid = Number(normalizeDigits(uidRaw));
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
      const card = await createGiftCard(Number(normalizeDigits(amountRaw)), { expiresDays: Number(normalizeDigits(daysRaw)) || 90, note: rest.join(' '), by: user.id });
      if (!card) return send({ text: 'استفاده: /giftcard AMOUNT_TOMAN [DAYS] [note] (حداقل 100,000)' });
      return send({ text: `🎁 کارت هدیه ساخته شد\nکد: ${card.code}\nمبلغ: ${card.amountToman.toLocaleString('en-US')} تومان\nانقضا: ${new Date(card.expiresAt).toISOString().slice(0,10)}\nاین کد رو فقط به گیرنده بده؛ دیگه نشون داده نمی‌شه.` });
    }
    if (command === '/giftcards') {
      const list = await listGiftCards();
      return send({ text: list.length ? list.slice(0,20).map(x=>`🎁 ${x.amountToman.toLocaleString('en-US')} تومان · ${x.status}${x.redeemedBy?` · کاربر ${x.redeemedBy}`:''} · انقضا ${new Date(x.expiresAt).toISOString().slice(0,10)}`).join('\n') : 'کارت هدیه‌ای ساخته نشده.' });
    }
    if (command === '/discountcode') {
      const [code,percentRaw,daysRaw,maxUsesRaw]=arg.split(/\s+/);
      const entry=await createAdminDiscountCode({code,percent:Number(normalizeDigits(percentRaw)),days:Number(normalizeDigits(daysRaw))||30,maxUses:Number(normalizeDigits(maxUsesRaw))||0,perUserLimit:1,by:user.id});
      if(!entry)return send({text:'استفاده: /discountcode CODE PERCENT [DAYS] [MAX_USES]  مثال: /discountcode FIRST10 10 30 1'});
      await auditLog('admin.discount-code',user.id,{code:entry.code,percent:entry.percent});
      return send({text:`🏷️ کد تخفیف ساخته شد\nکد: ${entry.code}\nتخفیف: ${entry.percent}٪\nانقضا: ${entry.expiresAt?new Date(entry.expiresAt).toISOString().slice(0,10):'بدون انقضا'}\nسقف استفاده: ${entry.maxUses??'نامحدود'} · هر کاربر 1 بار`});
    }
    if (command === '/discountcodes') {
      const list=await listAdminDiscountCodes();
      return send({text:list.length?list.slice(0,30).map(x=>`🏷️ ${x.code} · ${x.percent}٪ · استفاده ${x.uses}${x.maxUses?'/'+x.maxUses:''}`).join('\n'):'کد تخفیفی ساخته نشده.'});
    }
    if (command === '/vipgrant') {
      const [uidRaw, daysRaw] = arg.split(/\s+/); const uid = Number(normalizeDigits(uidRaw));
      const rec = await setVip(uid, Number(normalizeDigits(daysRaw ?? 30)), user.id);
      if (!rec) return send({ text: 'استفاده: /vipgrant USER_ID DAYS (0 = لغو)' });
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
    if (command === '/links') {
      // Shareable deep links for Martin only (no share button in the shop):
      // brand_<id> opens that brand, list_<id> opens a product list.
      const bot = await getBotUsername();
      const link = (param) => `https://t.me/${bot}?start=${param}`;
      const lines = ['🔗 لینک‌های مستقیم (فقط برای تو؛ دکمه اشتراک‌گذاری توی فروشگاه نیست)', '',
        `💎 لیست گرام(تون): ${link('list_tg-ton')}`,
        `⭐ لیست استارز: ${link('list_tg-stars')}`,
        `✈️ لیست پریمیوم: ${link('list_tg-premium')}`,
        ...aiHubSubcategories().map(c=>`🔑 API ${c.nameFa}: ${link(`list_api-${c.id}`)}`),
        '', '🏷️ برندها:',
        ...SHOP_CATEGORIES.map(c=>`${c.icon} ${c.nameFa}: ${link(`brand_${c.id}`)}`)];
      return send({ text: lines.join('\n') });
    }
    await ensureOrderDisplayNumbers().catch(() => 0);
    const [indexedAll, users] = await Promise.all([listAllOrders(2000), listKnownUsers()]);
    const all = (await expireAllPendingOrders(indexedAll)).orders;
    if (command === '/orders' || arg === 'orders') {
      const lines = ['🧾 آخرین سفارش‌ها', ''];
      for (const o of all.slice(0, 20)) lines.push(`${orderLabel(o)} · ${o.nameFa} · ${o.priceToman ? o.priceToman.toLocaleString('en-US') + ' تومان' : '$' + o.priceUsd} · ${o.status} · کاربر ${o.userId}${o.username ? ' @' + o.username : ''} · مقصد: ${o.targetWallet ?? (o.targetUsername ? '@' + o.targetUsername : '—')}`);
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
      '', 'دستورها: /orders · /paid #1 · /broadcast متن · /refund #1 · /activate #1 · /cancel #1 · /deactivate #1 · /maintenance on|off · /walletlock USER_ID on|off · /giftcard AMOUNT · /vipgrant USER_ID DAYS · /export orders|users'].join('\n') });
  }
  if (!isAdmin && (command==='/cart' && !await featureOn('cart')))
    return send({text:lang==='fa'?'🛠️ این بخش موقتاً غیرفعاله.':'🛠️ This section is temporarily disabled.',reply_markup:mainMenu(lang, isAdminUser(user))});
  if (commands[command]) return send(await views[commands[command]]());

  const plainLimit=async(name,limit,windowMs)=>{if(isAdmin)return true;const rl=await rateLimit(user.id,name,limit,windowMs);if(rl.ok)return true;await send({text:lang==='fa'?'⏳ تلاش‌ها زیاده؛ کمی بعد دوباره تلاش کن.':'⏳ Too many attempts; try again later.',reply_markup:mainMenu(lang, isAdminUser(user))});return false;};
  // Global input-state guard (Martin, 2026-12-25): plain text is a product
  // search ONLY when no prompt is active. Arming any prompt writes one
  // authoritative input-state; here it wins over every legacy waiting flag,
  // so a stale search flag can never steal text from a ticket/gift/topup/
  // promo/target/Stars/watch prompt, and a lost legacy flag is re-armed
  // from the state instead of falling through to search. Commands and
  // menu taps already cleared the state above (navigation cancels prompts).
  let inputState = null;
  if (!command.startsWith('/') && !action && text) {
    inputState = await getInputState(user.id);
    if (inputState?.kind === 'none') {
      // Newest navigation cleared every prompt; a legacy flag that
      // survived the clear must not capture this text.
      await clearLegacyWaiting(user.id);
    } else if (inputState) {
      await clearLegacyWaiting(user.id);
      const rearm = {
        search: () => setSearchWaiting(user.id),
        ticket: () => setTicketWaiting(user.id, inputState.orderId ?? null),
        gift: () => setGiftWaiting(user.id),
        giftCreate: () => setGiftCreateWaiting(user.id),
        topup: () => setTopupWaiting(user.id),
        watch: () => setWatchWaiting(user.id, inputState.asset),
        promo: () => setPromoWaiting(user.id, inputState.productId),
        tgTarget: () => setTgTargetWaiting(user.id, inputState.value),
        stars: () => setStarsWaiting(user.id),
        gram: () => setGramWaiting(user.id),
      }[inputState.kind];
      if (rearm) await rearm();
    }
  }
  // Newest prompt wins outright: when an input-state exists, only its
  // branch may capture the text. Legacy flags are routing fallback only
  // for prompts armed before input-state existed; a stale Stars flag
  // must never beat a newer ticket prompt just because its branch is
  // checked first or its clear has not propagated yet.
  const promptIs = (kind) => !inputState || inputState.kind === kind;
  // Admin panel text prompts: only the admin's own input-state routes
  // here; a non-admin can never arm one (callbacks are guarded too).
  if (!command.startsWith('/') && !action && text && inputState?.kind === 'admin') {
    if (!isAdmin) { await clearAllWaiting(user.id); return send({ text: lang==='fa'?'⛔ این بخش فقط برای ادمینه.':'⛔ Admins only.', reply_markup: mainMenu(lang, isAdminUser(user)) }); }
    await clearLegacyWaiting(user.id);
    return send(await handleAdminText(inputState, text, user));
  }
  // An active discount-code prompt owns the next plain text, ahead of
  // every other prompt and the default product search: a code like
  // "Golden" must never be treated as a search query, even if a stale
  // search flag is also armed.
  if (!command.startsWith('/') && !action) {
    const tgWaiting=promptIs('tgTarget') ? await getTgTargetWaiting(user.id) : null;
    if(tgWaiting){
      const product=shopProduct(tgWaiting?.productId);
      const targetWallet=isCryptoProduct(product)?normalizeCryptoWallet(text):isGramProduct(product)?normalizeTonWallet(text):null;
      const target=targetWallet?null:normalizeTelegramUsername(text);
      if(!product||!tgWaiting?.method){await clearAllWaiting(user.id);return send({text:lang==='fa'?'❌ محصول پیدا نشد؛ دوباره از فروشگاه انتخاب کن.':'❌ Product not found.',reply_markup:mainMenu(lang, isAdminUser(user))});}
      if(!target&&!targetWallet)return send({text:isCryptoProduct(product)?(lang==='fa'?'❌ آدرس کیف پول معتبر نیست؛ آدرس مقصد رو بدون فاصله و دقیق بفرست.':'❌ Invalid wallet address; send the exact destination address with no spaces.'):isGramProduct(product)?(lang==='fa'?'❌ معتبر نیست. آیدی اکانت مورد نظر یا آدرس کیف پول مورد نظر را وارد کنید. مثال: @username یا آدرس کیف پول TON':'❌ Enter the target account username or wallet address.'):(lang==='fa'?'❌ آیدی معتبر نیست. آیدی باید با حرف شروع بشه و 5 تا 32 کاراکتر حرف، عدد یا _ داشته باشه. مثال: @username':'❌ Invalid username. Example: @username'),reply_markup:{inline_keyboard:[navRow(lang,`shop:order:${product.id}`)]}});
      await clearAllWaiting(user.id);
      // No second confirmation: a valid username goes straight to payment.
      if(user.id!==ADMIN_CHAT_ID && !await featureOn('shop'))
        return send({text:lang==='fa'?'🛠️ فروشگاه موقتاً غیرفعاله.':'🛠️ Shop is temporarily disabled.',reply_markup:mainMenu(lang, isAdminUser(user))});
      const method=tgWaiting.method;
      if(isCryptoProduct(product)&&!['card','wallet','cart:wallet','cart:support'].includes(method))
        return send({text:lang==='fa'?'🪙 ارز دیجیتال فقط با پرداخت ریالی (کارت‌به‌کارت یا کیف پول) فروخته می‌شه.':'🪙 Crypto is sold with rial payment only (card or wallet).',reply_markup:mainMenu(lang, isAdminUser(user))});
      if(isGramProduct(product)&&['ton','stars'].includes(method))
        return send({text:lang==='fa'?'💎 گرام(تون) با تون یا استارز قابل پرداخت نیست؛ از فروشگاه کارت‌به‌کارت، کیف پول یا تتر رو انتخاب کن.':'💎 Gram (TON) cannot be paid with TON or Stars.',reply_markup:mainMenu(lang, isAdminUser(user))});
      if(method==='trx')
        return send({text:lang==='fa'?'🔴 پرداخت با ترون (TRX) فعلاً حذف شده. از فروشگاه یه روش دیگه انتخاب کن؛ تتر روی شبکه TON خودکار فعاله.':'🔴 Tron (TRX) payment is removed for now. Pick another method; USDT on TON is automatic.',reply_markup:mainMenu(lang, isAdminUser(user))});
      if(method==='cart:wallet' || method==='cart:support'){
        const ids=await getCart(user.id);
        const items=ids.map(id=>shopProduct(id)).filter(Boolean);
        if(!ids.length) return send({text:lang==='fa'?'🛒 سبد خریدت خالیه.':'🛒 Your cart is empty.',reply_markup:mainMenu(lang, isAdminUser(user))});
        const cartRate=items.every(x=>isFixedTomanProduct(x)) ? null : await getPricingRates();
        const r=method==='cart:wallet'
          ? await checkoutWallet(user,ids,cartRate,{targetUsername:target,targetWallet})
          : await checkoutSupport(user,ids,cartRate,{targetUsername:target,targetWallet});
        if(!r.ok) return send({text:r.code==='INSUFFICIENT'
          ? (lang==='fa'?'❌ موجودی کیف پول برای همه سبد کافی نیست؛ چیزی کم نشد.':'❌ Wallet balance is not enough for the whole cart; nothing was charged.')
          : (lang==='fa'?'❌ خرید سبد انجام نشد و چیزی کم نشد. دوباره تلاش کن.':'❌ Cart checkout failed and nothing was charged. Try again.'),reply_markup:mainMenu(lang, isAdminUser(user))});
        if(method==='cart:wallet') for(const o of r.orders) await notifyPaidOrder(api,o,user);
        else for(const o of r.orders) await notifyPendingOrder(api,o,user);
        await clearCart(user.id);
        return send({text:[lang==='fa'?'✅ سفارش‌های سبد ثبت شدن':'✅ Cart orders created','',...r.orders.map(o=>`🧾 ${orderLabel(o)} · ${lang==='fa'?o.nameFa:o.nameEn}${o.targetUsername?` · @${o.targetUsername}`:''}`)].join('\n'),reply_markup:mainMenu(lang, isAdminUser(user))});
      }
      const rate=isFixedTomanProduct(product) && method!=='usdt' && !(isPremiumProduct(product) && ['ton','stars'].includes(method)) ? null : await getPricingRates();
      if(isPremiumProduct(product) && ((method==='stars'||method==='usdt') && !rate?.usdToman || method==='ton' && !rate?.tonToman))
        return send({text:lang==='fa'?'❌ نرخ لحظه‌ای برای این روش پرداخت در دسترس نیست؛ چند ثانیه بعد دوباره از فروشگاه بزن یا کارت‌به‌کارت/کیف پول رو انتخاب کن.':'❌ Live rate unavailable for this payment method; try again shortly.',reply_markup:mainMenu(lang, isAdminUser(user))});
      await cancelSupersededPending(user.id, product.id, target, method, targetWallet);
      if(method==='wallet'){
        const r=await checkoutWallet(user,[product.id],rate,{targetUsername:target,targetWallet});
        if(!r.ok) return send({text:r.code==='INSUFFICIENT'
          ? (lang==='fa'?'❌ موجودی کیف پولت کافی نیست؛ چیزی کم نشد. اول افزایش اعتبار بده یا روش دیگه‌ای انتخاب کن.':'❌ Wallet balance is insufficient; nothing was charged. Top up or pick another method.')
          : r.code==='PROMO_RESERVED'
          ? (lang==='fa'?'❌ کد تخفیف برای سفارش دیگه‌ای رزرو شده؛ چیزی کم نشد.':'❌ Discount code is reserved by another order; nothing was charged.')
          : (lang==='fa'?'❌ خرید انجام نشد و چیزی کم نشد. دوباره تلاش کن.':'❌ Purchase failed and nothing was charged. Try again.'),reply_markup:mainMenu(lang, isAdminUser(user))});
        await notifyPaidOrder(api,r.orders[0],user);
        return send(paymentSuccessView(r.orders[0],lang));
      }
      let info=await effectiveDiscountInfo(user.id,product.id);
      let order=await createOrder(user,product,rate,{paymentMethod:method,discount:info.percent,discountCode:info.code,targetUsername:target,targetWallet});
      if(!order && info.code){
        info=await effectiveDiscountInfo(user.id,product.id,{excludePromo:true});
        order=await createOrder(user,product,rate,{paymentMethod:method,discount:info.percent,discountCode:null,targetUsername:target,targetWallet});
      }
      if(!order) return send({text:isFixedTomanProduct(product)
        ? (lang==='fa'?'❌ سفارش ساخته نشد. چند ثانیه بعد دوباره از فروشگاه بزن.':'❌ Order could not be created. Try again shortly.')
        : (lang==='fa'?'❌ سفارش ساخته نشد؛ نرخ لحظه‌ای در دسترس نیست. چند ثانیه بعد دوباره از فروشگاه بزن.':'❌ Order could not be created; live rate unavailable. Try again shortly.'),reply_markup:mainMenu(lang, isAdminUser(user))});
      if(method==='card'){
        const inv=await createCardGozarInvoice({amountToman:order.priceToman,reference:order.id,description:`ProBot order ${order.id}`});
        if(inv.ok){
          const record=await updateOrder(user.id,order.id,{paymentMethod:'card',cardgozarInvoiceId:inv.invoiceId,cardgozarPaymentUrl:inv.paymentUrl,cardgozarAmountRials:inv.amountRials,cardgozarFinalAmountRials:inv.finalAmountRials,cardgozarError:null});
          return send(cardGozarOrderView(record??{...order,paymentMethod:'card',cardgozarInvoiceId:inv.invoiceId,cardgozarPaymentUrl:inv.paymentUrl,cardgozarAmountRials:inv.amountRials,cardgozarFinalAmountRials:inv.finalAmountRials,cardgozarError:null},lang));
        }
        try{await api.sendMessage({chat_id:ADMIN_CHAT_ID,text:`⚠️ ساخت لینک پرداخت کارت‌گذر ناموفق بود\n🧾 سفارش: ${order.id}\n👤 مشتری: ${user.username?'@'+user.username:user.id}\n❌ خطا: ${inv.code??'UNKNOWN'}${inv.status?` (HTTP ${inv.status})`:''}${inv.providerError?`\n📝 پیام درگاه: ${inv.providerError}`:''}`});}catch{}
        const record=await updateOrder(user.id,order.id,{paymentMethod:'card',cardgozarError:{code:inv.code,status:inv.status??null,providerCode:inv.providerCode??null,providerError:inv.providerError??null,at:Date.now()}});
        return send(cardGozarOrderView(record??order,lang));
      }
      if(method==='ton'){
        const patch=tonInvoicePatch(order, tonNanoForOrder(order,rate), rate);
        const record=patch ? await updateOrder(user.id,order.id,patch) : null;
        return send(tonOrderView(record ?? (patch?{...order,...patch}:order),lang));
      }
      if(method==='usdt'){
        const patch=usdtInvoicePatch(order, usdtMicroForOrder(order,rate), rate);
        const record=patch ? await updateOrder(user.id,order.id,patch) : null;
        return send(usdtOrderView(record ?? (patch?{...order,...patch}:order),lang));
      }
      if(method!=='stars') await notifyPendingOrder(api,order,user);
      return send(method==='stars' ? starsInvoiceView(order,lang) : paymentInstructionsView(order,method,lang));
    }
    const promoProductId = promptIs('promo') ? await getPromoWaiting(user.id) : null;
    if (promoProductId && shopProduct(promoProductId)) {
      if(!await plainLimit('promo-code',10,600000))return;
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
      return send({ text: lang==='fa' ? '❌ این کد تخفیف معتبر نیست.' : '❌ This discount code is not valid.', reply_markup: mainMenu(lang, isAdminUser(user)) });
    }
  }
  // An active custom-Stars prompt owns the next text, even if a stale
  // search flag is also present: "500" means 500 Stars, and non-numeric
  // text stays in the prompt with an error, never a search. Leaving the
  // section (back/home) or /start clears the prompt, after which plain
  // text is a product search by default (below).
  if (!command.startsWith('/') && !action && promptIs('stars') && await getStarsWaiting(user.id)) {
    const normalized = normalizeDigits(text).replace(/[,٬\s]/g,'');
    if (!/^\d+$/.test(normalized)) {
      return send({ text: lang==='fa'?'❌ تعداد معتبر نیست. حداقل 50 استارز بفرست، یا با دکمه‌های پایین برگرد.':'❌ Invalid amount. Minimum is 50 Stars, or go back with the buttons below.', reply_markup: { inline_keyboard: [navRow(lang, 'shop:tgsub:tg-stars')] } });
    }
    const amount = Number(normalized);
    const product = starsCustomProduct(amount);
    if (!product) return send({ text: lang==='fa'?'❌ تعداد معتبر نیست. حداقل 50 استارز بفرست، یا با دکمه‌های پایین برگرد.':'❌ Invalid amount. Minimum is 50 Stars, or go back with the buttons below.', reply_markup: { inline_keyboard: [navRow(lang, 'shop:tgsub:tg-stars')] } });
    await clearAllWaiting(user.id);
    await recordRecentView(user.id, product.id);
    return send(await shopProductView(product, lang, await getBotUsername()));
  }
  if (!command.startsWith('/') && !action && promptIs('gram') && await getGramWaiting(user.id)) {
    const normalized = normalizeDigits(text).replace(/[,٬\s]/g,'');
    const product = /^\d+$/.test(normalized) ? gramCustomProduct(Number(normalized)) : null;
    if (!product) return send({ text: lang==='fa'?'❌ تعداد معتبر نیست. حداقل 1 عدد گرام(تون) بفرست، یا با دکمه‌های پایین برگرد.':'❌ Invalid amount. Minimum is 1 Gram (TON), or go back below.', reply_markup: { inline_keyboard: [navRow(lang, 'shop:tgsub:tg-ton')] } });
    await clearAllWaiting(user.id);
    await recordRecentView(user.id, product.id);
    return send(await shopProductView(product, lang, await getBotUsername()));
  }
  if (!command.startsWith('/') && !action && promptIs('giftCreate') && await getGiftCreateWaiting(user.id)) {
    const amount = parseAmount(text);
    if (!amount) return send({ text: lang==='fa' ? '❌ مبلغ معتبر نیست. یه عدد به تومان بفرست، حداقل 100,000، یا با دکمه‌های پایین برگرد.' : '❌ Invalid amount. Send a number in Toman, minimum 100,000, or go back below.',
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
  if (!command.startsWith('/') && !action && promptIs('gift') && await getGiftWaiting(user.id)) {
    if(!await plainLimit('gift-code',10,600000))return;
    await clearAllWaiting(user.id);
    const r = await redeemGiftCard(user.id, text);
    if (!r.ok) return send({ text: { INVALID: lang==='fa'?'❌ این کد کارت هدیه معتبر نیست.':'❌ Invalid gift card code.',
      USED: lang==='fa'?'❌ این کارت هدیه قبلاً استفاده شده.':'❌ This gift card was already used.',
      ALREADY_YOURS: lang==='fa'?'ℹ️ این کارت هدیه قبلاً به کیف پول خودت اضافه شده.':'ℹ️ Already redeemed to your wallet.',
      EXPIRED: lang==='fa'?'❌ این کارت هدیه منقضی شده.':'❌ This gift card has expired.',
      DISABLED: lang==='fa'?'🛠️ کارت هدیه موقتاً غیرفعاله.':'🛠️ Gift cards are temporarily disabled.', SELF: lang==='fa'?'ℹ️ کارتی که خودت ساختی رو نمی‌تونی استفاده کنی؛ کد رو به دوستت بده.':'ℹ️ You cannot redeem a card you created yourself; give the code to your friend.' }[r.code]
      ?? (lang==='fa'?'❌ ثبت کارت هدیه انجام نشد. دوباره تلاش کن.':'❌ Could not redeem. Try again.'), reply_markup: mainMenu(lang, isAdminUser(user)) });
    return send({ text: lang==='fa' ? `🎁 ${r.amountToman.toLocaleString('en-US')} تومان به کیف پولت اضافه شد. موجودی: ${r.balance.toLocaleString('en-US')} تومان` : `🎁 ${r.amountToman.toLocaleString('en-US')} Toman added to your wallet. Balance: ${r.balance.toLocaleString('en-US')} Toman`, reply_markup: mainMenu(lang, isAdminUser(user)) });
  }
  if (!command.startsWith('/') && !action && promptIs('ticket') && await getTicketWaiting(user.id)) {
    if(!await plainLimit('ticket-create',10,3600000))return;
    const waiting = await getTicketWaiting(user.id);
    await clearAllWaiting(user.id);
    if (!await featureOn('tickets')) return send(supportView(lang));
    const ticket = await createTicket(user, text, typeof waiting === 'string' ? waiting : null);
    if (!ticket) return send({ text: lang==='fa'?'❌ ثبت تیکت انجام نشد. دوباره تلاش کن.':'❌ Could not create the ticket. Try again.' });
    // The first message is the admin notification; the second was the
    // user confirmation. When the admin opens a ticket both land in the
    // same chat, so keep only the first (with back/home buttons) and
    // skip the duplicate confirmation. Other users still get their own
    // confirmation with back/home instead of the full main menu.
    let adminNotified = false;
    try { await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: `🎫 تیکت جدید ${ticket.id}\n👤 ${user.username?'@'+user.username:user.id} (${user.id})${ticket.orderId?`\n🧾 سفارش: ${ticket.orderId}`:''}\n${ticket.text}`, reply_markup: { inline_keyboard: [navRow(lang, 'support')] } }); adminNotified = true; } catch {}
    if (adminNotified && user.id === ADMIN_CHAT_ID) return;
    return send({ text: lang==='fa'?`✅ تیکتت ثبت شد: ${ticket.id}`:`✅ Ticket created: ${ticket.id}`, reply_markup: { inline_keyboard: [navRow(lang, 'support')] } });
  }
  if (!command.startsWith('/') && !action && promptIs('topup') && await getTopupWaiting(user.id)) {
    const amount = parseAmount(text);
    if (!amount) return send({ text: lang==='fa'
      ? '❌ مبلغ معتبر نیست. یه عدد به تومان بفرست، حداقل 100,000، یا با دکمه‌های پایین برگرد.'
      : '❌ Invalid amount. Send a number in Toman, minimum 100,000, or go back with the buttons below.',
      reply_markup: { inline_keyboard: [navRow(lang, 'addfunds')] } });
    await clearAllWaiting(user.id);
    const rate = await getUsdToman();
    const topup = await createTopup(user, amount, rate, starsForTopupToman(amount));
    if (!topup) return send({ text: lang==='fa' ? '❌ الان نمی‌تونم شارژ بسازم. یه کم دیگه تلاش کن.' : '❌ Could not create the top-up right now. Try again shortly.' });
    return send(topupInvoiceView(topup, lang, await getBalance(user.id)));
  }
  if (!command.startsWith('/') && !action && promptIs('watch') && await getWatchWaiting(user.id)) {
    const asset = await getWatchWaiting(user.id);
    await clearAllWaiting(user.id);
    const target = Number(normalizeDigits(text).replace(/[,٬\s]/g, ''));
    if (!(target > 0)) return send({ text: lang==='fa' ? '❌ قیمت هدف معتبر نیست.' : '❌ Invalid target price.' });
    await addWatch(user.id, asset, target);
    return send(watchlistView(evaluateWatchlist(await getWatchlist(user.id), await currentPrices()), lang));
  }
  // Search prompt last among prompts: any other active prompt above has
  // already captured the text, so a stale search flag cannot steal it.
  if (!command.startsWith('/') && !action && promptIs('search') && await getSearchWaiting(user.id)) {
    if(!await plainLimit('search',30,60000))return;
    await clearAllWaiting(user.id);
    if (/^PB-/i.test(text) || /^#?[0-9۰-۹٠-٩]+$/.test(text)) { await ensureOrderDisplayNumbers().catch(() => 0); const found = await getOrderByRef(user.id, text); return send(trackOrderView(found ? (await expirePendingOrders(user.id, [found]))[0] : null, lang)); }
    return runSearch(text);
  }
  if (command === '/stop') {
    await setMarketingOptOut(user.id, true);
    return send({ text: lang==='fa' ? '🔕 پیام‌های تبلیغاتی خاموش شد. پیام‌های سفارش و پرداخت همچنان می‌رسن. برای روشن‌کردن دوباره /start رو بفرست.' : '🔕 Marketing messages are off. Order and payment messages still arrive. Send /start to turn them back on.' });
  }
  if (command === '/start' || command === '/menu') {
    if (command === '/start') {
      await setMarketingOptOut(user.id, false);
      const { referrerId, productId, brandId, listId } = parseStartParam(text);
      await recordStart(user, referrerId);
      if (productId && shopProduct(productId)) {
        await recordRecentView(user.id, productId);
        return send(await shopProductView(shopProduct(productId), lang, await getBotUsername()));
      }
      // Deep links (Martin, 2026-12-25): brand_<id> opens a brand's
      // product list (Telegram/API open their section screens),
      // list_tg-ton|tg-stars|tg-premium|api-<company> opens that list.
      if (listId === 'tg-ton') return send(await shopTelegramGramView(lang));
      if (listId === 'tg-stars') return send(await shopTelegramStarsView(lang));
      if (listId === 'tg-premium') return send(await shopTelegramPremiumView(lang));
      if (listId && telegramSubcategory(listId)) {
        const sc = telegramSubcategory(listId);
        return send(await shopProductListView(`${sc.icon} ${lang==='fa'?sc.nameFa:sc.name}`, shopProducts('telegram', sc.id), lang, 'shop:cat:telegram'));
      }
      if (listId?.startsWith('api-') && aiSubcategory(listId.slice(4))) {
        const sc = aiSubcategory(listId.slice(4));
        return send(await shopProductListView(`🔑 ${lang==='fa'?'کلید API':'API KEYS'} ${lang==='fa'?sc.nameFa:sc.name}`, shopProducts('aihub', sc.id), lang, 'shop:cat:aihub'));
      }
      if (brandId && shopCategory(brandId)) {
        const category = shopCategory(brandId);
        if (category.id === 'telegram') return send(shopTelegramView(lang));
        if (category.id === 'aihub') return send(await shopAiHubView(lang));
        if (shopProducts(category.id).length)
          return send(await shopProductListView(`${category.icon} ${lang==='fa'?(category.nameFa??category.name):category.name}`, shopProducts(category.id), lang, groupOfBrand(category.id)?`shop:group:${groupOfBrand(category.id).id}`:'shop'));
        return send(shopCategoryView(category, lang, await isNotified(category.id, user.id)));
      }
      if (!await onboardingSeen(user.id)) { await markOnboarded(user.id); return send(onboardingView(lang, user.first_name ?? '')); }
    }
    return menu();
  }
  // Direct order-id tracking, only when no prompt captured the text above.
  if (!command.startsWith('/') && !action && (/^PB-[A-Za-z0-9-]+$/i.test(text) || /^#\d+$/.test(text))) {
    await ensureOrderDisplayNumbers().catch(() => 0);
    const found = await getOrderByRef(user.id, text);
    return send(trackOrderView(found ? (await expirePendingOrders(user.id, [found]))[0] : null, lang));
  }
  // No prompt is active (e.g. after /start or leaving a section): plain
  // text in a private chat is a product search by default.
  if (payload.chat.type === 'private' && text && !command.startsWith('/') && !action) {
    if(!await plainLimit('search',30,60000))return;
    return runSearch(text);
  }
  if (payload.chat.type === 'private') {
    return send({ text: t(lang).unknown, reply_markup: mainMenu(lang, isAdminUser(user)) });
  }
}
