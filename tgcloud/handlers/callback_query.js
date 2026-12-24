import { api } from 'sdk';
import {
  t, mainMenu, homeView, navRow, profileView, inviteView, channelsView, supportView,
  helpView, settingsView, shopView, shopGroupView, shopCategoryView, shopAiHubView, shopTelegramView, shopTelegramStarsView, starsCustomPromptView, shopProductListView, shopProductView, replyKeyboard,
  addFundsView, purchasesView, invoiceView, promoPromptView, paymentInstructionsView, cardGozarOrderView, cardGozarTopupView, starsInvoiceView, starsStatusView, starsForUsd, topupsView, promoView,
  apiKeyView, infoView, topupCustomView, topupInvoiceView, topupStarsView, topupStatusView, topupInstructionsView,
  searchPromptView, searchResultsView, popularView, trackOrderView, faqView, cartView, watchlistView, watchTargetPromptView, ledgerView, maintenanceView, termsView, aboutView, favoritesView, ticketPromptView, ticketsView, renewalsView, reviewPickView, spinView, giftCardView, giftPromptView, giftCreateView, giftCreatePromptView, vipView, systemStatusView, invoiceTextView,
} from '../lib/menu.js';
import { getLang, setLang, getBotUsername } from '../lib/user.js';
import { referralCount, referralStats, joinDate, listReferrals } from '../lib/referral.js';
import { ratesView, rateCategoryView, RATE_CATEGORIES } from '../lib/rates.js';
import { shopCategory, shopGroup, groupOfBrand, aiSubcategory, shopProducts, shopProduct, isNotified, toggleNotify, popularProducts, isProductAvailable, telegramSubcategory, searchProducts } from '../lib/shop.js';
import { getCart, addToCart, removeFromCart, clearCart, getWatchlist, removeWatch, evaluateWatchlist, setSearchWaiting, setWatchWaiting, setStarsWaiting, registerKnownUser, firstSeen, maintenanceOn, loyaltyFor, toggleFavorite, getFavorites, getRecentViewed, recordRecentView, getLastSearchQuery } from '../lib/extras.js';
import { clearAllWaiting } from '../lib/waiting.js';
import { rateLimit, isBlacklisted, featureOn, addReview, setTicketWaiting, listUserTickets, spinStatus, spinWheel, setGiftWaiting, setGiftCreateWaiting, createGiftCardFromWallet, listUserGiftCards, vipStatus, systemStatus, featureFlags, orderInvoiceText, listReferralCodes, listReferralEvents } from '../lib/features.js';
import { currentPrices } from '../lib/rates.js';
import { ADMIN_CHAT_ID } from '../lib/config.js';
import { createOrder, listOrders, listOrdersResult, setPromoWaiting, getOrder, updateOrder, getPromoApplied } from '../lib/orders.js';
import { checkoutWallet, checkoutSupport, effectiveDiscount, effectiveDiscountInfo, notifyPendingOrder, notifyPendingTopup } from '../lib/checkout.js';
import { getUsdToman, getPricingRates } from '../lib/rates.js';
import { getWallet, getBalance, createTopup, getTopup, updateTopup, debitWallet, refundWallet, setTopupWaiting, TOPUP_PRESETS, isExpired } from '../lib/wallet.js';
import { cardGozarConfigured, createCardGozarInvoice, verifyCardGozarInvoice, confirmCardGozarOrder, confirmCardGozarTopup } from '../lib/cardgozar.js';
import { configStoreView, configPlanView, configSummaryView, configInvoiceView, configManualPayView, configPaidView, configStarsInvoiceView, configStarsStatusView, configMyServicesView, configServiceView, configOrderView, configRenewView, configLinkMessage, configErrorView, configStarsForToman } from '../lib/config_ui.js';
import { getConfigCatalog, validateConfigSelection, createConfigOrder, getConfigOrder, payConfigOrderWithWallet, getConfigService, getConfigPlan, getConfigServer, listConfigServices, getPrivateConfig, createConfigRenewalOrder, expireConfigOrdersForUser, expireConfigServicesForUser, ALLOWED_DURATIONS_DAYS, findConfigOrder, markConfigOrderPaid, refundConfigOrder, getConfigFlags, setConfigFlags, getConfigPlans, getConfigServers, getConfigDurations, getConfigVolumes, getPricingRules, getConfigAdminStats, listAllConfigOrders, listAllConfigServices, upsertConfigPlan, upsertConfigServer, upsertDurationOption, upsertVolumeOption, upsertPricingRule, removePricingRule, moveConfigPlan, getConfigOrderAdmin, getConfigServiceAdmin, rejectConfigOrder, cancelConfigOrder, revokeConfigService, restoreConfigService, reconcileConfigServerCapacity, findPricingRule, tierForVolumeGb } from '../lib/config_store.js';
import {
  adminConfigDashboardView, adminConfigPlansView, adminConfigPlanView, adminConfigPricesView, adminConfigPricePromptView,
  adminConfigServersView, adminConfigServerView, adminConfigOrdersView, adminConfigOrderView, adminConfigDeliverPromptView,
  adminConfigServicesView, adminConfigServiceView, adminConfigHistoryView, adminConfigPromptView, adminConfigErrorView,
  adminConfigForbiddenView, setCfgAdminWaiting,
} from '../lib/config_admin.js';

const cb = (text, data, style) => ({ text, callback_data: data, ...(style ? { style } : {}) });
async function profileStats(user) {
  const [w, orders, jd, fs] = await Promise.all([getWallet(user.id), listOrders(user.id), joinDate(user.id), firstSeen(user)]);
  const paid = orders.filter((o) => o.status === 'paid');
  return { balance: w.error ? null : w.balance, orders: orders.length, successfulOrders: paid.length,
    joinDate: jd ?? fs,
    spent: paid.reduce((a, o) => a + (o.priceToman ?? 0), 0) };
}
const cartItems = async (uid) => (await getCart(uid)).map((id) => shopProduct(id)).filter(Boolean);
const cartViewFor = async (user, lang) => {
  const items = await cartItems(user.id);
  const discounts = [];
  for (const p of items) discounts.push(await effectiveDiscount(user.id, p.id));
  return cartView(items, lang, await getBalance(user.id), discounts);
};
async function makeTopup(user, amount) {
  const rate = await getUsdToman();
  const stars = rate ? starsForUsd(amount / rate) : null;
  return createTopup(user, amount, rate, stars);
}


// Returns { record, error }: record always carries the payment link on
// success; on failure error holds the sanitized provider detail, the
// admin is told the real reason, and the user gets a retry button
// instead of a silent support fallback.
async function notifyCardGozarError(kind, record, user, error) {
  try {
    await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: [
      '⚠️ ساخت لینک پرداخت کارت‌گذر ناموفق بود', '',
      `🧾 ${kind === 'order' ? 'سفارش' : 'شارژ'}: ${record.id}`,
      `👤 مشتری: ${user.username ? '@' + user.username : user.id}`,
      `❌ خطا: ${error?.code ?? 'UNKNOWN'}${error?.status ? ` (HTTP ${error.status})` : ''}`,
      ...(error?.providerCode ? [`🔎 کد درگاه: ${error.providerCode}`] : []),
      ...(error?.providerError ? [`📝 پیام درگاه: ${error.providerError}`] : []),
      '', 'اگه خطا 401 بود کلید درگاه اشتباهه؛ 400 معمولاً یعنی کارت فعال توی پنل کارت‌گذر نیست.',
    ].join('\n') });
  } catch { /* admin unreachable must not break checkout */ }
}
async function updateWithRetry(fn) {
  // A created link must not vanish because one KV update lost a lock
  // race; that forced a second tap and a second invoice.
  for (let i = 0; i < 3; i++) { const r = await fn(); if (r) return r; }
  return null;
}
async function attachCardGozarOrder(order, user) {
  if (!order || order.status !== 'pending_payment' || !order.priceToman)
    return { record: null, error: { code: 'INVALID_ORDER' } };
  if (order.cardgozarInvoiceId && order.cardgozarPaymentUrl) return { record: order, error: null };
  const inv = await createCardGozarInvoice({
    amountToman: order.priceToman, reference: order.id,
    description: `ProBot order ${order.id}`,
  });
  if (!inv.ok) {
    await notifyCardGozarError('order', order, user, inv);
    const record = await updateOrder(user.id, order.id, {
      paymentMethod: 'card',
      cardgozarError: { code: inv.code, status: inv.status ?? null, providerCode: inv.providerCode ?? null, providerError: inv.providerError ?? null, at: Date.now() },
    });
    return { record: record ?? order, error: inv };
  }
  const record = await updateWithRetry(() => updateOrder(user.id, order.id, {
    paymentMethod: 'card', cardgozarInvoiceId: inv.invoiceId,
    cardgozarPaymentUrl: inv.paymentUrl, cardgozarAmountRials: inv.amountRials,
    cardgozarFinalAmountRials: inv.finalAmountRials, cardgozarError: null,
  }));
  return { record, error: record ? null : { code: 'UPDATE_FAILED' } };
}
async function attachCardGozarTopup(topup, user) {
  if (!topup || topup.status !== 'pending_payment')
    return { record: null, error: { code: 'INVALID_TOPUP' } };
  if (topup.cardgozarInvoiceId && topup.cardgozarPaymentUrl) return { record: topup, error: null };
  const inv = await createCardGozarInvoice({
    amountToman: topup.amountToman, reference: topup.id,
    description: `ProBot wallet top-up ${topup.id}`,
  });
  if (!inv.ok) {
    await notifyCardGozarError('topup', topup, user, inv);
    const record = await updateTopup(user.id, topup.id, {
      paymentMethod: 'card',
      cardgozarError: { code: inv.code, status: inv.status ?? null, providerCode: inv.providerCode ?? null, providerError: inv.providerError ?? null, at: Date.now() },
    });
    return { record: record ?? topup, error: inv };
  }
  const record = await updateWithRetry(() => updateTopup(user.id, topup.id, {
    paymentMethod: 'card', cardgozarInvoiceId: inv.invoiceId,
    cardgozarPaymentUrl: inv.paymentUrl, cardgozarAmountRials: inv.amountRials,
    cardgozarFinalAmountRials: inv.finalAmountRials, cardgozarError: null,
  }));
  return { record, error: record ? null : { code: 'UPDATE_FAILED' } };
}
async function notifyCardGozarPaid(kind, record, user) {
  try {
    await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: [
      kind === 'order' ? '✅ پرداخت کارت‌به‌کارت سفارش تأیید شد' : '✅ پرداخت کارت‌به‌کارت شارژ تأیید شد', '',
      `🧾 شماره: ${record.id}`,
      ...(kind === 'order' ? [`🛍 محصول: ${record.nameFa}`] : []),
      `💵 مبلغ: ${(kind === 'order' ? record.priceToman : record.amountToman).toLocaleString('en-US')} تومان`,
      `👤 مشتری: ${user.username ? '@' + user.username : (record.username ? '@' + record.username : '—')}`,
      `🆔 شناسه مشتری: ${record.userId}`,
    ].join('\n') });
  } catch { /* admin unreachable must not break payment confirmation */ }
}

export default async function (payload) {
  const data = typeof payload?.data === 'string' && payload.data.length <= 64 ? payload.data : null;
  if (!data || !payload?.from?.id) { if (payload?.id) await api.answerCallbackQuery({ callback_query_id: payload.id }); return; }
  const chatId = payload?.message?.chat?.id;
  const messageId = payload?.message?.message_id;
  if (payload?.id) await api.answerCallbackQuery({ callback_query_id: payload.id });
  if (!chatId || !messageId) return;
  const fromPhoto = Array.isArray(payload?.message?.photo);
  // Home is a photo message and sections are text: editMessageText cannot
  // touch a photo and captions cap at 1024 chars, so crossing between the
  // two replaces the message instead of editing it.
  const editMessageText = async (view) => {
    const { chat_id, message_id, ...v } = view;
    if (v.photo) {
      // editMessageMedia swaps the banner image itself (home/catalog/
      // profile/topup/support each have their own), not just the caption.
      try { return await api.editMessageMedia({ chat_id, message_id, media: { type: 'photo', media: v.photo, caption: v.caption, parse_mode: v.parse_mode }, reply_markup: v.reply_markup }); }
      catch { try { await api.deleteMessage({ chat_id, message_id }); } catch {} return api.sendPhoto({ chat_id, ...v }); }
    }
    if (fromPhoto) {
      try { await api.deleteMessage({ chat_id, message_id }); } catch {}
      return api.sendMessage({ chat_id, ...v });
    }
    return api.editMessageText({ chat_id, message_id, ...v });
  };
  const user = payload.from ?? {};
  let lang = await getLang(user);
  registerKnownUser(user);
  // Any menu tap cancels pending text prompts; prompt-opening callbacks
  // below set only their own flag again, keeping them mutually exclusive.
  await clearAllWaiting(user.id);
  if (user.id !== ADMIN_CHAT_ID && await isBlacklisted(user.id) && !['support','terms','about','menu','status'].includes(data)) {
    try { await editMessageText({ chat_id: chatId, message_id: messageId, text: lang==='fa'?'⛔ حسابت محدود شده. با پشتیبانی در تماس باش.':'⛔ Your account is restricted. Contact support.' }); } catch {}
    return;
  }
  if (user.id !== ADMIN_CHAT_ID && /^(shop:pay|shop:order|cart:checkout|topup:|card:check:|card:create:|vpn:pay|vpn:store:confirm|vpn:stars|vpn:config:get|vpn:renew:confirm|admin:vpn)/.test(data)) {
    const rl = await rateLimit(user.id, 'sensitive', 15, 60000);
    if (!rl.ok) { try { await editMessageText({ chat_id: chatId, message_id: messageId, text: lang==='fa'?'⏳ کمی آروم‌تر؛ چند ثانیه بعد دوباره تلاش کن.':'⏳ Slow down; try again shortly.' }); } catch {} return; }
  }
  if (user.id !== ADMIN_CHAT_ID && await maintenanceOn() && !['support','info','faq','help','channels','menu','lang:toggle','status'].includes(data) && !data.startsWith('faq:')) {
    try { await editMessageText({ chat_id: chatId, message_id: messageId, ...maintenanceView(lang) }); } catch {}
    return;
  }
  if (data === 'lang:toggle') lang = await setLang(user.id, lang === 'fa' ? 'en' : 'fa');

  const views = {
    rates: () => ratesView(lang),
    menu: () => homeView(lang, user.first_name ?? ''),
    shop: async () => shopView(lang, (await getRecentViewed(user.id)).map((id) => shopProduct(id)).filter(Boolean)),
    'shop:refresh': async () => shopView(lang, (await getRecentViewed(user.id)).map((id) => shopProduct(id)).filter(Boolean)),
    addfunds: async () => addFundsView(lang, await getBalance(user.id)),
    credit: async () => addFundsView(lang, await getBalance(user.id)),
    purchases: async () => { const r = await listOrdersResult(user.id); return purchasesView(r.orders, lang, r.error); },
    topups: async () => { const w = await getWallet(user.id); return topupsView(w.topups, lang, w.balance); },
    promo: async () => promoView(lang, await listReferralCodes(user.id)),
    apikey: () => apiKeyView(lang),
    info: () => infoView(lang),
    profile: async () => profileView(user, lang, await profileStats(user)),
    invite: async () => inviteView(await getBotUsername(), user.id, lang, await referralCount(user.id), await referralStats(user.id), await listReferrals(user.id), await listReferralEvents(user.id)),
    channels: () => channelsView(lang),
    support: () => supportView(lang),
    help: () => helpView(lang),
    settings: () => settingsView(lang),
    faq: () => faqView(lang),
    cart: async () => cartViewFor(user, lang),
    watchlist: async () => watchlistView(evaluateWatchlist(await getWatchlist(user.id), await currentPrices()), lang),
    ledger: async () => { const w = await getWallet(user.id); return ledgerView(w.ledger ?? [], w.balance, lang); },
    'shop:search': async () => { await setSearchWaiting(user.id); return searchPromptView(lang); },
    'shop:popular': () => popularView(popularProducts(), lang),
    'lang:toggle': () => settingsView(lang),
    terms: () => termsView(lang), about: () => aboutView(lang),
    favorites: () => favoritesView(user.id, lang, 'shop'),
    'favorites:profile': () => favoritesView(user.id, lang, 'profile'),
    ticket: async () => ticketsView(await listUserTickets(user.id), lang),
    'ticket:new': async () => { await setTicketWaiting(user.id); return ticketPromptView(lang); },
    renewals: async () => renewalsView(await listOrders(user.id), lang),
    spin: async () => spinView(await spinStatus(user.id), lang),
    gift: async () => giftCardView(lang, await getBalance(user.id), await listUserGiftCards(user.id).catch(() => [])),
    'gift:redeem': async () => { await setGiftWaiting(user.id); return giftPromptView(lang); },
    'gift:create': async () => giftCreateView(lang, await getBalance(user.id)),
    'gift:create:custom': async () => { await setGiftCreateWaiting(user.id); return giftCreatePromptView(lang); },
    vip: async () => { const orders = await listOrders(user.id); const spent = orders.filter(o=>o.status==='paid').reduce((a,o)=>a+(o.priceToman??0),0); return vipView(await vipStatus(user.id, spent), lang); },
    status: async () => systemStatusView(systemStatus({ maintenance: await maintenanceOn(), usdToman: await getUsdToman().catch(()=>null), flags: await featureFlags() }), lang),
    'vpn:store': async () => configStoreView(await getConfigCatalog(), lang),
    'vpn:my-services': async () => {
      // Fresh statuses first: expire this user's stale orders/services.
      await expireConfigOrdersForUser(user.id).catch(() => {});
      await expireConfigServicesForUser(user.id).catch(() => {});
      const cat = await getConfigCatalog();
      return configMyServicesView(await listConfigServices(user.id), cat.plans ?? [], cat.servers ?? [], lang);
    },
    noop: () => ({ text: '…', reply_markup: mainMenu(lang) }),
  };
  if (user.id !== ADMIN_CHAT_ID && ((data==='shop' && !await featureOn('shop')) || (data==='cart' && !await featureOn('cart')))) {
    try { await editMessageText({ chat_id: chatId, message_id: messageId, text: lang==='fa'?'🛠️ این بخش موقتاً غیرفعاله.':'🛠️ This section is temporarily disabled.', reply_markup: mainMenu(lang) }); } catch {}
    return;
  }
  const make = views[data];
  if (make) {
    // Refresh can re-render identical content; Telegram rejects that edit.
    try { await editMessageText({ chat_id: chatId, message_id: messageId, ...(await make()) }); } catch { /* unchanged */ }
    if (data === 'lang:toggle') {
      // Editing the inline message cannot replace the persistent reply
      // keyboard; Telegram only swaps it on a newly sent message.
      await api.sendMessage({ chat_id: chatId, text: t(lang).langChanged, reply_markup: replyKeyboard(lang) });
    }
    return;
  }
  const searchPageM = /^search:page:(\d+)$/.exec(data);
  if (searchPageM) {
    const query = await getLastSearchQuery(user.id);
    const v = query ? await searchResultsView(query, searchProducts(query, 500), lang, Number(searchPageM[1])) : searchPromptView(lang);
    try { await editMessageText({ chat_id: chatId, message_id: messageId, ...v }); } catch {}
    return;
  }
  let view=null;
  const giftCreateM = /^gift:create:(\d+)$/.exec(data);
  if (giftCreateM) {
    const r = await createGiftCardFromWallet(user.id, Number(giftCreateM[1]));
    view = r.ok
      ? { text: lang==='fa'
          ? `🎁 کارت هدیه ساخته شد!\n\nکد: ${r.code}\nمبلغ: ${r.amountToman.toLocaleString('en-US')} تومان\nموجودی کیف پول: ${r.balance.toLocaleString('en-US')} تومان\n\nاین کد رو به دوستت بده؛ فقط یک‌بار و تا ${new Date(r.expiresAt).toISOString().slice(0,10)} قابل استفاده‌ست. خودت نمی‌تونی استفاده‌ش کنی.`
          : `🎁 Gift card created!\n\nCode: ${r.code}\nAmount: ${r.amountToman.toLocaleString('en-US')} Toman\nWallet balance: ${r.balance.toLocaleString('en-US')} Toman\n\nGive this code to your friend; single use, valid until ${new Date(r.expiresAt).toISOString().slice(0,10)}. You cannot redeem it yourself.`,
          reply_markup: { inline_keyboard: [navRow(lang, 'gift')] } }
      : { text: r.code === 'INSUFFICIENT'
          ? (lang==='fa' ? `❌ موجودی کیف پولت کافی نیست. موجودی: ${(r.balance ?? 0).toLocaleString('en-US')} تومان` : `❌ Insufficient wallet balance: ${(r.balance ?? 0).toLocaleString('en-US')} Toman`)
          : (lang==='fa' ? '❌ ساخت کارت هدیه انجام نشد و چیزی از کیف پولت کم نشد. دوباره تلاش کن.' : '❌ Could not create the gift card; nothing was deducted. Try again.'),
          reply_markup: { inline_keyboard: [navRow(lang, 'gift:create')] } };
    try{await editMessageText({chat_id:chatId,message_id:messageId,...view});}catch{}
    return;
  }
  if (data === 'spin:go') {
    const r = await spinWheel(user.id);
    view = r.ok
      ? { text: r.percent > 0 ? (lang==='fa' ? `🎡 ${r.percent}٪ تخفیف بردی! روی خرید بعدی خودکار اعمال می‌شه.` : `🎡 You won ${r.percent}% off! It applies automatically to your next purchase.`) : (lang==='fa' ? '🎡 این بار تخفیفی نیومد. فردا دوباره بچرخون.' : '🎡 No discount this time. Spin again tomorrow.'),
          reply_markup: { inline_keyboard: [[cb(lang==='fa'?'🛍 کاتالوگ':'🛍 Catalog','shop','success')],navRow(lang,'profile')] } }
      : spinView(await spinStatus(user.id), lang);
    try{await editMessageText({chat_id:chatId,message_id:messageId,...view});}catch{}
    return;
  }
  const invoiceM=/^invoice:([A-Za-z0-9-]+)$/.exec(data);
  if (invoiceM) {
    const order = await getOrder(user.id, invoiceM[1]);
    view = invoiceTextView(order ? orderInvoiceText(order, lang) : null, invoiceM[1], lang);
    try{await editMessageText({chat_id:chatId,message_id:messageId,...view});}catch{}
    return;
  }
  const purchasesPage=/^purchases:(\d+)$/.exec(data);
  const topupsPage=/^topups:(\d+)$/.exec(data);
  const favToggle=/^fav:toggle:([a-z0-9_-]+)$/.exec(data);
  const reviewPick=/^review:pick:([a-z0-9_-]+)$/.exec(data);
  const reviewRate=/^review:([a-z0-9_-]+):([1-5])$/.exec(data);
  const faqM=/^faq:(\d+)$/.exec(data);
  const trackM=/^track:([A-Za-z0-9-]+)$/.exec(data);
  const cartAdd=/^cart:add:([a-z0-9_-]+)$/.exec(data);
  const cartRemove=/^cart:remove:(\d+)$/.exec(data);
  const watchAdd=/^watch:add:(USD|GOLD18|BTC|ETH|TON)$/.exec(data);
  const watchRemove=/^watch:remove:(USD|GOLD18|BTC|ETH|TON)$/.exec(data);
  if (purchasesPage) { const r=await listOrdersResult(user.id); view=purchasesView(r.orders, lang, r.error, Number(purchasesPage[1])); }
  else if (topupsPage) { const w=await getWallet(user.id); view=topupsView(w.topups, lang, w.balance, Number(topupsPage[1])); }
  else if (favToggle && shopProduct(favToggle[1])) {
    if (!await featureOn('favorites')) view={text:lang==='fa'?'❤️ علاقه‌مندی‌ها موقتاً غیرفعاله.':'❤️ Favorites are temporarily disabled.',reply_markup:mainMenu(lang)};
    else { const r=await toggleFavorite(user.id, favToggle[1]);
      view = r.ok ? await shopProductView(shopProduct(favToggle[1]), lang, await getBotUsername(), r.favorite)
        : {text:lang==='fa'?'❌ ذخیره علاقه‌مندی انجام نشد.':'❌ Could not save favorite.',reply_markup:mainMenu(lang)}; } }
  else if (reviewPick && shopProduct(reviewPick[1])) view=reviewPickView(shopProduct(reviewPick[1]), lang);
  else if (reviewRate && shopProduct(reviewRate[1])) {
    const orders=await listOrders(user.id);
    const bought=orders.some(o=>o.productId===reviewRate[1] && o.status==='paid');
    if (!await featureOn('reviews')) view={text:lang==='fa'?'⭐ امتیازدهی موقتاً غیرفعاله.':'⭐ Reviews are temporarily disabled.',reply_markup:mainMenu(lang)};
    else if (!bought) view={text:lang==='fa'?'⭐ فقط خریدارانی که این محصول رو پرداخت کردن می‌تونن امتیاز بدن.':'⭐ Only verified buyers can rate this product.',reply_markup:mainMenu(lang)};
    else { const r=await addReview(user.id, reviewRate[1], Number(reviewRate[2]));
      view={text:r?(lang==='fa'?`✅ امتیازت ثبت شد. میانگین محصول: ${r.average}/5 (${r.count} رأی)`:`✅ Rating saved. Product average: ${r.average}/5 (${r.count})`):(lang==='fa'?'❌ ثبت امتیاز انجام نشد.':'❌ Could not save rating.'),reply_markup:mainMenu(lang)}; } }
  else if (faqM) view=faqView(lang, Number(faqM[1]));
  else if (trackM) view=trackOrderView(await getOrder(user.id, trackM[1]), lang);
  else if (cartAdd && isProductAvailable(shopProduct(cartAdd[1]))) { const r=await addToCart(user.id, cartAdd[1]);
    view = r.error ? { text: lang==='fa'?'❌ سبد خرید موقتاً قابل ذخیره نیست. دوباره تلاش کن.':'❌ Cart could not be saved. Try again.', reply_markup:{inline_keyboard:[navRow(lang,'shop')]} }
      : await cartViewFor(user, lang); }
  else if (cartRemove) { await removeFromCart(user.id, Number(cartRemove[1])); view=await cartViewFor(user, lang); }
  else if (data==='cart:clear') { await clearCart(user.id); view=await cartView([], lang, await getBalance(user.id)); }
  else if (data==='cart:checkout:wallet' || data==='cart:checkout:support') {
    const ids=await getCart(user.id); const rate=await getPricingRates();
    if (!ids.length) view=await cartView([], lang, await getBalance(user.id));
    else {
      const r = data==='cart:checkout:wallet'
        ? await checkoutWallet(user, ids, rate)
        : await checkoutSupport(user, ids, rate);
      if (!r.ok) {
        // Cart is NOT cleared on failure; nothing was charged.
        const msg = { INSUFFICIENT: lang==='fa'?'❌ موجودی کیف پول برای همه سبد کافی نیست؛ چیزی کم نشد.':'❌ Wallet balance is not enough for the whole cart; nothing was charged.',
          UNAVAILABLE: lang==='fa'?'❌ یکی از محصولات سبد ناموجوده؛ سبد دست نخورده موند.':'❌ One cart item is unavailable; cart unchanged.',
          WALLET_LOCKED: lang==='fa'?'🔒 کیف پولت قفله؛ با پشتیبانی در تماس باش.':'🔒 Your wallet is locked; contact support.',
          DAILY_LIMIT: lang==='fa'?'❌ سقف خرج روزانه کیف پول پر شده.':'❌ Daily wallet spending limit reached.' }[r.code]
          ?? (lang==='fa'?'❌ خرید انجام نشد و چیزی کم نشد. دوباره تلاش کن.':'❌ Checkout failed and nothing was charged. Try again.');
        view={ text:msg, reply_markup:{inline_keyboard:[navRow(lang,'cart')]} };
      } else {
        if (data==='cart:checkout:support') for (const o of r.orders) await notifyPendingOrder(api, o, user);
        await clearCart(user.id);
        view={ text:[lang==='fa'?'✅ سفارش‌های سبد ثبت شدن':'✅ Cart orders created','',...r.orders.map(o=>`🧾 ${o.id} · ${lang==='fa'?o.nameFa:o.nameEn}`),'',
          data.endsWith('wallet')?(lang==='fa'?'از کیف پول پرداخت شد و فعال‌سازی شروع می‌شود.':'Paid from wallet; activation will start.'):(lang==='fa'?'شماره سفارش‌ها رو به پشتیبانی بفرست تا پرداخت رو تکمیل کنی.':'Send the order IDs to support to complete payment.')].join('\n'),
          reply_markup:{inline_keyboard:[navRow(lang,'purchases')]}};
      }
    }
  }
  else if (watchAdd) { await setWatchWaiting(user.id,watchAdd[1]); view=watchTargetPromptView(watchAdd[1],lang); }
  else if (watchRemove) { await removeWatch(user.id,watchRemove[1]); view=watchlistView(evaluateWatchlist(await getWatchlist(user.id),await currentPrices()),lang); }
  else if (data==='watch:check') view=watchlistView(evaluateWatchlist(await getWatchlist(user.id),await currentPrices()),lang);
  if (view) { try{await editMessageText({chat_id:chatId,message_id:messageId,...view});}catch{} return; }
  const rm = /^rates:(refresh:)?([a-z]+)$/.exec(data ?? '');
  if (rm && RATE_CATEGORIES.includes(rm[2])) {
    try { await editMessageText({ chat_id: chatId, message_id: messageId, ...(await rateCategoryView(rm[2], lang, !!rm[1])) }); } catch { /* unchanged */ }
    return;
  }
  const cardCreate=/^card:create:(order|topup):([A-Za-z0-9-]+)$/.exec(data??'');
  if(cardCreate){
    if(cardCreate[1]==='order'){
      const order=await getOrder(user.id,cardCreate[2]);
      if(!order || order.status!=='pending_payment' || isExpired(order) || !cardGozarConfigured())
        view=order?paymentInstructionsView(order,'card',lang):trackOrderView(null,lang);
      else { const { record } = await attachCardGozarOrder(order,user); view=cardGozarOrderView(record ?? order,lang); }
    } else {
      const topup=await getTopup(user.id,cardCreate[2]);
      if(!topup || topup.status!=='pending_payment' || isExpired(topup) || !cardGozarConfigured())
        view=topup?topupInstructionsView(topup,'card',lang):topupStatusView(null,lang,await getBalance(user.id));
      else { const { record } = await attachCardGozarTopup(topup,user); view=cardGozarTopupView(record ?? topup,lang,await getBalance(user.id)); }
    }
    try{await editMessageText({ chat_id: chatId, message_id: messageId, ...view });}catch{}
    return;
  }
  const cardCheck=/^card:check:(order|topup):([A-Za-z0-9-]+)$/.exec(data??'');
  if(cardCheck){
    const fa=lang==='fa';
    if(cardCheck[1]==='order'){
      let order=await getOrder(user.id,cardCheck[2]);
      if(!order || (!cardGozarConfigured() && order.status!=='paid')){
        view=order?paymentInstructionsView(order,'card',lang):trackOrderView(null,lang);
      } else if(order.status==='paid'){
        view=cardGozarOrderView(order,lang);
      } else if(isExpired(order) || !order.cardgozarInvoiceId || !order.priceToman){
        view=paymentInstructionsView(order,'card',lang);
      } else {
        const verification=await verifyCardGozarInvoice({
          invoiceId:order.cardgozarInvoiceId, reference:order.id, amountToman:order.priceToman,
        });
        const confirmed=await confirmCardGozarOrder(user.id,order,verification);
        order=confirmed.order ?? order;
        if(confirmed.newlyPaid) await notifyCardGozarPaid('order',order,user);
        view=cardGozarOrderView(order,lang,confirmed.ok?null:(fa?'⏳ پرداخت هنوز تأیید نشده. اگه تازه پرداخت کردی، چند دقیقه بعد دوباره بررسی کن.':'⏳ Payment is not verified yet. If you just paid, check again in a few minutes.'));
      }
    } else {
      let topup=await getTopup(user.id,cardCheck[2]);
      if(!topup || (!cardGozarConfigured() && topup.status!=='paid')){
        view=topup?topupInstructionsView(topup,'card',lang):topupStatusView(null,lang,await getBalance(user.id));
      } else if(topup.status==='paid'){
        view=cardGozarTopupView(topup,lang,await getBalance(user.id));
      } else if(isExpired(topup) || !topup.cardgozarInvoiceId){
        view=topupInstructionsView(topup,'card',lang);
      } else {
        const verification=await verifyCardGozarInvoice({
          invoiceId:topup.cardgozarInvoiceId, reference:topup.id, amountToman:topup.amountToman,
        });
        const confirmed=await confirmCardGozarTopup(user.id,topup,verification);
        topup=confirmed.topup ?? topup;
        if(confirmed.newlyPaid) await notifyCardGozarPaid('topup',topup,user);
        view=cardGozarTopupView(topup,lang,confirmed.balance ?? await getBalance(user.id),confirmed.ok?null:(fa?'⏳ پرداخت هنوز تأیید نشده. اگه تازه پرداخت کردی، چند دقیقه بعد دوباره بررسی کن.':'⏳ Payment is not verified yet. If you just paid, check again in a few minutes.'));
      }
    }
    try{await editMessageText({ chat_id: chatId, message_id: messageId, ...view });}catch{}
    return;
  }
  const tuAmt=/^topup:amount:(\d+)$/.exec(data??'');
  if(tuAmt || data==='topup:custom'){
    if(data==='topup:custom'){ await setTopupWaiting(user.id); view=topupCustomView(lang); }
    else if (!TOPUP_PRESETS.includes(Number(tuAmt[1]))) { view=addFundsView(lang,await getBalance(user.id)); }
    else { const topup=await makeTopup(user,Number(tuAmt[1])); view=topup?topupInvoiceView(topup,lang,await getBalance(user.id)):addFundsView(lang,await getBalance(user.id)); }
    try{await editMessageText({ chat_id: chatId, message_id: messageId, ...view });}catch{}
    return;
  }
  const tuStars=/^topup:stars:(pay|status|cancel):([A-Za-z0-9-]+)$/.exec(data??'');
  if(tuStars){
    let topup=await getTopup(user.id,tuStars[2]);
    if(tuStars[1]==='pay' && topup && topup.status==='pending_payment' && !isExpired(topup) && topup.stars){
      await api.sendInvoice({ chat_id: chatId,
        title: lang==='fa'?'افزایش اعتبار با استارز':'Wallet top-up with Stars',
        description: `${lang==='fa'?'شارژ کیف پول':'Wallet top-up'} · ${topup.id}`,
        payload: topup.id, provider_token: '', currency: 'XTR',
        prices: [{ label: lang==='fa'?'استارز تلگرام':'Telegram Stars', amount: topup.stars }] });
      return;
    }
    if(tuStars[1]==='cancel' && topup && topup.status==='pending_payment')
      topup=await updateTopup(user.id,topup.id,{status:'cancelled',cancelledAt:Date.now()});
    view=topupStatusView(topup,lang,await getBalance(user.id));
    try{await editMessageText({ chat_id: chatId, message_id: messageId, ...view });}catch{}
    return;
  }
  const tuPay=/^topup:pay:(card|stars|usdt|ton|trx):([A-Za-z0-9-]+)$/.exec(data??'');
  if(tuPay){
    let topup=await getTopup(user.id,tuPay[2]);
    if(!topup) return;
    if(topup.status!=='pending_payment' || isExpired(topup)) return;
    const firstManualChoice = !topup.paymentMethod;
    topup=await updateTopup(user.id,topup.id,{paymentMethod:tuPay[1]});
    if(!topup) return;
    if(tuPay[1]==='card' && cardGozarConfigured()){
      const { record } = await attachCardGozarTopup(topup,user);
      view=cardGozarTopupView(record ?? topup,lang,await getBalance(user.id));
    } else {
      if(tuPay[1]!=='stars' && firstManualChoice) await notifyPendingTopup(api, topup, user);
      view=tuPay[1]==='stars' ? topupStarsView(topup,lang) : topupInstructionsView(topup,tuPay[1],lang);
    }
    try{await editMessageText({ chat_id: chatId, message_id: messageId, ...view });}catch{}
    return;
  }
  // ---- Config store (Phase 3): vpn:* callbacks, separate from shop:* ----
  // Selection never creates an order; Confirm re-validates server-side
  // and creates it, then the shared payment rails take over.
  if ((data ?? '').startsWith('vpn:')) {
    const vpnRender = async (view) => { try { await editMessageText({ chat_id: chatId, message_id: messageId, ...view }); } catch {} };
    const vpnFail = async (code, back) => vpnRender(configErrorView(code, lang, back));
    const planM = /^vpn:store:plan:([a-z0-9-]+)(?::(\d+))?(?::(\d+))?$/.exec(data);
    const durM = /^vpn:store:duration:([a-z0-9-]+):(\d+)$/.exec(data);
    const volM = /^vpn:store:volume:([a-z0-9-]+):(\d+):(\d+)$/.exec(data);
    const sumM = /^vpn:store:summary:([a-z0-9-]+):(\d+):(\d+):([a-z0-9-]+)$/.exec(data);
    const confirmM = /^vpn:store:confirm:([a-z0-9-]+):(\d+):(\d+):([a-z0-9-]+)$/.exec(data);
    const orderM = /^vpn:order:([A-Za-z0-9-]+)$/.exec(data);
    const payWalletM = /^vpn:pay:wallet:([A-Za-z0-9-]+)$/.exec(data);
    const payManualM = /^vpn:pay:manual:([A-Za-z0-9-]+)$/.exec(data);
    const payStarsM = /^vpn:pay:stars:([A-Za-z0-9-]+)$/.exec(data);
    const starsPayM = /^vpn:stars:pay:([A-Za-z0-9-]+)$/.exec(data);
    const starsStatusM = /^vpn:stars:status:([A-Za-z0-9-]+)$/.exec(data);
    const serviceM = /^vpn:service:([A-Za-z0-9-]+)$/.exec(data);
    const configGetM = /^vpn:config:get:([A-Za-z0-9-]+)$/.exec(data);
    const renewM = /^vpn:renew:([A-Za-z0-9-]+)$/.exec(data);
    const renewConfirmM = /^vpn:renew:confirm:([A-Za-z0-9-]+):(\d+)$/.exec(data);
    if (planM || durM || volM) {
      const cat = await getConfigCatalog();
      const planId = (planM ?? durM ?? volM)[1];
      const days = Number((durM ?? volM)?.[2] ?? planM?.[2] ?? NaN) || null;
      const gb = Number((volM)?.[3] ?? planM?.[3] ?? NaN) || null;
      await vpnRender(configPlanView(cat, planId, days, gb, lang));
      return;
    }
    if (sumM) {
      const sel = { planId: sumM[1], durationDays: Number(sumM[2]), volumeGb: Number(sumM[3]), location: sumM[4] };
      const v = await validateConfigSelection(sel);
      if (!v.ok) { await vpnFail(v.code, `vpn:store:plan:${sel.planId}:${sel.durationDays}:${sel.volumeGb}`); return; }
      await vpnRender(configSummaryView(v, lang));
      return;
    }
    if (confirmM) {
      const sel = { planId: confirmM[1], durationDays: Number(confirmM[2]), volumeGb: Number(confirmM[3]), location: confirmM[4] };
      const key = `vpn:${user.id}:${sel.planId}:${sel.durationDays}:${sel.volumeGb}:${sel.location}:${Math.floor(Date.now() / 60000)}`;
      const r = await createConfigOrder(user, sel, { idempotencyKey: key });
      if (!r.ok) { await vpnFail(r.code, `vpn:store:plan:${sel.planId}:${sel.durationDays}:${sel.volumeGb}`); return; }
      await vpnRender(configInvoiceView(r.order, lang, await getBalance(user.id)));
      return;
    }
    if (orderM) {
      const order = await getConfigOrder(user.id, orderM[1]);
      if (!order) { await vpnFail('NOT_FOUND', 'vpn:my-services'); return; }
      await vpnRender(order.status === 'pending_payment'
        ? configInvoiceView(order, lang, await getBalance(user.id))
        : configOrderView(order, lang));
      return;
    }
    if (payWalletM) {
      const r = await payConfigOrderWithWallet(user.id, payWalletM[1]);
      if (r.ok) { await vpnRender(configPaidView(r.order, lang)); return; }
      const order = await getConfigOrder(user.id, payWalletM[1]);
      if (!order) { await vpnFail('NOT_FOUND', 'vpn:my-services'); return; }
      if (r.code === 'INSUFFICIENT') { await vpnRender(configInvoiceView(order, lang, await getBalance(user.id))); return; }
      if (r.code === 'NOT_PAYABLE') { await vpnRender(configOrderView(order, lang)); return; }
      await vpnFail(r.code, `vpn:order:${order.id}`);
      return;
    }
    if (payManualM) {
      const order = await getConfigOrder(user.id, payManualM[1]);
      if (!order || order.status !== 'pending_payment') { await vpnFail(order ? 'NOT_PAYABLE' : 'NOT_FOUND', 'vpn:my-services'); return; }
      try {
        await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: [
          '🧾 سفارش کانفیگ جدید در انتظار پرداخت دستی', '',
          `🧾 شماره سفارش: ${order.id}`,
          `🛍 پلن: ${order.selection?.planNameFa ?? order.selection?.planId}`,
          `💵 مبلغ: ${(order.selection?.priceToman ?? 0).toLocaleString('en-US')} تومان`,
          `👤 مشتری: ${user.username ? '@' + user.username : (user.first_name ?? '—')}`,
          `🆔 شناسه مشتری: ${user.id}`,
          '', `بعد از دریافت پول: /paid ${order.id}`,
        ].join('\n') });
      } catch { /* admin unreachable must not break the customer view */ }
      await vpnRender(configManualPayView(order, lang));
      return;
    }
    if (payStarsM) {
      const order = await getConfigOrder(user.id, payStarsM[1]);
      if (!order || order.status !== 'pending_payment') { await vpnFail(order ? 'NOT_PAYABLE' : 'NOT_FOUND', 'vpn:my-services'); return; }
      await vpnRender(configStarsInvoiceView(order, configStarsForToman(order.selection?.priceToman), lang));
      return;
    }
    if (starsPayM) {
      const order = await getConfigOrder(user.id, starsPayM[1]);
      if (order && order.status === 'pending_payment' && !isExpired(order)) {
        const stars = configStarsForToman(order.selection?.priceToman);
        await api.sendInvoice({ chat_id: chatId,
          title: lang === 'fa' ? 'پرداخت کانفیگ با استارز تلگرام' : 'Config payment with Telegram Stars',
          description: `${lang === 'fa' ? order.selection?.planNameFa : order.selection?.planNameEn} · ${order.id}`,
          payload: order.id, provider_token: '', currency: 'XTR',
          prices: [{ label: lang === 'fa' ? 'استارز تلگرام' : 'Telegram Stars', amount: stars }] });
      }
      return;
    }
    if (starsStatusM) {
      const order = await getConfigOrder(user.id, starsStatusM[1]);
      await vpnRender(configStarsStatusView(order, lang));
      return;
    }
    if (serviceM) {
      const service = await getConfigService(user.id, serviceM[1]);
      if (!service) { await vpnFail('NOT_FOUND', 'vpn:my-services'); return; }
      // Strip the secret before rendering: the view only gets safe fields.
      const { configLink, ...safe } = service;
      void configLink;
      const plan = await getConfigPlan(safe.planId);
      const server = await getConfigServer(safe.serverId);
      await vpnRender(configServiceView(safe, plan, server, lang));
      return;
    }
    if (configGetM) {
      // The link is sent only in a private chat, as a separate message.
      const chatType = payload?.message?.chat?.type;
      if (chatType && chatType !== 'private') {
        await vpnRender({ text: lang === 'fa' ? '🔐 لینک کانفیگ فقط در چت خصوصی با ربات فرستاده می‌شود.' : '🔐 The config link is only sent in a private chat with the bot.', reply_markup: { inline_keyboard: [navRow(lang, `vpn:service:${configGetM[1]}`)] } });
        return;
      }
      const priv = await getPrivateConfig(user.id, configGetM[1]);
      if (!priv.ok) { await vpnFail(priv.code, `vpn:service:${configGetM[1]}`); return; }
      try { await api.sendMessage({ chat_id: chatId, ...configLinkMessage(priv.configLink, priv.expiresAt, lang) }); } catch { await vpnFail('STORE_ERROR', `vpn:service:${configGetM[1]}`); return; }
      await vpnRender({ text: lang === 'fa' ? '✅ لینک کانفیگ در پیام جداگانه فرستاده شد.' : '✅ The config link was sent in a separate message.', reply_markup: { inline_keyboard: [navRow(lang, `vpn:service:${configGetM[1]}`)] } });
      return;
    }
    if (renewM) {
      const service = await getConfigService(user.id, renewM[1]);
      if (!service) { await vpnFail('NOT_FOUND', 'vpn:my-services'); return; }
      if (service.status !== 'active' && service.status !== 'expired') { await vpnFail('SERVICE_NOT_RENEWABLE', `vpn:service:${service.id}`); return; }
      const options = [];
      for (const d of ALLOWED_DURATIONS_DAYS) {
        const v = await validateConfigSelection({ planId: service.planId, volumeGb: service.volumeGbInitial, durationDays: d, location: service.serverId });
        if (v.ok) options.push({ durationDays: d, priceToman: v.priceToman });
      }
      const plan = await getConfigPlan(service.planId);
      await vpnRender(configRenewView(service, plan, options, lang));
      return;
    }
    if (renewConfirmM) {
      const key = `vpn:renew:${user.id}:${renewConfirmM[1]}:${renewConfirmM[2]}:${Math.floor(Date.now() / 60000)}`;
      const r = await createConfigRenewalOrder(user, renewConfirmM[1], Number(renewConfirmM[2]), { idempotencyKey: key });
      if (!r.ok) { await vpnFail(r.code, `vpn:service:${renewConfirmM[1]}`); return; }
      await vpnRender(configInvoiceView(r.order, lang, await getBalance(user.id)));
      return;
    }
    return; // unknown vpn:* callback: render nothing
  }

  // ---- Config admin panel (Phase 4): admin:vpn:* callbacks ----
  // Server-side admin only: every action here re-checks ADMIN_CHAT_ID,
  // and the store functions check it again. A normal user only ever
  // sees the forbidden view; nothing is rendered and nothing changes.
  if ((data ?? '').startsWith('admin:vpn')) {
    const aRender = async (view) => { try { await editMessageText({ chat_id: chatId, message_id: messageId, ...view }); } catch {} };
    if (user.id !== ADMIN_CHAT_ID) { await aRender(adminConfigForbiddenView(lang)); return; }
    const dashM = /^admin:vpn(?::dashboard)?$/.exec(data);
    const salesM = /^admin:vpn:sales:(on|off)$/.exec(data);
    const plansM = data === 'admin:vpn:plans';
    const planM = /^admin:vpn:plan:([a-z0-9-]+)$/.exec(data);
    const planNewM = data === 'admin:vpn:plan:new';
    const planToggleM = /^admin:vpn:plan:toggle:([a-z0-9-]+)$/.exec(data);
    const planArchiveM = /^admin:vpn:plan:archive:([a-z0-9-]+)$/.exec(data);
    const planUnarchiveM = /^admin:vpn:plan:unarchive:([a-z0-9-]+)$/.exec(data);
    const planMoveM = /^admin:vpn:plan:(up|down):([a-z0-9-]+)$/.exec(data);
    const planLocModeM = /^admin:vpn:plan:locmode:([a-z0-9-]+):(all|selected|none)$/.exec(data);
    const planLocM = /^admin:vpn:plan:loc:([a-z0-9-]+):([a-z0-9-]+)$/.exec(data);
    const planDurM = /^admin:vpn:plan:dur:([a-z0-9-]+):(\d+)$/.exec(data);
    const planDurPopM = /^admin:vpn:plan:durpop:([a-z0-9-]+)$/.exec(data);
    const planVolM = /^admin:vpn:plan:vol:([a-z0-9-]+):(\d+)$/.exec(data);
    const planEditM = /^admin:vpn:plan:edit:(name|icon|devices):([a-z0-9-]+)$/.exec(data);
    const pricesM = /^admin:vpn:prices:([a-z0-9-]+)$/.exec(data);
    const priceEditM = /^admin:vpn:prices:edit:([a-z0-9-]+):(\d+):(\d+)$/.exec(data);
    const priceLocDelM = /^admin:vpn:prices:locdel:([a-z0-9-]+)$/.exec(data);
    const serversM = data === 'admin:vpn:servers';
    const serverM = /^admin:vpn:server:([a-z0-9-]+)$/.exec(data);
    const serverNewM = data === 'admin:vpn:server:new';
    const serverToggleM = /^admin:vpn:server:toggle:([a-z0-9-]+)$/.exec(data);
    const serverMaintM = /^admin:vpn:server:maint:([a-z0-9-]+)$/.exec(data);
    const serverArchiveM = /^admin:vpn:server:archive:([a-z0-9-]+)$/.exec(data);
    const serverUnarchiveM = /^admin:vpn:server:unarchive:([a-z0-9-]+)$/.exec(data);
    const serverReconcileM = /^admin:vpn:server:reconcile:([a-z0-9-]+)$/.exec(data);
    const serverEditM = /^admin:vpn:server:edit:(name|city|capacity|note):([a-z0-9-]+)$/.exec(data);
    const ordersM = /^admin:vpn:orders(?::(pending_payment|pending_fulfillment))?$/.exec(data);
    const orderM = /^admin:vpn:order:([A-Za-z0-9-]+)$/.exec(data);
    const orderApproveM = /^admin:vpn:order:approve:([A-Za-z0-9-]+)$/.exec(data);
    const orderRejectM = /^admin:vpn:order:reject:([A-Za-z0-9-]+)$/.exec(data);
    const orderCancelM = /^admin:vpn:order:cancel:([A-Za-z0-9-]+)$/.exec(data);
    const orderRefundM = /^admin:vpn:order:refund:([A-Za-z0-9-]+)$/.exec(data);
    const deliverM = /^admin:vpn:deliver:([A-Za-z0-9-]+)$/.exec(data);
    const servicesM = /^admin:vpn:services(?::(active|expired|revoked))?$/.exec(data);
    const serviceM = /^admin:vpn:service:([A-Za-z0-9-]+)$/.exec(data);
    const serviceRevokeM = /^admin:vpn:service:revoke:([A-Za-z0-9-]+)$/.exec(data);
    const serviceRestoreM = /^admin:vpn:service:restore:([A-Za-z0-9-]+)$/.exec(data);
    const historyOrderM = /^admin:vpn:history:order:([A-Za-z0-9-]+)$/.exec(data);
    const historyServiceM = /^admin:vpn:history:service:([A-Za-z0-9-]+)$/.exec(data);
    const aFail = async (code, back) => aRender(adminConfigErrorView(code, lang, back));
    const planDetail = async (planId) => {
      const plan = await getConfigPlan(planId);
      if (!plan) { await aFail('NOT_FOUND', 'admin:vpn:plans'); return; }
      const [servers, durations, volumes, rules] = await Promise.all([getConfigServers(), getConfigDurations(), getConfigVolumes(), getPricingRules()]);
      await aRender(adminConfigPlanView(plan, servers, durations, volumes, rules, lang));
    };
    const serverDetail = async (serverId) => {
      const server = await getConfigServer(serverId);
      if (!server) { await aFail('NOT_FOUND', 'admin:vpn:servers'); return; }
      const [plans, services] = await Promise.all([getConfigPlans(), listAllConfigServices(200)]);
      await aRender(adminConfigServerView(server, plans, services, lang));
    };
    const orderDetail = async (orderId) => {
      const r = await getConfigOrderAdmin(user.id, orderId);
      if (!r.ok) { await aFail(r.code, 'admin:vpn:orders'); return; }
      await aRender(adminConfigOrderView(r.order, lang));
    };
    const serviceDetail = async (serviceId) => {
      const sum = (await listAllConfigServices(200)).find((s) => s.id === serviceId);
      if (!sum) { await aFail('NOT_FOUND', 'admin:vpn:services'); return; }
      const r = await getConfigServiceAdmin(user.id, sum.userId, serviceId);
      if (!r.ok) { await aFail(r.code, 'admin:vpn:services'); return; }
      const [plan, server] = await Promise.all([getConfigPlan(r.service.planId), getConfigServer(r.service.serverId)]);
      await aRender(adminConfigServiceView(r.service, plan, server, lang));
    };
    if (dashM) { await aRender(adminConfigDashboardView(await getConfigAdminStats(), await getConfigFlags(), lang)); return; }
    if (salesM) {
      const r = await setConfigFlags(user.id, { configSales: salesM[1] === 'on' });
      if (!r.ok) { await aFail(r.code, 'admin:vpn:dashboard'); return; }
      await aRender(adminConfigDashboardView(await getConfigAdminStats(), r.flags, lang)); return;
    }
    if (plansM) { await aRender(adminConfigPlansView(await getConfigPlans(), lang)); return; }
    if (planNewM) {
      await setCfgAdminWaiting(user.id, { kind: 'plan-new' });
      await aRender(adminConfigPromptView('پلن جدید', 'نام فارسی | نام انگلیسی | آیکون | دستگاه مجاز — با | جدا کن. مثلاً: پلن اقتصادی | Economy | 🌱 | 2', 'admin:vpn:plans', lang));
      return;
    }
    if (planM) { await planDetail(planM[1]); return; }
    if (planToggleM) {
      const plan = await getConfigPlan(planToggleM[1]);
      if (!plan) { await aFail('NOT_FOUND', 'admin:vpn:plans'); return; }
      const r = await upsertConfigPlan(user.id, { ...plan, available: plan.available !== true });
      if (!r.ok) { await aFail(r.code, `admin:vpn:plan:${plan.id}`); return; }
      await planDetail(plan.id); return;
    }
    if (planArchiveM || planUnarchiveM) {
      const id = (planArchiveM ?? planUnarchiveM)[1];
      const plan = await getConfigPlan(id);
      if (!plan) { await aFail('NOT_FOUND', 'admin:vpn:plans'); return; }
      const pub = !!planUnarchiveM;
      const r = await upsertConfigPlan(user.id, { ...plan, published: pub, ...(pub ? {} : { available: false }) });
      if (!r.ok) { await aFail(r.code, `admin:vpn:plan:${id}`); return; }
      await planDetail(id); return;
    }
    if (planMoveM) {
      const r = await moveConfigPlan(user.id, planMoveM[2], planMoveM[1]);
      if (!r.ok) { await aFail(r.code, 'admin:vpn:plans'); return; }
      await aRender(adminConfigPlansView(await getConfigPlans(), lang)); return;
    }
    if (planLocModeM) {
      const plan = await getConfigPlan(planLocModeM[1]);
      if (!plan) { await aFail('NOT_FOUND', 'admin:vpn:plans'); return; }
      const r = await upsertConfigPlan(user.id, { ...plan, locationMode: planLocModeM[2] });
      if (!r.ok) { await aFail(r.code, `admin:vpn:plan:${plan.id}`); return; }
      await planDetail(plan.id); return;
    }
    if (planLocM) {
      const plan = await getConfigPlan(planLocM[1]);
      if (!plan) { await aFail('NOT_FOUND', 'admin:vpn:plans'); return; }
      const ids = new Set(plan.locationIds ?? []);
      if (ids.has(planLocM[2])) ids.delete(planLocM[2]); else ids.add(planLocM[2]);
      const r = await upsertConfigPlan(user.id, { ...plan, locationMode: 'selected', locationIds: [...ids] });
      if (!r.ok) { await aFail(r.code, `admin:vpn:plan:${plan.id}`); return; }
      await planDetail(plan.id); return;
    }
    if (planDurM) {
      const [planId, days] = [planDurM[1], Number(planDurM[2])];
      const durations = await getConfigDurations();
      const existing = durations.find((d) => d.planId === planId && d.durationDays === days);
      const r = await upsertDurationOption(user.id, existing
        ? { ...existing, active: existing.active !== true }
        : { id: `dur-${planId}-${days}`, planId, durationDays: days, popular: days === 30, active: true });
      if (!r.ok) { await aFail(r.code, `admin:vpn:plan:${planId}`); return; }
      await planDetail(planId); return;
    }
    if (planDurPopM) {
      const planId = planDurPopM[1];
      const durations = (await getConfigDurations()).filter((d) => d.planId === planId && d.active === true);
      if (!durations.length) { await aFail('NOT_FOUND', `admin:vpn:plan:${planId}`); return; }
      const cur = durations.find((d) => d.popular === true);
      const sorted = [...durations].sort((a, b) => a.durationDays - b.durationDays);
      const next = sorted[(sorted.findIndex((d) => d.id === cur?.id) + 1) % sorted.length];
      if (cur && cur.id !== next.id) await upsertDurationOption(user.id, { ...cur, popular: false });
      const r = await upsertDurationOption(user.id, { ...next, popular: true });
      if (!r.ok) { await aFail(r.code, `admin:vpn:plan:${planId}`); return; }
      await planDetail(planId); return;
    }
    if (planVolM) {
      const [planId, gb] = [planVolM[1], Number(planVolM[2])];
      const volumes = await getConfigVolumes();
      const existing = volumes.find((v) => v.planId === planId && v.volumeGb === gb);
      const r = await upsertVolumeOption(user.id, existing
        ? { ...existing, active: existing.active !== true }
        : { id: `vol-${planId}-${gb}`, planId, volumeGb: gb, tier: tierForVolumeGb(gb), active: true });
      if (!r.ok) { await aFail(r.code, `admin:vpn:plan:${planId}`); return; }
      await planDetail(planId); return;
    }
    if (planEditM) {
      const [kind, planId] = [planEditM[1], planEditM[2]];
      const plan = await getConfigPlan(planId);
      if (!plan) { await aFail('NOT_FOUND', 'admin:vpn:plans'); return; }
      const hints = {
        name: 'نام فارسی | نام انگلیسی — با | جدا کن.',
        icon: 'آیکون جدید را بفرست (مثلاً 🌱).',
        devices: 'تعداد دستگاه مجاز را بفرست (عدد ۱ یا بیشتر).',
      };
      await setCfgAdminWaiting(user.id, { kind: `plan-${kind}`, planId });
      await aRender(adminConfigPromptView(`ویرایش پلن ${plan.nameFa}`, hints[kind], `admin:vpn:plan:${planId}`, lang));
      return;
    }
    if (pricesM) {
      const plan = await getConfigPlan(pricesM[1]);
      if (!plan) { await aFail('NOT_FOUND', 'admin:vpn:plans'); return; }
      const [durations, volumes, rules] = await Promise.all([getConfigDurations(), getConfigVolumes(), getPricingRules()]);
      await aRender(adminConfigPricesView(plan, durations, volumes, rules, lang)); return;
    }
    if (priceEditM) {
      const [planId, gb, days] = [priceEditM[1], Number(priceEditM[2]), Number(priceEditM[3])];
      const plan = await getConfigPlan(planId);
      if (!plan) { await aFail('NOT_FOUND', 'admin:vpn:plans'); return; }
      const rules = await getPricingRules();
      const current = findPricingRule(rules, planId, gb, days, null);
      await setCfgAdminWaiting(user.id, { kind: 'price', planId, gb, days });
      await aRender(adminConfigPricePromptView(plan, gb, days, current?.priceToman ?? null, lang));
      return;
    }
    if (priceLocDelM) {
      const r = await removePricingRule(user.id, priceLocDelM[1]);
      if (!r.ok) { await aFail(r.code, 'admin:vpn:dashboard'); return; }
      const plan = await getConfigPlan(r.rule.planId);
      if (!plan) { await aRender(adminConfigDashboardView(await getConfigAdminStats(), await getConfigFlags(), lang)); return; }
      const [durations, volumes, rules] = await Promise.all([getConfigDurations(), getConfigVolumes(), getPricingRules()]);
      await aRender(adminConfigPricesView(plan, durations, volumes, rules, lang)); return;
    }
    if (serversM) { await aRender(adminConfigServersView(await getConfigServers(), lang)); return; }
    if (serverNewM) {
      await setCfgAdminWaiting(user.id, { kind: 'server-new' });
      await aRender(adminConfigPromptView('سرور جدید', 'نام | کشور (کد دوحرفی، مثلاً DE) | کشور فارسی | شهر | ظرفیت | پروتکل‌ها — با | جدا کن. مثلاً: Germany 1 | DE | آلمان | برلین | 100 | vless,vmess', 'admin:vpn:servers', lang));
      return;
    }
    if (serverM) { await serverDetail(serverM[1]); return; }
    if (serverToggleM || serverMaintM) {
      const id = (serverToggleM ?? serverMaintM)[1];
      const server = await getConfigServer(id);
      if (!server) { await aFail('NOT_FOUND', 'admin:vpn:servers'); return; }
      const next = serverMaintM
        ? (server.status === 'maintenance' ? 'online' : 'maintenance')
        : (server.status === 'online' ? 'offline' : 'online');
      const r = await upsertConfigServer(user.id, { ...server, status: next });
      if (!r.ok) { await aFail(r.code, `admin:vpn:server:${id}`); return; }
      await serverDetail(id); return;
    }
    if (serverArchiveM || serverUnarchiveM) {
      const id = (serverArchiveM ?? serverUnarchiveM)[1];
      const server = await getConfigServer(id);
      if (!server) { await aFail('NOT_FOUND', 'admin:vpn:servers'); return; }
      const r = await upsertConfigServer(user.id, { ...server, published: !!serverUnarchiveM });
      if (!r.ok) { await aFail(r.code, `admin:vpn:server:${id}`); return; }
      await serverDetail(id); return;
    }
    if (serverReconcileM) {
      const r = await reconcileConfigServerCapacity(user.id, serverReconcileM[1]);
      if (!r.ok) { await aFail(r.code, `admin:vpn:server:${serverReconcileM[1]}`); return; }
      await serverDetail(serverReconcileM[1]); return;
    }
    if (serverEditM) {
      const [kind, serverId] = [serverEditM[1], serverEditM[2]];
      const server = await getConfigServer(serverId);
      if (!server) { await aFail('NOT_FOUND', 'admin:vpn:servers'); return; }
      const hints = {
        name: 'نام جدید سرور را بفرست.',
        city: 'شهر جدید را بفرست (خالی = بدون شهر).',
        capacity: 'ظرفیت جدید را بفرست (عدد صفر یا بیشتر).',
        note: 'یادداشت داخلی جدید را بفرست (خالی = حذف یادداشت).',
      };
      await setCfgAdminWaiting(user.id, { kind: `server-${kind}`, serverId });
      await aRender(adminConfigPromptView(`ویرایش سرور ${server.name}`, hints[kind], `admin:vpn:server:${serverId}`, lang));
      return;
    }
    if (ordersM) {
      const filter = ordersM[1] ?? 'all';
      await aRender(adminConfigOrdersView(await listAllConfigOrders(50), filter, lang)); return;
    }
    if (orderM) { await orderDetail(orderM[1]); return; }
    if (orderApproveM) {
      const sum = await findConfigOrder(orderApproveM[1]);
      if (!sum) { await aFail('NOT_FOUND', 'admin:vpn:orders'); return; }
      const r = await markConfigOrderPaid(sum.userId, orderApproveM[1], { method: 'manual', actorId: user.id });
      if (!r.ok) { await aFail(r.code, `admin:vpn:order:${orderApproveM[1]}`); return; }
      if (!r.already) {
        try { await api.sendMessage({ chat_id: sum.userId, text: `✅ پرداختت تأیید شد و سفارش کانفیگت ثبت شد. تحویل دستی شروع می‌شود.\n🧾 ${orderApproveM[1]}` }); } catch {}
      }
      await orderDetail(orderApproveM[1]); return;
    }
    if (orderRejectM) {
      const sum = await findConfigOrder(orderRejectM[1]);
      if (!sum) { await aFail('NOT_FOUND', 'admin:vpn:orders'); return; }
      const r = await rejectConfigOrder(user.id, sum.userId, orderRejectM[1]);
      if (!r.ok) { await aFail(r.code, `admin:vpn:order:${orderRejectM[1]}`); return; }
      await orderDetail(orderRejectM[1]); return;
    }
    if (orderCancelM) {
      const sum = await findConfigOrder(orderCancelM[1]);
      if (!sum) { await aFail('NOT_FOUND', 'admin:vpn:orders'); return; }
      const r = await cancelConfigOrder(user.id, sum.userId, orderCancelM[1]);
      if (!r.ok) { await aFail(r.code, `admin:vpn:order:${orderCancelM[1]}`); return; }
      await orderDetail(orderCancelM[1]); return;
    }
    if (orderRefundM) {
      const sum = await findConfigOrder(orderRefundM[1]);
      if (!sum) { await aFail('NOT_FOUND', 'admin:vpn:orders'); return; }
      const r = await refundConfigOrder(api, user.id, sum.userId, orderRefundM[1]);
      if (!r.ok) { await aFail(r.code, `admin:vpn:order:${orderRefundM[1]}`); return; }
      await orderDetail(orderRefundM[1]); return;
    }
    if (deliverM) {
      const r = await getConfigOrderAdmin(user.id, deliverM[1]);
      if (!r.ok) { await aFail(r.code, 'admin:vpn:orders'); return; }
      if (r.order.status !== 'pending_fulfillment') { await aFail('NOT_DELIVERABLE', `admin:vpn:order:${deliverM[1]}`); return; }
      await setCfgAdminWaiting(user.id, { kind: 'deliver', orderId: r.order.id, userId: r.order.userId });
      await aRender(adminConfigDeliverPromptView(r.order, lang));
      return;
    }
    if (servicesM) {
      const filter = servicesM[1] ?? 'all';
      await aRender(adminConfigServicesView(await listAllConfigServices(50), filter, lang)); return;
    }
    if (serviceM) { await serviceDetail(serviceM[1]); return; }
    if (serviceRevokeM || serviceRestoreM) {
      const id = (serviceRevokeM ?? serviceRestoreM)[1];
      const sum = (await listAllConfigServices(200)).find((s) => s.id === id);
      if (!sum) { await aFail('NOT_FOUND', 'admin:vpn:services'); return; }
      const r = serviceRevokeM
        ? await revokeConfigService(user.id, sum.userId, id)
        : await restoreConfigService(user.id, sum.userId, id);
      if (!r.ok) { await aFail(r.code, `admin:vpn:service:${id}`); return; }
      await serviceDetail(id); return;
    }
    if (historyOrderM) {
      const r = await getConfigOrderAdmin(user.id, historyOrderM[1]);
      if (!r.ok) { await aFail(r.code, 'admin:vpn:orders'); return; }
      await aRender(adminConfigHistoryView('order', r.order.id, r.order.timeline ?? [], lang)); return;
    }
    if (historyServiceM) {
      const sum = (await listAllConfigServices(200)).find((s) => s.id === historyServiceM[1]);
      if (!sum) { await aFail('NOT_FOUND', 'admin:vpn:services'); return; }
      const r = await getConfigServiceAdmin(user.id, sum.userId, historyServiceM[1]);
      if (!r.ok) { await aFail(r.code, 'admin:vpn:services'); return; }
      await aRender(adminConfigHistoryView('service', r.service.id, r.service.timeline ?? [], lang)); return;
    }
    return; // unknown admin:vpn:* callback: render nothing
  }

  // Shop category screens: shop:cat:<id> opens, shop:notify:<id> toggles notify-me.
  const starsAct=/^shop:stars:(pay|status|cancel):([A-Za-z0-9-]+)$/.exec(data??'');
  if(starsAct){
    const order=await getOrder(user.id,starsAct[2]);
    if(starsAct[1]==='pay' && order && order.status==='pending_payment' && !isExpired(order)){
      const stars=order.stars ?? starsForUsd(order.priceUsd);
      if (!order.stars) await updateOrder(user.id,order.id,{stars});
      await api.sendInvoice({
        chat_id: chatId,
        title: lang==='fa' ? 'پرداخت با استارز تلگرام' : 'Telegram Stars payment',
        description: `${lang==='fa'?order.nameFa:order.nameEn} · ${order.id}`,
        payload: order.id,
        provider_token: '',
        currency: 'XTR',
        prices: [{ label: lang==='fa'?'استارز تلگرام':'Telegram Stars', amount: stars }],
      });
      return;
    }
    if(starsAct[1]==='cancel' && order && order.status==='pending_payment'){
      const cancelled=await updateOrder(user.id,order.id,{status:'cancelled',cancelledAt:Date.now()});
      view=starsStatusView(cancelled,lang);
    } else {
      view=starsStatusView(order,lang);
    }
    try{await editMessageText({ chat_id: chatId, message_id: messageId, ...view });}catch{}
    return;
  }
  const pay=/^shop:pay:(card|wallet|stars|usdt|ton|trx):([a-z0-9_-]+)$/.exec(data??'');
  if(pay && isProductAvailable(shopProduct(pay[2]))){
    const rate=await getPricingRates();
    let order;
    if(pay[1]==='wallet'){
      const r=await checkoutWallet(user,[pay[2]],rate);
      if(!r.ok){ view=await invoiceView(shopProduct(pay[2]),lang,await effectiveDiscount(user.id,pay[2]),await getBalance(user.id));
        try{await editMessageText({ chat_id: chatId, message_id: messageId, ...view });}catch{} return; }
      order=r.orders[0];
    } else {
      const info=await effectiveDiscountInfo(user.id,pay[2]);
      order=await createOrder(user,shopProduct(pay[2]),rate,{paymentMethod:pay[1],discount:info.percent,discountCode:info.code});
      if(!order) return;
      if(pay[1]==='card' && cardGozarConfigured()){
        const { record } = await attachCardGozarOrder(order,user);
        view=cardGozarOrderView(record ?? order,lang);
        try{await editMessageText({ chat_id: chatId, message_id: messageId, ...view });}catch{}
        return;
      }
      if(pay[1]!=='stars') await notifyPendingOrder(api, order, user);
    }
    view=pay[1]==='stars' ? starsInvoiceView(order,lang) : paymentInstructionsView(order,pay[1],lang);
    try{await editMessageText({ chat_id: chatId, message_id: messageId, ...view });}catch{}
    return;
  }
  const promo=/^shop:promo:([a-z0-9_-]+)$/.exec(data??'');
  if(promo && isProductAvailable(shopProduct(promo[1]))){
    await setPromoWaiting(user.id,promo[1]);
    view=promoPromptView(shopProduct(promo[1]),lang);
    try{await editMessageText({ chat_id: chatId, message_id: messageId, ...view });}catch{}
    return;
  }
  const ord=/^shop:order:([a-z0-9_-]+)$/.exec(data??'');
  if(ord && shopProduct(ord[1])){
    const stats=await profileStats(user);
    view=await invoiceView(shopProduct(ord[1]),lang,await effectiveDiscount(user.id,ord[1]),await getBalance(user.id));
    try{await editMessageText({ chat_id: chatId, message_id: messageId, ...view });}catch{}
    return;
  }
  const tgsub=/^shop:tgsub:([a-z-]+)$/.exec(data??'');
  if(data==='shop:stars-custom'){ await setStarsWaiting(user.id); view=starsCustomPromptView(lang); }
  else if(tgsub && telegramSubcategory(tgsub[1])){
    const sc=telegramSubcategory(tgsub[1]);
    view = sc.id==='tg-stars' ? await shopTelegramStarsView(lang)
      : await shopProductListView(`${sc.icon} ${lang==='fa'?sc.nameFa:sc.name}`,shopProducts('telegram',sc.id),lang,'shop:cat:telegram');
  }
  const sub=/^shop:(?:refresh:)?sub:([a-z0-9]+)$/.exec(data??'');
  const prod=/^shop:(?:refresh:)?product:([a-z0-9_-]+)$/.exec(data??'');
  const grp=/^shop:group:([a-z]+)$/.exec(data??'');
  if(!view && grp && grp[1]==='config') view=await configStoreView(await getConfigCatalog(),lang);
  else if(!view && grp && shopGroup(grp[1])) view=shopGroupView(shopGroup(grp[1]),lang);
  else if(!view && data==='shop:refresh:aihub') view=await shopAiHubView(lang);
  else if(!view && sub && aiSubcategory(sub[1])) view=await shopProductListView(`🔑 ${lang==='fa'?'کلید API':'API KEYS'} ${lang==='fa'?aiSubcategory(sub[1]).nameFa:aiSubcategory(sub[1]).name}`,shopProducts('aihub',sub[1]),lang,'shop:cat:aihub');
  else if(!view && prod && shopProduct(prod[1])) { await recordRecentView(user.id, prod[1]); view=await shopProductView(shopProduct(prod[1]),lang,await getBotUsername(),(await getFavorites(user.id)).includes(prod[1])); }
  else if(!view) {
    const m = /^shop:(cat|notify):([a-z0-9-]+)$/.exec(data ?? '');
    const category = m ? shopCategory(m[2]) : null;
    if (!category) return;
    if(category.id==='aihub' && m[1]==='cat') view=await shopAiHubView(lang);
    else if(category.id==='telegram' && m[1]==='cat') view=shopTelegramView(lang);
    else if(m[1]==='cat' && shopProducts(category.id).length) view=await shopProductListView(`${category.icon} ${lang==='fa'?(category.nameFa??category.name):category.name}`,shopProducts(category.id),lang,groupOfBrand(category.id)?`shop:group:${groupOfBrand(category.id).id}`:'shop');
    else {
      if (m[1] === 'notify') {
        const result = await toggleNotify(category.id, user.id);
        view = shopCategoryView(category, lang, result.notified === true, !result.ok);
      } else {
        view = shopCategoryView(category, lang, await isNotified(category.id, user.id));
      }
    }
  }
  try{await editMessageText({ chat_id: chatId, message_id: messageId, ...view });}catch{}
}
