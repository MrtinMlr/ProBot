import { api } from 'sdk';
import {
  t, mainMenu, homeView, navRow, profileView, profileGroupView, inviteView, channelsView, supportView,
  helpView, settingsView, shopView, shopGroupView, shopComingSoonView, shopCategoryView, shopAiHubView, shopTelegramView, shopTelegramStarsView, shopTelegramGramView, shopTelegramPremiumView, starsCustomPromptView, gramCustomPromptView, shopProductListView, shopProductView, replyKeyboard,
  addFundsView, purchasesView, invoiceView, promoPromptView, paymentInstructionsView, cardGozarOrderView, cardGozarTopupView, tonOrderView, tonTopupView, usdtOrderView, usdtTopupView, starsInvoiceView, starsStatusView, starsForUsd, topupsView, promoView,
  apiKeyView, infoView, topupCustomView, topupInvoiceView, topupStarsView, topupStatusView, topupInstructionsView,
  searchPromptView, searchResultsView, popularView, allProductsView, trackOrderView, faqView, cartView, watchlistView, watchTargetPromptView, ledgerView, maintenanceView, termsView, aboutView, favoritesView, ticketPromptView, ticketsView, renewalsView, reviewPickView, spinView, giftCardView, giftPromptView, giftCreateView, giftCreatePromptView, vipView, systemStatusView, invoiceTextView, telegramTargetPromptView, paymentSuccessView,
} from '../lib/menu.js';
import { getLang, setLang, getBotUsername } from '../lib/user.js';
import { referralCount, referralStats, joinDate, listReferrals } from '../lib/referral.js';
import { shopCategory, shopGroup, groupOfBrand, aiSubcategory, shopProducts, shopProduct, isNotified, toggleNotify, popularProducts, isProductAvailable, telegramSubcategory, searchProducts, isTelegramProduct, isStarsProduct, isGramProduct, isPremiumProduct, isFixedTomanProduct, loadCatalog } from '../lib/shop.js';
import { getCart, addToCart, removeFromCart, clearCart, getWatchlist, removeWatch, evaluateWatchlist, setSearchWaiting, setWatchWaiting, setStarsWaiting, setGramWaiting, registerKnownUser, firstSeen, maintenanceOn, loyaltyFor, toggleFavorite, getFavorites, getRecentViewed, recordRecentView, getLastSearchQuery } from '../lib/extras.js';
import { clearAllWaiting } from '../lib/waiting.js';
import { rateLimit, isBlacklisted, featureOn, addReview, setTicketWaiting, listUserTickets, spinStatus, spinWheel, setGiftWaiting, setGiftCreateWaiting, createGiftCardFromWallet, listUserGiftCards, vipStatus, systemStatus, featureFlags, orderInvoiceText, listReferralCodes, listReferralEvents } from '../lib/features.js';
import { currentPrices } from '../lib/rates.js';
import { ADMIN_CHAT_ID } from '../lib/config.js';
import { createOrder, listOrders, listOrdersResult, setPromoWaiting, getOrder, updateOrder, getPromoApplied, setTgTargetWaiting, normalizeTelegramUsername, cancelSupersededPending, orderLabel, ensureOrderDisplayNumbers, cancelOrder, expirePendingOrders, lifetimeSpentToman } from '../lib/orders.js';
import { checkoutWallet, checkoutSupport, effectiveDiscount, effectiveDiscountInfo, notifyPendingOrder, notifyPendingTopup, notifyPaidOrder } from '../lib/checkout.js';
import { getUsdToman, getPricingRates } from '../lib/rates.js';
import { getWallet, getBalance, createTopup, getTopup, updateTopup, debitWallet, refundWallet, setTopupWaiting, TOPUP_PRESETS, isExpired, starsForTopupToman } from '../lib/wallet.js';
import { withLock } from '../lib/reliability.js';
import { createCardGozarInvoice, verifyCardGozarInvoice, confirmCardGozarOrder, confirmCardGozarTopup, normalizeCardGozarPaymentUrl, manualCardFallback } from '../lib/cardgozar.js';
import { handleAdminCallback, isAdminUser } from '../lib/adminpanel.js';
import { tonNanoForOrder, tonNanoForTopup, tonInvoicePatch, verifyTonPayment, confirmTonOrder, confirmTonTopup, usdtMicroForOrder, usdtMicroForTopup, usdtInvoicePatch, verifyUsdtPayment, confirmUsdtOrder, confirmUsdtTopup } from '../lib/ton.js';

const cb = (text, data, style) => ({ text, callback_data: data, ...(style ? { style } : {}) });
async function profileStats(user) {
  const [w, orders, jd, fs] = await Promise.all([getWallet(user.id), listOrders(user.id), joinDate(user.id), firstSeen(user)]);
  const paid = orders.filter((o) => o.status === 'paid');
  return { balance: w.error ? null : w.balance, orders: orders.length, successfulOrders: paid.length,
    joinDate: jd ?? fs,
    spent: await lifetimeSpentToman(user.id, orders) };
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
  const stars = starsForTopupToman(amount);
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
      `🧾 ${kind === 'order' ? 'سفارش' : 'شارژ'}: ${kind === 'order' ? orderLabel(record) : record.id}`,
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
async function attachCardGozarOrder(order0, user) {
  const l=await withLock(`cardgozar:order:${order0?.id}`,async()=>{
    const order=await getOrder(user.id,order0.id)??order0;
    return attachCardGozarOrderInner(order,user);
  },{retries:0,ttlMs:60000,staleMs:45000});
  if(l.ok)return l.value;
  // Another tap may have attached the invoice while this one was locked
  // out; show that existing link instead of a dead create button.
  const fresh=await getOrder(user.id,order0.id).catch(()=>null);
  if(fresh?.cardgozarInvoiceId)return{record:{...fresh,cardgozarPaymentUrl:normalizeCardGozarPaymentUrl(fresh.cardgozarPaymentUrl,fresh.cardgozarInvoiceId)},error:null};
  return{record:order0,error:{code:'LOCKED'}};
}
async function attachCardGozarOrderInner(order, user) {
  if (!order || order.status !== 'pending_payment' || !order.priceToman)
    return { record: null, error: { code: 'INVALID_ORDER' } };
  if (order.cardgozarInvoiceId) return { record: { ...order, cardgozarPaymentUrl: normalizeCardGozarPaymentUrl(order.cardgozarPaymentUrl, order.cardgozarInvoiceId) }, error: null };
  // Persistent creating-claim (audit 2026-12-27): even if the KV lock
  // is stolen after staleMs, a second runtime that sees a fresh claim
  // must not mint a duplicate invoice; it reports LOCKED instead.
  if (order.cardgozarCreatingAt && Date.now() - order.cardgozarCreatingAt < 45000) return { record: order, error: { code: 'LOCKED' } };
  await updateOrder(user.id, order.id, { cardgozarCreatingAt: Date.now() }).catch(() => null);
  const inv = await createCardGozarInvoice({
    amountToman: order.priceToman, reference: order.id,
    description: `ProBot order ${order.id}`,
  });
  if (!inv.ok) {
    void notifyCardGozarError('order', order, user, inv);
    const record = await updateOrder(user.id, order.id, {
      paymentMethod: 'card',
      cardgozarError: { code: inv.code, status: inv.status ?? null, providerCode: inv.providerCode ?? null, providerError: inv.providerError ?? null, at: Date.now() }, cardgozarCreatingAt: null,
    });
    return { record: record ?? order, error: inv };
  }
  const patch = {
    paymentMethod: 'card', cardgozarInvoiceId: inv.invoiceId,
    cardgozarPaymentUrl: inv.paymentUrl, cardgozarAmountRials: inv.amountRials,
    cardgozarFinalAmountRials: inv.finalAmountRials, cardgozarError: null, cardgozarCreatingAt: null,
  };
  const record = await updateWithRetry(() => updateOrder(user.id, order.id, patch));
  // The invoice exists at the provider even if the KV write lost: never
  // hide its link behind another create tap (which mints a new invoice).
  return { record: record ?? { ...order, ...patch }, error: record ? null : { code: 'UPDATE_FAILED' } };
}
async function attachCardGozarTopup(topup0, user) {
  const l=await withLock(`cardgozar:topup:${topup0?.id}`,async()=>{
    const topup=await getTopup(user.id,topup0.id)??topup0;
    return attachCardGozarTopupInner(topup,user);
  },{retries:0,ttlMs:60000,staleMs:45000});
  if(l.ok)return l.value;
  const fresh=await getTopup(user.id,topup0.id).catch(()=>null);
  if(fresh?.cardgozarInvoiceId)return{record:{...fresh,cardgozarPaymentUrl:normalizeCardGozarPaymentUrl(fresh.cardgozarPaymentUrl,fresh.cardgozarInvoiceId)},error:null};
  return{record:topup0,error:{code:'LOCKED'}};
}
async function attachCardGozarTopupInner(topup, user) {
  if (!topup || topup.status !== 'pending_payment')
    return { record: null, error: { code: 'INVALID_TOPUP' } };
  if (topup.cardgozarInvoiceId) return { record: { ...topup, cardgozarPaymentUrl: normalizeCardGozarPaymentUrl(topup.cardgozarPaymentUrl, topup.cardgozarInvoiceId) }, error: null };
  if (topup.cardgozarCreatingAt && Date.now() - topup.cardgozarCreatingAt < 45000) return { record: topup, error: { code: 'LOCKED' } };
  await updateTopup(user.id, topup.id, { cardgozarCreatingAt: Date.now() }).catch(() => null);
  const inv = await createCardGozarInvoice({
    amountToman: topup.amountToman, reference: topup.id,
    description: `ProBot wallet top-up ${topup.id}`,
  });
  if (!inv.ok) {
    void notifyCardGozarError('topup', topup, user, inv);
    const record = await updateTopup(user.id, topup.id, {
      paymentMethod: 'card',
      cardgozarError: { code: inv.code, status: inv.status ?? null, providerCode: inv.providerCode ?? null, providerError: inv.providerError ?? null, at: Date.now() }, cardgozarCreatingAt: null,
    });
    return { record: record ?? topup, error: inv };
  }
  const patch = {
    paymentMethod: 'card', cardgozarInvoiceId: inv.invoiceId,
    cardgozarPaymentUrl: inv.paymentUrl, cardgozarAmountRials: inv.amountRials,
    cardgozarFinalAmountRials: inv.finalAmountRials, cardgozarError: null, cardgozarCreatingAt: null,
  };
  const record = await updateWithRetry(() => updateTopup(user.id, topup.id, patch));
  return { record: record ?? { ...topup, ...patch }, error: record ? null : { code: 'UPDATE_FAILED' } };
}
async function notifyCardGozarPaid(kind, record, user) {
  try {
    await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: [
      kind === 'order' ? '✅ پرداخت کارت‌به‌کارت سفارش تأیید شد' : '✅ پرداخت کارت‌به‌کارت شارژ تأیید شد', '',
      `🧾 شماره: ${kind === 'order' ? orderLabel(record) : record.id}`,
      ...(kind === 'order' ? [`🛍 محصول: ${record.nameFa}`, ...(record.targetWallet?[`👛 کیف پول مقصد: ${record.targetWallet}`]:record.targetUsername?[`👤 اکانت مقصد: @${record.targetUsername}`]:[])] : []),
      `💵 مبلغ: ${(kind === 'order' ? record.priceToman : record.amountToman).toLocaleString('en-US')} تومان`,
      `👤 مشتری: ${user.username ? '@' + user.username : (record.username ? '@' + record.username : '—')}`,
      `🆔 شناسه مشتری: ${record.userId}`,
    ].join('\n') });
  } catch { /* admin unreachable must not break payment confirmation */ }
}


// Direct TON: lock exact nanoTON + comment (= record id) on first display.
async function attachTonOrder(order, rates=null){
  if(!order || order.status!=='pending_payment') return order;
  if(order.tonAmountNano) return order;
  const r=rates ?? await getPricingRates().catch(()=>null);
  const patch=tonInvoicePatch(order, tonNanoForOrder(order,r), r);
  if(!patch) return order;
  return await updateWithRetry(()=>updateOrder(order.userId,order.id,patch)) ?? {...order,...patch};
}
async function attachTonTopup(topup, rates=null){
  if(!topup || topup.status!=='pending_payment') return topup;
  if(topup.tonAmountNano) return topup;
  const r=rates ?? await getPricingRates().catch(()=>null);
  const patch=tonInvoicePatch(topup, tonNanoForTopup(topup,r), r);
  if(!patch) return topup;
  return await updateWithRetry(()=>updateTopup(topup.userId,topup.id,patch)) ?? {...topup,...patch};
}
async function notifyTonPaid(kind, record, user){
  try{ await api.sendMessage({chat_id:ADMIN_CHAT_ID,text:[
    kind==='order'?'✅ پرداخت TON سفارش تأیید شد':'✅ پرداخت TON شارژ تأیید شد','',
    `🧾 شماره: ${kind === 'order' ? orderLabel(record) : record.id}`,
    ...(kind==='order'?[`🛍 محصول: ${record.nameFa}`,...(record.targetWallet?[`👛 کیف پول مقصد: ${record.targetWallet}`]:record.targetUsername?[`👤 اکانت مقصد: @${record.targetUsername}`]:[])]:[]),
    `💎 مبلغ: ${record.tonAmount ?? ''} TON`,
    `👤 مشتری: ${user.username?'@'+user.username:(record.username?'@'+record.username:'—')}`,
    `🆔 شناسه مشتری: ${record.userId}`,
  ].join('\n')}); }catch{}
}

// USDT on TON: same wallet as native TON; lock exact micro-USDT + comment
// (= record id) on first display, verify JettonTransfer on-chain.
async function attachUsdtOrder(order, rates=null){
  if(!order || order.status!=='pending_payment') return order;
  if(order.usdtAmountMicro) return order;
  const r=rates ?? await getPricingRates().catch(()=>null);
  const patch=usdtInvoicePatch(order, usdtMicroForOrder(order,r), r);
  if(!patch) return order;
  return await updateWithRetry(()=>updateOrder(order.userId,order.id,patch)) ?? {...order,...patch};
}
async function attachUsdtTopup(topup, rates=null){
  if(!topup || topup.status!=='pending_payment') return topup;
  if(topup.usdtAmountMicro) return topup;
  const r=rates ?? await getPricingRates().catch(()=>null);
  const patch=usdtInvoicePatch(topup, usdtMicroForTopup(topup,r), r);
  if(!patch) return topup;
  return await updateWithRetry(()=>updateTopup(topup.userId,topup.id,patch)) ?? {...topup,...patch};
}
async function notifyUsdtPaid(kind, record, user){
  try{ await api.sendMessage({chat_id:ADMIN_CHAT_ID,text:[
    kind==='order'?'✅ پرداخت تتر (USDT روی TON) سفارش تأیید شد':'✅ پرداخت تتر (USDT روی TON) شارژ تأیید شد','',
    `🧾 شماره: ${kind === 'order' ? orderLabel(record) : record.id}`,
    ...(kind==='order'?[`🛍 محصول: ${record.nameFa}`,...(record.targetWallet?[`👛 کیف پول مقصد: ${record.targetWallet}`]:record.targetUsername?[`👤 اکانت مقصد: @${record.targetUsername}`]:[])]:[]),
    `🟢 مبلغ: ${record.usdtAmount ?? ''} USDT`,
    `👤 مشتری: ${user.username?'@'+user.username:(record.username?'@'+record.username:'—')}`,
    `🆔 شناسه مشتری: ${record.userId}`,
  ].join('\n')}); }catch{}
}

export default async function (payload) {
  const data = typeof payload?.data === 'string' && payload.data.length <= 64 ? payload.data : null;
  if (!data || !payload?.from?.id) { if (payload?.id) await api.answerCallbackQuery({ callback_query_id: payload.id }); return; }
  const chatId = payload?.message?.chat?.id;
  const messageId = payload?.message?.message_id;
  // Same private-only rule as messages: a forwarded/shared bot message in
  // a group must not let anyone open profile, wallet or orders there.
  const chatType = payload?.message?.chat?.type;
  if (chatType && chatType !== 'private') {
    if (payload?.id) await api.answerCallbackQuery({ callback_query_id: payload.id, text: 'فقط در چت خصوصی با ربات کار می‌کنه.', show_alert: true });
    return;
  }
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
  // Payment screens must never vanish because an edit failed (old/deleted
  // message, identical content): fall back to a fresh message.
  const show = async (view) => {
    try { return await editMessageText({ chat_id: chatId, message_id: messageId, ...view }); }
    catch { return view?.photo ? api.sendPhoto({ chat_id: chatId, ...view }) : api.sendMessage({ chat_id: chatId, ...view }); }
  };
  const user = payload.from ?? {};
  await registerKnownUser(user).catch(() => {});
  // Independent KV checks in parallel: sequential awaits stacked a
  // round-trip per check onto every single tap.
  let [lang, blacklisted] = await Promise.all([
    getLang(user), clearAllWaiting(user.id).then(() => null),
    user.id !== ADMIN_CHAT_ID ? isBlacklisted(user.id) : Promise.resolve(false),
  ]).then(([l, , b]) => [l, b]);
  await loadCatalog();
  // Admin panel: server-side check on EVERY adm: callback. A forged or
  // forwarded button from a non-admin never reaches the panel.
  if (data.startsWith('adm:')) {
    if (!isAdminUser(user)) {
      try { await editMessageText({ chat_id: chatId, message_id: messageId, text: lang==='fa'?'⛔ این بخش فقط برای ادمینه.':'⛔ Admins only.' }); } catch {}
      return;
    }
    try { await show(await handleAdminCallback(data, user, chatId)); } catch { try { await show({ text: '❌ خطای پنل ادمین. دوباره تلاش کن.', reply_markup: { inline_keyboard: [[cb('🛠️ پنل ادمین', 'adm:home', 'primary')]] } }); } catch {} }
    return;
  }
  if (user.id !== ADMIN_CHAT_ID && blacklisted && !['support','terms','about','menu','status'].includes(data)) {
    try { await editMessageText({ chat_id: chatId, message_id: messageId, text: lang==='fa'?'⛔ حسابت محدود شده. با پشتیبانی در تماس باش.':'⛔ Your account is restricted. Contact support.' }); } catch {}
    return;
  }
  if (user.id !== ADMIN_CHAT_ID && /^(shop:pay|shop:tgself|shop:tgconfirm|shop:stars:|shop:order|cart:checkout|cart:self|topup:|card:check:|card:create:|ton:check:|usdt:check:)/.test(data)) {
    const rl = await rateLimit(user.id, 'sensitive', 15, 60000);
    if (!rl.ok) { try { await editMessageText({ chat_id: chatId, message_id: messageId, text: lang==='fa'?'⏳ کمی آروم‌تر؛ چند ثانیه بعد دوباره تلاش کن.':'⏳ Slow down; try again shortly.' }); } catch {} return; }
  }
  if (user.id !== ADMIN_CHAT_ID && await maintenanceOn() && !['support','info','faq','help','channels','menu','lang:toggle','status'].includes(data) && !data.startsWith('faq:')) {
    try { await editMessageText({ chat_id: chatId, message_id: messageId, ...maintenanceView(lang) }); } catch {}
    return;
  }
  if (data === 'lang:toggle') lang = await setLang(user.id, lang === 'fa' ? 'en' : 'fa');

  const views = {
    menu: () => homeView(lang, user.first_name ?? '', isAdminUser(user)),
    shop: async () => shopView(lang, (await getRecentViewed(user.id)).map((id) => shopProduct(id)).filter(Boolean)),
    'shop:refresh': async () => shopView(lang, (await getRecentViewed(user.id)).map((id) => shopProduct(id)).filter(Boolean)),
    addfunds: async () => addFundsView(lang, await getBalance(user.id)),
    credit: async () => addFundsView(lang, await getBalance(user.id)),
    purchases: async () => { await ensureOrderDisplayNumbers().catch(() => 0); const r = await listOrdersResult(user.id); return purchasesView(r.error ? r.orders : await expirePendingOrders(user.id, r.orders), lang, r.error); },
    topups: async () => { const w = await getWallet(user.id); return topupsView(w.topups, lang, w.balance); },
    promo: async () => promoView(lang, await listReferralCodes(user.id)),
    apikey: () => apiKeyView(lang),
    info: () => infoView(lang),
    profile: async () => profileView(user, lang, await profileStats(user)),
    'profile:rewards': () => profileGroupView('rewards', lang),
    'profile:shopping': () => profileGroupView('shopping', lang),
    'profile:more': () => profileGroupView('more', lang),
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
    'shop:all': () => allProductsView(lang, 0),
    'lang:toggle': () => settingsView(lang),
    terms: () => termsView(lang), about: () => aboutView(lang),
    favorites: () => favoritesView(user.id, lang, 'shop'),
    'favorites:profile': () => favoritesView(user.id, lang, 'profile'),
    ticket: async () => ticketsView(await listUserTickets(user.id), lang),
    'ticket:new': async () => { await setTicketWaiting(user.id); return ticketPromptView(lang); },
    renewals: async () => { await ensureOrderDisplayNumbers().catch(() => 0); return renewalsView(await listOrders(user.id), lang); },
    spin: async () => spinView(await spinStatus(user.id), lang),
    gift: async () => giftCardView(lang, await getBalance(user.id), await listUserGiftCards(user.id).catch(() => [])),
    'gift:redeem': async () => { await setGiftWaiting(user.id); return giftPromptView(lang); },
    'gift:create': async () => giftCreateView(lang, await getBalance(user.id)),
    'gift:create:custom': async () => { await setGiftCreateWaiting(user.id); return giftCreatePromptView(lang); },
    vip: async () => { const spent = await lifetimeSpentToman(user.id); return vipView(await vipStatus(user.id, spent), lang); },
    status: async () => systemStatusView(systemStatus({ maintenance: await maintenanceOn(), usdToman: await getUsdToman().catch(()=>null), flags: await featureFlags() }), lang),
    noop: () => ({ text: '…', reply_markup: mainMenu(lang, isAdminUser(user)) }),
  };
  if (user.id !== ADMIN_CHAT_ID && (data==='cart' && !await featureOn('cart'))) {
    try { await editMessageText({ chat_id: chatId, message_id: messageId, text: lang==='fa'?'🛠️ این بخش موقتاً غیرفعاله.':'🛠️ This section is temporarily disabled.', reply_markup: mainMenu(lang, isAdminUser(user)) }); } catch {}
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
  const allPageM = /^shop:all:(\d+)$/.exec(data);
  if (allPageM) {
    try { await editMessageText({ chat_id: chatId, message_id: messageId, ...(await allProductsView(lang, Number(allPageM[1]))) }); } catch {}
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
  if (purchasesPage) { await ensureOrderDisplayNumbers().catch(() => 0); const r=await listOrdersResult(user.id); view=purchasesView(r.error ? r.orders : await expirePendingOrders(user.id, r.orders), lang, r.error, Number(purchasesPage[1])); }
  else if (topupsPage) { const w=await getWallet(user.id); view=topupsView(w.topups, lang, w.balance, Number(topupsPage[1])); }
  else if (favToggle && shopProduct(favToggle[1])) {
    if (!await featureOn('favorites')) view={text:lang==='fa'?'❤️ علاقه‌مندی‌ها موقتاً غیرفعاله.':'❤️ Favorites are temporarily disabled.',reply_markup:mainMenu(lang, isAdminUser(user))};
    else { const r=await toggleFavorite(user.id, favToggle[1]);
      view = r.ok ? await shopProductView(shopProduct(favToggle[1]), lang, await getBotUsername(), r.favorite)
        : {text:lang==='fa'?'❌ ذخیره علاقه‌مندی انجام نشد.':'❌ Could not save favorite.',reply_markup:mainMenu(lang, isAdminUser(user))}; } }
  else if (reviewPick && shopProduct(reviewPick[1])) view=reviewPickView(shopProduct(reviewPick[1]), lang);
  else if (reviewRate && shopProduct(reviewRate[1])) {
    const orders=await listOrders(user.id);
    const bought=orders.some(o=>o.productId===reviewRate[1] && o.status==='paid');
    if (!await featureOn('reviews')) view={text:lang==='fa'?'⭐ امتیازدهی موقتاً غیرفعاله.':'⭐ Reviews are temporarily disabled.',reply_markup:mainMenu(lang, isAdminUser(user))};
    else if (!bought) view={text:lang==='fa'?'⭐ فقط خریدارانی که این محصول رو پرداخت کردن می‌تونن امتیاز بدن.':'⭐ Only verified buyers can rate this product.',reply_markup:mainMenu(lang, isAdminUser(user))};
    else { const r=await addReview(user.id, reviewRate[1], Number(reviewRate[2]));
      view={text:r?(lang==='fa'?`✅ امتیازت ثبت شد. میانگین محصول: ${r.average}/5 (${r.count} رأی)`:`✅ Rating saved. Product average: ${r.average}/5 (${r.count})`):(lang==='fa'?'❌ ثبت امتیاز انجام نشد.':'❌ Could not save rating.'),reply_markup:mainMenu(lang, isAdminUser(user))}; } }
  else if (faqM) view=faqView(lang, Number(faqM[1]));
  else if (trackM) { await ensureOrderDisplayNumbers().catch(() => 0); const o=await getOrder(user.id, trackM[1]); view=trackOrderView(o ? (await expirePendingOrders(user.id, [o]))[0] : null, lang); }
  else if (cartAdd && isProductAvailable(shopProduct(cartAdd[1]))) { const r=await addToCart(user.id, cartAdd[1]);
    view = r.error ? { text: lang==='fa'?'❌ سبد خرید موقتاً قابل ذخیره نیست. دوباره تلاش کن.':'❌ Cart could not be saved. Try again.', reply_markup:{inline_keyboard:[navRow(lang,'shop')]} }
      : await cartViewFor(user, lang); }
  else if (cartRemove) { await removeFromCart(user.id, Number(cartRemove[1])); view=await cartViewFor(user, lang); }
  else if (data==='cart:clear') { await clearCart(user.id); view=await cartView([], lang, await getBalance(user.id)); }
  else if (data==='cart:checkout:wallet' || data==='cart:checkout:support' || data==='cart:self:wallet' || data==='cart:self:support') {
    const ids=await getCart(user.id);
    const method=data.endsWith('wallet')?'wallet':'support';
    const items=ids.map(id=>shopProduct(id)).filter(Boolean);
    const tgItem=items.find(x=>isTelegramProduct(x));
    const ownTarget=data.startsWith('cart:self:') ? normalizeTelegramUsername(user.username) : null;
    if (!ids.length) view=await cartView([], lang, await getBalance(user.id));
    else if (tgItem && !ownTarget) {
      // Telegram items in a cart need a target account too; never create
      // a paid order with nobody to deliver to.
      await setTgTargetWaiting(user.id,{method:`cart:${method}`,productId:tgItem.id});
      const prompt=telegramTargetPromptView(tgItem,lang,null,user.username);
      const own=normalizeTelegramUsername(user.username);
      view={...prompt,reply_markup:{inline_keyboard:[
        [cb(lang==='fa'?`✅ برای همین اکانت فعال کن${own?` (@${own})`:''}`:`✅ Activate for this account${own?` (@${own})`:''}`,`cart:self:${method}`,'success')],
        navRow(lang,'cart')]}};
      if (data.startsWith('cart:self:'))
        view={...view,text:(lang==='fa'?'❌ اکانتت یوزرنیم نداره؛ آیدی مقصد رو دستی وارد کن.':'❌ Your account has no username; enter the target username manually.')+'\n\n'+view.text};
    } else {
      const rate=items.every(x=>isFixedTomanProduct(x)) ? null : await getPricingRates();
      const r = method==='wallet'
        ? await checkoutWallet(user, ids, rate, {targetUsername:ownTarget})
        : await checkoutSupport(user, ids, rate, {targetUsername:ownTarget});
      if (!r.ok) {
        const msg = { INSUFFICIENT: lang==='fa'?'❌ موجودی کیف پول برای همه سبد کافی نیست؛ چیزی کم نشد.':'❌ Wallet balance is not enough for the whole cart; nothing was charged.',
          UNAVAILABLE: lang==='fa'?'❌ یکی از محصولات سبد ناموجوده؛ سبد دست نخورده موند.':'❌ One cart item is unavailable; cart unchanged.',
          WALLET_LOCKED: lang==='fa'?'🔒 کیف پولت قفله؛ با پشتیبانی در تماس باش.':'🔒 Your wallet is locked; contact support.',
          TARGET_REQUIRED: lang==='fa'?'❌ آیدی اکانت مقصد رو وارد کن.':'❌ Enter the target username.',
          PROMO_RESERVED: lang==='fa'?'❌ کد تخفیف برای سفارش دیگه‌ای رزرو شده؛ چیزی کم نشد.':'❌ Discount code is reserved by another order; nothing was charged.',
          DAILY_LIMIT: lang==='fa'?'❌ سقف خرج روزانه کیف پول پر شده.':'❌ Daily wallet spending limit reached.' }[r.code]
          ?? (lang==='fa'?'❌ خرید انجام نشد و چیزی کم نشد. دوباره تلاش کن.':'❌ Checkout failed and nothing was charged. Try again.');
        view={ text:msg, reply_markup:{inline_keyboard:[navRow(lang,'cart')]} };
      } else {
        if (method==='support') for (const o of r.orders) await notifyPendingOrder(api, o, user);
        if (method==='wallet') for (const o of r.orders) await notifyPaidOrder(api, o, user);
        await clearCart(user.id);
        view={ text:[lang==='fa'?'✅ سفارش‌های سبد ثبت شدن':'✅ Cart orders created','',...r.orders.map(o=>`🧾 ${orderLabel(o)} · ${lang==='fa'?o.nameFa:o.nameEn}${o.targetUsername?` · @${o.targetUsername}`:''}`),'',
          method==='wallet'?(lang==='fa'?'از کیف پول پرداخت شد و فعال‌سازی شروع می‌شود.':'Paid from wallet; activation will start.'):(lang==='fa'?'شماره سفارش‌ها رو به پشتیبانی بفرست تا پرداخت رو تکمیل کنی.':'Send the order IDs to support to complete payment.')].join('\n'),
          reply_markup:{inline_keyboard:[navRow(lang,'purchases')]}};
      }
    }
  }
  else if (watchAdd) { await setWatchWaiting(user.id,watchAdd[1]); view=watchTargetPromptView(watchAdd[1],lang); }
  else if (watchRemove) { await removeWatch(user.id,watchRemove[1]); view=watchlistView(evaluateWatchlist(await getWatchlist(user.id),await currentPrices()),lang); }
  else if (data==='watch:check') view=watchlistView(evaluateWatchlist(await getWatchlist(user.id),await currentPrices()),lang);
  if (view) { try{await editMessageText({chat_id:chatId,message_id:messageId,...view});}catch{} return; }
  const cardManual=/^card:manual:(order|topup):([A-Za-z0-9-]+)$/.exec(data??'');
  if(cardManual){
    const kind=cardManual[1];
    let rec=kind==='order'?await getOrder(user.id,cardManual[2]):await getTopup(user.id,cardManual[2]);
    if(rec&&rec.status==='pending_payment'&&!rec.manualPaymentClaimedAt){
      const amount=kind==='order'?rec.priceToman:rec.amountToman;
      const m=manualCardFallback(rec,amount);
      const patch={manualPaymentClaimedAt:Date.now(),manualCardCode:m?.code??null,manualCardAmountRials:m?.amountRials??null,paymentMethod:'card'};
      rec=(kind==='order'?await updateOrder(user.id,rec.id,patch):await updateTopup(user.id,rec.id,patch))??{...rec,...patch};
      try{await api.sendMessage({chat_id:ADMIN_CHAT_ID,text:['💳 پرداخت دستی کارت‌به‌کارت اعلام شد','',
        `🧾 ${kind==='order'?'سفارش':'شارژ'}: ${kind==='order'?orderLabel(rec):rec.id}`,
        ...(kind==='order'?[`🛍 محصول: ${rec.nameFa}`]:[]),
        `💵 مبلغ دقیق: ${(m?.amountRials??0).toLocaleString('en-US')} ریال (کد یکتا: ${m?.code??'—'})`,
        `👤 مشتری: ${user.username?'@'+user.username:user.id}`,`🆔 شناسه مشتری: ${user.id}`,'',
        'واریز رو توی پیامک بانک با کد یکتا چک کن و بعد ثبت پرداخت دستی بزن.'].join('\n')});}catch{}
    }
    view=kind==='order'?(rec?cardGozarOrderView(rec,lang):trackOrderView(null,lang)):(rec?cardGozarTopupView(rec,lang,await getBalance(user.id)):topupStatusView(null,lang,await getBalance(user.id)));
    await show(view); return;
  }
  const cardCreate=/^card:create:(order|topup):([A-Za-z0-9-]+)$/.exec(data??'');
  if(cardCreate){
    if(cardCreate[1]==='order'){
      const order=await getOrder(user.id,cardCreate[2]);
      if(!order || order.status!=='pending_payment' || isExpired(order))
        view=order?cardGozarOrderView(order,lang):trackOrderView(null,lang);
      else { const { record, error } = await attachCardGozarOrder(order,user); view=cardGozarOrderView(record ?? order,lang,error?.code==='LOCKED'?(lang==='fa'?'⏳ لینک پرداخت در حال ساخته شدنه؛ چند ثانیه بعد دوباره بزن.':'⏳ Payment link is being created; tap again in a few seconds.'):null); }
    } else {
      const topup=await getTopup(user.id,cardCreate[2]);
      if(!topup || topup.status!=='pending_payment' || isExpired(topup))
        view=topup?cardGozarTopupView(topup,lang,await getBalance(user.id)):topupStatusView(null,lang,await getBalance(user.id));
      else { const { record, error } = await attachCardGozarTopup(topup,user); view=cardGozarTopupView(record ?? topup,lang,await getBalance(user.id),error?.code==='LOCKED'?(lang==='fa'?'⏳ لینک پرداخت در حال ساخته شدنه؛ چند ثانیه بعد دوباره بزن.':'⏳ Payment link is being created; tap again in a few seconds.'):null); }
    }
    await show(view);
    return;
  }
  const cardCheck=/^card:check:(order|topup):([A-Za-z0-9-]+)$/.exec(data??'');
  if(cardCheck){
    const fa=lang==='fa';
    if(cardCheck[1]==='order'){
      let order=await getOrder(user.id,cardCheck[2]);
      if(!order){
        view=trackOrderView(null,lang);
      } else if(order.status==='paid'){
        view=cardGozarOrderView(order,lang);
      } else if(!order.cardgozarInvoiceId || !order.priceToman){
        // No stored invoice (e.g. order created while the gateway key
        // was missing): create/attach one now and stay on the CardGozar
        // screen with pay + check buttons. Never drop to support here;
        // support cannot tell whether CardGozar was paid.
        const { record, error } = await attachCardGozarOrder(order,user);
        view=cardGozarOrderView(record ?? order,lang,error?.code==='LOCKED'?(fa?'⏳ لینک پرداخت در حال ساخته شدنه؛ چند ثانیه بعد دوباره بزن.':'⏳ Payment link is being created; tap again in a few seconds.'):(fa?'👇 اول با لینک پرداخت کارت‌به‌کارت کن، بعد «بررسی پرداخت» رو بزن تا از کارت‌گذر استعلام بگیرم.':'👇 Pay via the link first, then tap Check payment so I can verify with CardGozar.'));
      } else {
        const verification=await verifyCardGozarInvoice({
          invoiceId:order.cardgozarInvoiceId, reference:order.id, amountToman:order.priceToman,
        });
        const confirmed=await confirmCardGozarOrder(user.id,order,verification);
        order=confirmed.order ?? order;
        if(confirmed.code==='PAID_AFTER_EXPIRY'&&!order.cardgozarExpiredAlertAt){
          await updateOrder(user.id,order.id,{cardgozarExpiredAlertAt:Date.now()});
          try{await api.sendMessage({chat_id:ADMIN_CHAT_ID,text:`🚨 پرداخت کارت‌به‌کارت سفارش منقضی/لغوشده دریافت شد\n🧾 ${orderLabel(order)}\n💵 ${order.priceToman.toLocaleString('en-US')} تومان\n🆔 مشتری: ${user.id}\nنیازمند بررسی و بازپرداخت دستی.`});}catch{}
        }
        if(confirmed.newlyPaid) await notifyCardGozarPaid('order',order,user);
        view=cardGozarOrderView(order,lang,confirmed.ok?null:(!verification.ok?(fa?'⚠️ استعلام از کارت‌گذر انجام نشد؛ پرداختت ثبت نشده فرض نمی‌شه. چند ثانیه بعد دوباره «بررسی پرداخت» رو بزن.':'⚠️ Could not query CardGozar; your payment is not assumed lost. Tap Check payment again shortly.'):(fa?'⏳ کارت‌گذر هنوز پرداختی برای این فاکتور ثبت نکرده. اگه تازه پرداخت کردی، چند دقیقه بعد دوباره بررسی کن.':'⏳ CardGozar has not recorded a payment for this invoice yet. If you just paid, check again in a few minutes.')));
      }
    } else {
      let topup=await getTopup(user.id,cardCheck[2]);
      if(!topup){
        view=topupStatusView(null,lang,await getBalance(user.id));
      } else if(topup.status==='paid'){
        view=cardGozarTopupView(topup,lang,await getBalance(user.id));
      } else if(!topup.cardgozarInvoiceId){
        const { record, error } = await attachCardGozarTopup(topup,user);
        view=cardGozarTopupView(record ?? topup,lang,await getBalance(user.id),error?.code==='LOCKED'?(fa?'⏳ لینک پرداخت در حال ساخته شدنه؛ چند ثانیه بعد دوباره بزن.':'⏳ Payment link is being created; tap again in a few seconds.'):(fa?'👇 اول با لینک پرداخت کارت‌به‌کارت کن، بعد «بررسی پرداخت» رو بزن تا از کارت‌گذر استعلام بگیرم.':'👇 Pay via the link first, then tap Check payment so I can verify with CardGozar.'));
      } else {
        const verification=await verifyCardGozarInvoice({
          invoiceId:topup.cardgozarInvoiceId, reference:topup.id, amountToman:topup.amountToman,
        });
        const confirmed=await confirmCardGozarTopup(user.id,topup,verification);
        topup=confirmed.topup ?? topup;
        if(confirmed.code==='PAID_AFTER_EXPIRY'&&!topup.cardgozarExpiredAlertAt){
          await updateTopup(user.id,topup.id,{cardgozarExpiredAlertAt:Date.now()});
          try{await api.sendMessage({chat_id:ADMIN_CHAT_ID,text:`🚨 پرداخت کارت‌به‌کارت شارژ منقضی/لغوشده دریافت شد\n🧾 ${topup.id}\n💵 ${topup.amountToman.toLocaleString('en-US')} تومان\n🆔 مشتری: ${user.id}\nنیازمند بررسی و بازپرداخت دستی.`});}catch{}
        }
        if(confirmed.newlyPaid) await notifyCardGozarPaid('topup',topup,user);
        view=cardGozarTopupView(topup,lang,confirmed.balance ?? await getBalance(user.id),confirmed.ok?null:(!verification.ok?(fa?'⚠️ استعلام از کارت‌گذر انجام نشد؛ پرداختت ثبت نشده فرض نمی‌شه. چند ثانیه بعد دوباره «بررسی پرداخت» رو بزن.':'⚠️ Could not query CardGozar; your payment is not assumed lost. Tap Check payment again shortly.'):(fa?'⏳ کارت‌گذر هنوز پرداختی برای این فاکتور ثبت نکرده. اگه تازه پرداخت کردی، چند دقیقه بعد دوباره بررسی کن.':'⏳ CardGozar has not recorded a payment for this invoice yet. If you just paid, check again in a few minutes.')));
      }
    }
    await show(view);
    return;
  }

  if(/^(shop:pay|shop:tgself|shop:tgconfirm|topup:pay):trx(:|$)/.test(data)){
    view={text:lang==='fa'?'🔴 پرداخت با ترون (TRX) فعلاً حذف شده. یه روش دیگه انتخاب کن؛ تتر روی شبکه TON خودکار فعاله.':'🔴 Tron (TRX) payment is removed for now. Pick another method; USDT on TON is automatic.',reply_markup:{inline_keyboard:[navRow(lang,'menu')]}};
    await show(view); return;
  }
  const tonCheck=/^ton:check:(order|topup):([A-Za-z0-9-]+)$/.exec(data??'');
  if(tonCheck){
    const fa=lang==='fa';
    if(tonCheck[1]==='order'){
      let order=await getOrder(user.id,tonCheck[2]);
      if(!order) view=trackOrderView(null,lang);
      else if(order.status==='paid') view=tonOrderView(order,lang);
      else {
        order=await attachTonOrder(order);
        if(!order.tonAmountNano) view=tonOrderView(order,lang);
        else {
          const verification=await verifyTonPayment(order);
          const confirmed=await confirmTonOrder(user.id,order,verification);
          order=confirmed.order ?? order;
          if(confirmed.code==='PAID_AFTER_EXPIRY'&&!order.tonExpiredAlertAt){
            await updateOrder(user.id,order.id,{tonExpiredAlertAt:Date.now()});
            try{await api.sendMessage({chat_id:ADMIN_CHAT_ID,text:`🚨 پرداخت TON سفارش منقضی/لغوشده دریافت شد\n🧾 ${orderLabel(order)}\n🆔 مشتری: ${user.id}\nنیازمند بررسی و بازپرداخت دستی.`});}catch{}
          }
          if(confirmed.newlyPaid) await notifyTonPaid('order',order,user);
          view=tonOrderView(order,lang,confirmed.ok?null:(!verification.ok?(fa?'⚠️ استعلام آن‌چین انجام نشد؛ پرداختت ثبت نشده فرض نمی‌شه. چند ثانیه بعد دوباره «بررسی پرداخت» رو بزن.':'⚠️ On-chain query failed; tap Check payment again shortly.'):(fa?'⏳ هنوز انتقالی با این مبلغ و کامنت روی شبکه TON پیدا نشد. اگه تازه پرداخت کردی، چند ثانیه بعد دوباره بررسی کن و مطمئن شو کامنت دقیقاً شماره سفارشه.':'⏳ No transfer with this amount and comment found on TON yet. Check again shortly.')));
        }
      }
    } else {
      let topup=await getTopup(user.id,tonCheck[2]);
      if(!topup) view=topupStatusView(null,lang,await getBalance(user.id));
      else if(topup.status==='paid') view=tonTopupView(topup,lang,await getBalance(user.id));
      else {
        topup=await attachTonTopup(topup);
        if(!topup.tonAmountNano) view=tonTopupView(topup,lang,await getBalance(user.id));
        else {
          const verification=await verifyTonPayment(topup);
          const confirmed=await confirmTonTopup(user.id,topup,verification);
          topup=confirmed.topup ?? topup;
          if(confirmed.code==='PAID_AFTER_EXPIRY'&&!topup.tonExpiredAlertAt){
            await updateTopup(user.id,topup.id,{tonExpiredAlertAt:Date.now()});
            try{await api.sendMessage({chat_id:ADMIN_CHAT_ID,text:`🚨 پرداخت TON شارژ منقضی/لغوشده دریافت شد\n🧾 ${topup.id}\n🆔 مشتری: ${user.id}\nنیازمند بررسی و بازپرداخت دستی.`});}catch{}
          }
          if(confirmed.newlyPaid) await notifyTonPaid('topup',topup,user);
          view=tonTopupView(topup,lang,confirmed.balance ?? await getBalance(user.id),confirmed.ok?null:(!verification.ok?(fa?'⚠️ استعلام آن‌چین انجام نشد؛ چند ثانیه بعد دوباره «بررسی پرداخت» رو بزن.':'⚠️ On-chain query failed; tap Check payment again shortly.'):(fa?'⏳ هنوز انتقالی با این مبلغ و کامنت روی شبکه TON پیدا نشد. کامنت باید دقیقاً شماره شارژ باشه.':'⏳ No matching TON transfer found yet.')));
        }
      }
    }
    await show(view);
    return;
  }
  const usdtCheck=/^usdt:check:(order|topup):([A-Za-z0-9-]+)$/.exec(data??'');
  if(usdtCheck){
    const fa=lang==='fa';
    if(usdtCheck[1]==='order'){
      let order=await getOrder(user.id,usdtCheck[2]);
      if(!order) view=trackOrderView(null,lang);
      else if(order.status==='paid') view=usdtOrderView(order,lang);
      else {
        order=await attachUsdtOrder(order);
        if(!order.usdtAmountMicro) view=usdtOrderView(order,lang);
        else {
          const verification=await verifyUsdtPayment(order);
          const confirmed=await confirmUsdtOrder(user.id,order,verification);
          order=confirmed.order ?? order;
          if(confirmed.code==='PAID_AFTER_EXPIRY'&&!order.usdtExpiredAlertAt){
            await updateOrder(user.id,order.id,{usdtExpiredAlertAt:Date.now()});
            try{await api.sendMessage({chat_id:ADMIN_CHAT_ID,text:`🚨 پرداخت تتر سفارش منقضی/لغوشده دریافت شد\n🧾 ${orderLabel(order)}\n🆔 مشتری: ${user.id}\nنیازمند بررسی و بازپرداخت دستی.`});}catch{}
          }
          if(confirmed.newlyPaid) await notifyUsdtPaid('order',order,user);
          view=usdtOrderView(order,lang,confirmed.ok?null:(!verification.ok?(fa?'⚠️ استعلام آن‌چین انجام نشد؛ پرداختت ثبت نشده فرض نمی‌شه. چند ثانیه بعد دوباره «بررسی پرداخت» رو بزن.':'⚠️ On-chain query failed; tap Check payment again shortly.'):(fa?'⏳ هنوز انتقال تتری با این مبلغ و کامنت روی شبکه TON پیدا نشد. اگه تازه پرداخت کردی، چند ثانیه بعد دوباره بررسی کن و مطمئن شو کامنت دقیقاً شماره سفارشه و شبکه TON بوده.':'⏳ No USDT transfer with this amount and comment found on TON yet. Check again shortly.')));
        }
      }
    } else {
      let topup=await getTopup(user.id,usdtCheck[2]);
      if(!topup) view=topupStatusView(null,lang,await getBalance(user.id));
      else if(topup.status==='paid') view=usdtTopupView(topup,lang,await getBalance(user.id));
      else {
        topup=await attachUsdtTopup(topup);
        if(!topup.usdtAmountMicro) view=usdtTopupView(topup,lang,await getBalance(user.id));
        else {
          const verification=await verifyUsdtPayment(topup);
          const confirmed=await confirmUsdtTopup(user.id,topup,verification);
          topup=confirmed.topup ?? topup;
          if(confirmed.code==='PAID_AFTER_EXPIRY'&&!topup.usdtExpiredAlertAt){
            await updateTopup(user.id,topup.id,{usdtExpiredAlertAt:Date.now()});
            try{await api.sendMessage({chat_id:ADMIN_CHAT_ID,text:`🚨 پرداخت تتر شارژ منقضی/لغوشده دریافت شد\n🧾 ${topup.id}\n🆔 مشتری: ${user.id}\nنیازمند بررسی و بازپرداخت دستی.`});}catch{}
          }
          if(confirmed.newlyPaid) await notifyUsdtPaid('topup',topup,user);
          view=usdtTopupView(topup,lang,confirmed.balance ?? await getBalance(user.id),confirmed.ok?null:(!verification.ok?(fa?'⚠️ استعلام آن‌چین انجام نشد؛ چند ثانیه بعد دوباره «بررسی پرداخت» رو بزن.':'⚠️ On-chain query failed; tap Check payment again shortly.'):(fa?'⏳ هنوز انتقال تتری با این مبلغ و کامنت روی شبکه TON پیدا نشد. کامنت باید دقیقاً شماره شارژ باشه و شبکه TON.':'⏳ No matching USDT transfer found yet.')));
        }
      }
    }
    await show(view);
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
  const tuPay=/^topup:pay:(card|stars|usdt|ton):([A-Za-z0-9-]+)$/.exec(data??'');
  if(tuPay){
    let topup=await getTopup(user.id,tuPay[2]);
    if(!topup) return;
    if(topup.status!=='pending_payment' || isExpired(topup)) return;
    const firstManualChoice = !topup.paymentMethod;
    topup=await updateTopup(user.id,topup.id,{paymentMethod:tuPay[1]});
    if(!topup) return;
    if(tuPay[1]==='card'){
      const { record } = await attachCardGozarTopup(topup,user);
      view=cardGozarTopupView(record ?? topup,lang,await getBalance(user.id));
    } else if(tuPay[1]==='ton'){
      topup=await attachTonTopup(topup);
      view=tonTopupView(topup,lang,await getBalance(user.id));
    } else if(tuPay[1]==='usdt'){
      topup=await attachUsdtTopup(topup);
      view=usdtTopupView(topup,lang,await getBalance(user.id));
    } else {
      if(tuPay[1]!=='stars' && firstManualChoice) await notifyPendingTopup(api, topup, user);
      view=tuPay[1]==='stars' ? topupStarsView(topup,lang) : topupInstructionsView(topup,tuPay[1],lang);
    }
    try{await editMessageText({ chat_id: chatId, message_id: messageId, ...view });}catch{}
    return;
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
        description: `${lang==='fa'?order.nameFa:order.nameEn} · ${orderLabel(order)}`,
        payload: order.id,
        provider_token: '',
        currency: 'XTR',
        prices: [{ label: lang==='fa'?'استارز تلگرام':'Telegram Stars', amount: stars }],
      });
      return;
    }
    if(starsAct[1]==='cancel' && order){
      const r=await cancelOrder(user.id,order.id,{by:'customer'});
      view=starsStatusView(r.order ?? order,lang);
    } else {
      view=starsStatusView(order,lang);
    }
    try{await editMessageText({ chat_id: chatId, message_id: messageId, ...view });}catch{}
    return;
  }
  const orderCancelM=/^order:cancel:([A-Za-z0-9-]+)$/.exec(data??'');
  if(orderCancelM){
    const r=await cancelOrder(user.id,orderCancelM[1],{by:'customer'});
    const o=r.order ?? await getOrder(user.id,orderCancelM[1]);
    view=o ? trackOrderView(o,lang) : trackOrderView(null,lang);
    if(r.ok && !r.already) view={...view,text:(lang==='fa'?'❌ سفارش لغو شد.\n\n':'❌ Order cancelled.\n\n')+view.text};
    else if(!r.ok && r.code==='NOT_PENDING') view={...view,text:(lang==='fa'?'⚠️ فقط سفارش در انتظار پرداخت قابل لغوه.\n\n':'⚠️ Only pending orders can be cancelled.\n\n')+view.text};
    else if(!r.ok && r.code==='EXPIRED') view={...view,text:(lang==='fa'?'⌛ این سفارش منقضی شده.\n\n':'⌛ This order expired.\n\n')+view.text};
    try{await editMessageText({chat_id:chatId,message_id:messageId,...view});}catch{try{await api.sendMessage({chat_id:chatId,...view});}catch{}}
    return;
  }
  const tgSelf=/^shop:tgself:(card|wallet|stars|usdt|ton):([a-z0-9_-]+)$/.exec(data??'');
  // Legacy confirm buttons on old messages still work, but no new
  // second-confirmation step is ever shown (Martin, 2026-12-24).
  const tgConfirm=/^shop:tgconfirm:(card|wallet|stars|usdt|ton):([a-z0-9_-]+):([A-Za-z][A-Za-z0-9_]{4,31})$/.exec(data??'');
  const pay=tgConfirm ? [data,tgConfirm[1],tgConfirm[2]]
    : tgSelf && isProductAvailable(shopProduct(tgSelf[2])) && isTelegramProduct(shopProduct(tgSelf[2])) && normalizeTelegramUsername(user.username) ? [data,tgSelf[1],tgSelf[2]]
    : /^shop:pay:(card|wallet|stars|usdt|ton):([a-z0-9_-]+)$/.exec(data??'');
  const targetUsername=tgConfirm ? normalizeTelegramUsername(tgConfirm[3])
    : pay && tgSelf ? normalizeTelegramUsername(user.username) : null;
  if(tgSelf && !pay){
    const prompt=telegramTargetPromptView(shopProduct(tgSelf[2]),lang,tgSelf[1],null);
    view={...prompt,text:(lang==='fa'?'❌ اکانتت یوزرنیم نداره؛ آیدی مقصد رو دستی وارد کن.':'❌ Your account has no username; enter the target username manually.')+'\n\n'+prompt.text};
    try{await editMessageText({ chat_id: chatId, message_id: messageId, ...view });}catch{try{await api.sendMessage({chat_id:chatId,...view});}catch{}}
    return;
  }
  if(pay && user.id!==ADMIN_CHAT_ID && !await featureOn('shop')){
    try{await editMessageText({chat_id:chatId,message_id:messageId,text:lang==='fa'?'🛠️ فروشگاه موقتاً غیرفعاله.':'🛠️ Shop is temporarily disabled.',reply_markup:mainMenu(lang, isAdminUser(user))});}catch{} return;
  }
  if(pay && isGramProduct(shopProduct(pay[2])) && ['ton','stars'].includes(pay[1])){
    view={text:lang==='fa'?'💎 گرام(تون) با تون یا استارز قابل پرداخت نیست؛ کارت‌به‌کارت، کیف پول یا تتر رو انتخاب کن.':'💎 Gram (TON) cannot be paid with TON or Stars; choose card, wallet or USDT.',reply_markup:{inline_keyboard:[navRow(lang,`shop:order:${pay[2]}`)]}};
    await show(view); return;
  }
  if(pay && isProductAvailable(shopProduct(pay[2])) && isTelegramProduct(shopProduct(pay[2])) && !targetUsername){
    await setTgTargetWaiting(user.id,{method:pay[1],productId:pay[2]});
    view=telegramTargetPromptView(shopProduct(pay[2]),lang,pay[1],user.username);
    try{await editMessageText({ chat_id: chatId, message_id: messageId, ...view });}catch{try{await api.sendMessage({chat_id:chatId,...view});}catch{}}
    return;
  }
  if(pay && isProductAvailable(shopProduct(pay[2]))){
    const product=shopProduct(pay[2]);
    const stars=isFixedTomanProduct(product);
    // Fixed-Toman products (incl. legacy tgconfirm buttons) never need a
    // rate for card/wallet; Stars/USDT/TON payment converts the fixed
    // Toman price at the live rate, so those methods fetch it.
    const rate=stars && pay[1]!=='usdt' && !(isPremiumProduct(product) && ['ton','stars'].includes(pay[1])) ? null : await getPricingRates();
    if(isPremiumProduct(product) && ((pay[1]==='stars'||pay[1]==='usdt') && !rate?.usdToman || pay[1]==='ton' && !rate?.tonToman)){
      view={text:lang==='fa'?'❌ نرخ لحظه‌ای برای این روش پرداخت در دسترس نیست؛ چند ثانیه بعد دوباره بزن یا کارت‌به‌کارت/کیف پول رو انتخاب کن.':'❌ Live rate unavailable for this payment method; try again shortly or pick card/wallet.',reply_markup:{inline_keyboard:[navRow(lang,`shop:order:${pay[2]}`)]}};
      await show(view); return;
    }
    await cancelSupersededPending(user.id, product.id, targetUsername, pay[1]);
    let order;
    if(pay[1]==='wallet'){
      const r=await checkoutWallet(user,[pay[2]],rate,{targetUsername});
      if(!r.ok){ const reason={INSUFFICIENT:lang==='fa'?'❌ موجودی کیف پولت کافی نیست؛ چیزی کم نشد. اول افزایش اعتبار بده یا روش دیگه‌ای انتخاب کن.':'❌ Wallet balance is insufficient; nothing was charged. Top up or pick another method.',
          WALLET_LOCKED:lang==='fa'?'🔒 کیف پولت قفله؛ با پشتیبانی در تماس باش.':'🔒 Your wallet is locked; contact support.',
          PROMO_RESERVED:lang==='fa'?'❌ کد تخفیف برای سفارش دیگه‌ای رزرو شده؛ چیزی کم نشد.':'❌ Discount code is reserved by another order; nothing was charged.',
          DAILY_LIMIT:lang==='fa'?'❌ سقف خرج روزانه کیف پول پر شده.':'❌ Daily wallet spending limit reached.'}[r.code]
          ??(lang==='fa'?'❌ خرید انجام نشد و چیزی کم نشد. دوباره تلاش کن.':'❌ Purchase failed and nothing was charged. Try again.');
        view={text:reason,reply_markup:{inline_keyboard:[[cb(lang==='fa'?'👛 افزایش اعتبار':'👛 Add funds','addfunds','success')],navRow(lang,`shop:order:${pay[2]}`)]}};
        await show(view); return; }
      order=r.orders[0]; await notifyPaidOrder(api,order,user); view=paymentSuccessView(order,lang); await show(view); return;
    } else {
      let info=await effectiveDiscountInfo(user.id,pay[2]);
      order=await createOrder(user,product,rate,{paymentMethod:pay[1],discount:info.percent,discountCode:info.code,targetUsername});
      // A reserved/exhausted discount code makes createOrder return null;
      // that is not a rate failure and must not dead-end the legacy
      // confirm button. Retry once without the code (loyalty/spin/VIP
      // still apply) so the fixed-price Stars order can proceed.
      if(!order && info.code){
        info=await effectiveDiscountInfo(user.id,pay[2],{excludePromo:true});
        order=await createOrder(user,product,rate,{paymentMethod:pay[1],discount:info.percent,discountCode:null,targetUsername});
      }
      // Recovery: an earlier tap may have persisted the order (invoice
      // created) but died before showing payment. Reuse that pending
      // order instead of dead-ending on "order could not be created".
      if(!order){
        const existing=await listOrders(user.id);
        order=existing.find((o)=>o.productId===product.id&&o.paymentMethod===pay[1]
          &&(o.targetUsername??null)===(targetUsername??null)
          &&o.status==='pending_payment'&&Date.now()-(o.createdAt??0)<86400000)??null;
      }
      if(!order){ view={text:stars
          ? (lang==='fa'?'❌ سفارش ساخته نشد. چند ثانیه بعد دوباره بزن.':'❌ Order could not be created. Try again shortly.')
          : (lang==='fa'?'❌ سفارش ساخته نشد؛ نرخ لحظه‌ای در دسترس نیست. چند ثانیه بعد دوباره بزن.':'❌ Order could not be created; live rate unavailable. Try again shortly.'),
        reply_markup:{inline_keyboard:[navRow(lang,`shop:order:${pay[2]}`)]}};
        try{await editMessageText({ chat_id: chatId, message_id: messageId, ...view });}catch{try{await api.sendMessage({chat_id:chatId,...view});}catch{}} return; }
      if(pay[1]==='card'){
        const { record, error } = await attachCardGozarOrder(order,user);
        view=cardGozarOrderView(record ?? order,lang,error?.code==='LOCKED'?(lang==='fa'?'⏳ لینک پرداخت در حال ساخته شدنه؛ چند ثانیه بعد دوباره بزن.':'⏳ Payment link is being created; tap again in a few seconds.'):null);
        await show(view);
        return;
      }
      if(pay[1]==='ton'){
        order=await attachTonOrder(order,rate);
        view=tonOrderView(order,lang);
        await show(view);
        return;
      }
      if(pay[1]==='usdt'){
        order=await attachUsdtOrder(order,rate);
        view=usdtOrderView(order,lang);
        await show(view);
        return;
      }
      if(pay[1]!=='stars') await notifyPendingOrder(api, order, user);
    }
    view=pay[1]==='stars' ? starsInvoiceView(order,lang) : paymentInstructionsView(order,pay[1],lang);
    await show(view);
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
  else if(data==='shop:gram-custom'){ await setGramWaiting(user.id); view=gramCustomPromptView(lang); }
  else if(tgsub && telegramSubcategory(tgsub[1])){
    const sc=telegramSubcategory(tgsub[1]);
    view = sc.id==='tg-stars' ? await shopTelegramStarsView(lang)
      : sc.id==='tg-ton' ? await shopTelegramGramView(lang)
      : sc.id==='tg-premium' ? await shopTelegramPremiumView(lang)
      : await shopProductListView(`${sc.icon} ${lang==='fa'?sc.nameFa:sc.name}`,shopProducts('telegram',sc.id),lang,'shop:cat:telegram');
  }
  const sub=/^shop:(?:refresh:)?sub:([a-z0-9]+)$/.exec(data??'');
  const prod=/^shop:(?:refresh:)?product:([a-z0-9_-]+)$/.exec(data??'');
  const grp=/^shop:group:([a-z]+)$/.exec(data??'');
  if(!view && data==='shop:coming') view=shopComingSoonView(lang);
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
  try{await editMessageText({ chat_id: chatId, message_id: messageId, ...view });}catch{ try{await api.sendMessage({chat_id:chatId,...view});}catch{} }
}
