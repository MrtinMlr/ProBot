import { api, tasks, kv, EndpointError } from 'sdk';
import { ADMIN_CHAT_ID, SUPPORT_USERNAME, CHANNELS } from '../lib/config.js';
import { SHOP_CATEGORIES, SHOP_GROUPS, groupProducts, aiHubSubcategories, SHOP_PRODUCTS, shopProduct, shopProducts, searchProducts, popularProducts, finalPriceUsd, finalPriceTon, priceTomanFor, isTelegramProduct, isStarsProduct, isGramProduct, isPremiumProduct, isFixedTomanProduct, roundToman, discountedToman, isProductAvailable, TELEGRAM_SUBCATEGORIES, loadCatalog} from '../lib/shop.js';
import { getUsdToman, getPricingRates, currentPrices } from '../lib/rates.js';
import { listOrders, listOrdersResult, createOrder, getOrder, updateOrder, updateOrdersBatch, listAllOrders, listAllOrdersResult, listIndexErrorsResult, orderFulfillmentStatus, soldCounts, lifetimeSpentToman, setPromoApplied, getPromoApplied, normalizeTelegramUsername, normalizeTonWallet, cancelSupersededPending, orderLabel, ensureOrderDisplayNumbers, cancelOrder, deactivateOrder, expirePendingOrders, expireAllPendingOrders, findOrderSummaryByRef } from '../lib/orders.js';
import { checkoutWallet, activateOrder, refundOrder, effectiveDiscount, effectiveDiscountInfo, notifyPendingOrder, notifyPendingTopup, notifyPaidOrder } from '../lib/checkout.js';
import { getWallet, createTopup, getTopup, updateTopup, debitWallet, refundWallet, setWalletLocked, TOPUP_PRESETS, TOPUP_MIN, TOPUP_MAX, isExpired, starsForTopupToman } from '../lib/wallet.js';
import { createCardGozarInvoice, verifyCardGozarInvoice, confirmCardGozarOrder, confirmCardGozarTopup, normalizeCardGozarPaymentUrl, manualCardFallback } from '../lib/cardgozar.js';
import { tonNanoForOrder, tonNanoForTopup, tonInvoicePatch, tonPaymentUrl, verifyTonPayment, confirmTonOrder, confirmTonTopup, usdtMicroForOrder, usdtMicroForTopup, usdtInvoicePatch, usdtPaymentUrl, verifyUsdtPayment, confirmUsdtOrder, confirmUsdtTopup } from '../lib/ton.js';
import { getCart, getCartResult, addToCart, removeFromCart, clearCart, listKnownUsers, listKnownUsersResult, registerKnownUser, firstSeen, maintenanceOn, setMaintenance, loyaltyFor, getFavorites, getFavoritesResult, toggleFavorite, getWatchlist, addWatch, removeWatch, evaluateWatchlist } from '../lib/extras.js';
import { getLang, setLang, getBotUsername } from '../lib/user.js';
import { validateDiscountForUser, checkDiscountLimits, createAdminDiscountCode, listAdminDiscountCodes, deleteAdminDiscountCode } from '../lib/shop.js';
import { starsForUsd, navRow } from '../lib/menu.js';
import { referralCount, referralStats, listReferrals } from '../lib/referral.js';
import { isMarketingOptedOut } from '../lib/marketing.js';
import { withLock } from '../lib/reliability.js';
import { listJournal, listJournalResult, listNotificationQueue, listNotificationQueueResult, processNotificationQueue, enqueueBroadcast, reconciliation, analytics, expirySweep } from '../lib/reliability.js';
import { sqliteMigrationStatus, replayDeadLetters, listDeadLetters, processMirrorRetry } from '../lib/sqlmirror.js';
import { featureFlags, setFeatureFlag, featureOn, rateLimit, isBlacklisted, setBlacklisted, listBlacklist, addAdminNote, listAdminNotes, listAuditLog, listAuditLogResult, auditLog, createTicket, listTickets, listTicketsResult, listBlacklistResult, listUserTickets, listUserTicketsResult, updateTicket, addReview, productReviews, renewalReminders, monthlySpend, dailyRevenue, paginate, spinStatus, spinWheel, listReferralCodes, listReferralEvents, redeemGiftCard, createGiftCard, createGiftCardFromWallet, listUserGiftCards, listGiftCards, vipStatus, setVip, systemStatus, orderInvoiceText, ordersCsv, usersCsv } from '../lib/features.js';

// Single Mini App RPC endpoint. Identity comes only from verified initData;
// admin actions are re-checked server-side against ADMIN_CHAT_ID.
const pub = (p, rates, sold = {}, favorites = []) => ({
  id: p.id, category: p.category, subcategory: p.subcategory ?? null,
  nameFa: p.nameFa, nameEn: p.nameEn, descriptionFa: p.descriptionFa,
  pricing: isFixedTomanProduct(p) ? 'toman' : isTelegramProduct(p) ? 'ton' : 'usd', tonAmount: p.tonAmount ?? null, starsAmount: p.starsAmount ?? null,
  priceTon: finalPriceTon(p, rates?.tonUsd),
  // Fixed-Toman (Stars/Gram/Premium): USD shown is the fixed Toman price
  // converted at the live rate, never a stale list price.
  priceUsd: finalPriceUsd(p, rates?.tonUsd) ?? (rates?.usdToman && priceTomanFor(p, rates) ? Math.round(priceTomanFor(p, rates) / rates.usdToman * 100) / 100 : null), listUsd: p.priceUsd ?? null,
  priceToman: priceTomanFor(p, rates),
  stars: (finalPriceUsd(p, rates?.tonUsd) ?? (rates?.usdToman && priceTomanFor(p, rates) ? priceTomanFor(p, rates) / rates.usdToman : null)) ? starsForUsd(finalPriceUsd(p, rates?.tonUsd) ?? priceTomanFor(p, rates) / rates.usdToman) : null, apiCompany: p.apiCompany ?? null, apiInputPer1M: p.apiInputPer1M ?? null, apiOutputPer1M: p.apiOutputPer1M ?? null, sold: sold[p.id] ?? 0, available: isProductAvailable(p), favorite: favorites.includes(p.id), duration: (p.durationMonths ?? 1) >= 12 ? 'year' : 'month', durationMonths: p.durationMonths ?? null, slaHours: p.slaHours ?? 24, badges: p.badges ?? [], warrantyFa: p.warrantyFa, formatFa: p.formatFa, rating: p._rating ?? null,
});
const orderPub = (o) => o && ({
  id: o.id, displayNo: o.displayNo ?? null, userId: o.userId, username: o.username ?? null, targetUsername: o.targetUsername ?? null, targetWallet: o.targetWallet ?? null, productId: o.productId ?? null,
  nameFa: o.nameFa, nameEn: o.nameEn, cryptoSymbol: o.cryptoSymbol ?? null, cryptoAmount: o.cryptoAmount ?? null, priceUsd: o.priceUsd, priceToman: o.priceToman, priceTon: o.priceTon ?? null,
  status: o.status, activationStatus: o.activationStatus ?? 'not_started', refundStatus: o.refundStatus ?? null, fulfillmentStatus: orderFulfillmentStatus(o), discount: o.discount ?? 0,
  paymentMethod: o.paymentMethod ?? null, hasCardgozarInvoice: Boolean(o.cardgozarInvoiceId), cardgozarVerify: o.cardgozarVerify ?? null, manualPaidAt: o.manualPaidAt ?? null, tonAmount: o.tonAmount ?? null, tonAmountNano: o.tonAmountNano ?? null, tonComment: o.tonComment ?? null, tonPaymentAddress: o.tonPaymentAddress ?? null, tonPaymentUrl: tonPaymentUrl(o), usdtAmount: o.usdtAmount ?? null, usdtAmountMicro: o.usdtAmountMicro ?? null, usdtComment: o.usdtComment ?? null, usdtPaymentAddress: o.usdtPaymentAddress ?? null, usdtPaymentUrl: usdtPaymentUrl(o), createdAt: o.createdAt, paidAt: o.paidAt ?? null, cancelledAt: o.cancelledAt ?? null, expiredAt: o.expiredAt ?? null, deactivatedAt: o.deactivatedAt ?? null, cardgozarPaymentUrl: normalizeCardGozarPaymentUrl(o.cardgozarPaymentUrl, o.cardgozarInvoiceId), manualCard: (!o.cardgozarInvoiceId && o.cardgozarError && o.status==='pending_payment') ? manualCardFallback(o,o.priceToman) : null, manualPaymentClaimedAt: o.manualPaymentClaimedAt ?? null, timeline: o.timeline ?? [], deliveryEvidence: o.deliveryEvidence ?? null,
});

// Auto-confirm CardGozar payments: gateway has no webhook to us and the
// buyer may pay then never tap "check" (first real sale 2026-12-25 sat
// pending while gateway said paid). Sweep pending card orders whenever
// profile/admin data is loaded; confirm is idempotent.
async function reconcileCardOrder(order, notifyUser, { deferDiag = false } = {}) {
  if (!order || order.status !== 'pending_payment' || !order.cardgozarInvoiceId || !order.priceToman) return order;
  try {
    const verification = await verifyCardGozarInvoice({ invoiceId: order.cardgozarInvoiceId, reference: order.id, amountToman: order.priceToman });
    const confirmed = await confirmCardGozarOrder(order.userId, order, verification);
    if (confirmed.newlyPaid) await notifyPaidOrder(api, confirmed.order ?? order, notifyUser ?? { username: order.username });
    if (confirmed.order?.status === 'paid') return confirmed.order;
    // Never swallow why a gateway-paid order is still pending (first
    // sale sat pending with no visible cause): keep a sanitized
    // diagnostic on the order for the admin panel. No key/secret.
    const diag = { at: Date.now(), code: verification?.code ?? confirmed.code ?? 'NOT_PAID', httpStatus: verification?.status ?? null, paid: verification?.paid === true };
    const prev = order.cardgozarVerify;
    if (!prev || prev.code !== diag.code || diag.at - (prev.at ?? 0) > 60000) {
      // Batch sweep defers the diagnostic write: parallel updateOrder
      // calls for one user just spin on the same per-user lock.
      if (deferDiag) return { ...order, cardgozarVerify: diag, _diagDirty: true };
      const saved = await updateOrder(order.userId, order.id, { cardgozarVerify: diag }).catch(() => null);
      if (saved) return saved;
    }
    return { ...order, cardgozarVerify: diag };
  } catch (e) {
    return { ...order, cardgozarVerify: { at: Date.now(), code: 'RECONCILE_ERROR', httpStatus: null, paid: false } };
  }
}
async function reconcileCardOrders(orders, notifyUser) {
  const pendingAll = orders.filter((o) => o.status === 'pending_payment' && o.cardgozarInvoiceId);
  const pending = [...pendingAll.filter((o) => isExpired(o)), ...pendingAll.filter((o) => !isExpired(o))].slice(0, 10);
  if (!pending.length) return orders;
  const done = new Map();
  await Promise.all(pending.map(async (o) => { done.set(o.id, await reconcileCardOrder(o, notifyUser, { deferDiag: true })); }));
  const dirty = [...done.values()].filter((o) => o._diagDirty);
  if (dirty.length) {
    const byUser = new Map();
    for (const o of dirty) {
      if (!byUser.has(o.userId)) byUser.set(o.userId, []);
      byUser.get(o.userId).push({ id: o.id, patch: { cardgozarVerify: o.cardgozarVerify } });
    }
    for (const [uid, patches] of byUser)
      await updateOrdersBatch(uid, patches).catch(() => []);
    for (const o of dirty) delete o._diagDirty;
  }
  return orders.map((o) => done.get(o.id) ?? o);
}

async function profile(user) {
  await ensureOrderDisplayNumbers().catch(() => 0);
  const [wallet, ordersResult, joined, refs, refStats, favorites, ticketsR, referralList, referralEvents, referralCodes, spin, myGiftCards] = await Promise.all([
    getWallet(user.id), listOrdersResult(user.id), firstSeen(user),
    referralCount(user.id).catch(() => 0), referralStats(user.id).catch(() => null), getFavoritesResult(user.id),
    listUserTicketsResult(user.id).catch(() => ({tickets:[],error:true})), listReferrals(user.id).catch(() => []),
    listReferralEvents(user.id).catch(() => []), listReferralCodes(user.id).catch(() => []),
    spinStatus(user.id).catch(() => null), listUserGiftCards(user.id).catch(() => []),
  ]);
  const orders = await expirePendingOrders(user.id, await reconcileCardOrders(ordersResult.orders, user));
  const paid = orders.filter((o) => o.status === 'paid');
  const spent = await lifetimeSpentToman(user.id, orders);
  const vip = await vipStatus(user.id, spent).catch(() => null);
  return {
    user: { id: user.id, username: user.username ?? null, firstName: user.first_name ?? null },
    isAdmin: user.id === ADMIN_CHAT_ID,
    balance: wallet.error ? null : wallet.balance, walletError: wallet.error === true, ordersError: ordersResult.error, favorites: favorites.items, favoritesError: favorites.error, walletLocked: wallet.locked === true, ledger: (wallet.ledger ?? []).slice(0, 50),
    // My Services: digital subscriptions derived from real orders only.
    services: orders.filter((o) => ['paid','refunded'].includes(o.status)).map((o) => ({
      ...orderPub(o),
      serviceStatus: o.status === 'refunded' ? 'refunded' : o.activationStatus === 'activated' ? 'active' : o.activationStatus === 'deactivated' ? 'deactivated' : o.activationStatus === 'failed' ? 'failed' : 'pending_activation',
    })),
    topups: (wallet.topups ?? []).slice(0, 20).map((x) => ({ ...x, tonPaymentUrl: tonPaymentUrl(x), usdtPaymentUrl: usdtPaymentUrl(x) })),
    orders: orders.map(orderPub), paidCount: paid.length, spentToman: spent, spendChart: monthlySpend(orders), renewals: renewalReminders(orders, 30).map(x=>({orderId:x.order.id,nameFa:x.order.nameFa,productId:x.order.productId,expiresAt:x.expiresAt,daysLeft:x.daysLeft})), tickets: ticketsR.tickets, ticketsError: ticketsR.error,
    joinedAt: joined, referrals: refs, referralStats: refStats, referralList, referralEvents, referralCodes,
    loyalty: loyaltyFor(spent), support: SUPPORT_USERNAME,
    vip, spin, myGiftCards,
  };
}

async function cartState(user, rates) {
  const { items: ids, error: cartError } = await getCartResult(user.id);
  const items = (await Promise.all(ids.map(async (id, index) => {
    const p = shopProduct(id);
    if (!p) return null;
    // Per-item effective discount + per-item rounding, matching checkout.
    const discount = await effectiveDiscount(user.id, p.id);
    const finalUsd = finalPriceUsd(p, rates?.tonUsd);
    const priceUsd = finalUsd == null
      ? (rates?.usdToman && priceTomanFor(p, rates, discount) ? Math.round(priceTomanFor(p, rates, discount) / rates.usdToman * 100) / 100 : null)
      : Math.round(finalUsd * (1 - discount / 100) * 100) / 100;
    return { index, ...pub(p, rates), discount, priceUsd,
      priceTon: finalPriceTon(p, rates?.tonUsd, discount),
      priceToman: priceTomanFor(p, rates, discount),
      stars: priceUsd ? starsForUsd(priceUsd) : null };
  }))).filter(Boolean);
  return {
    error: cartError, items,
    totalUsd: Math.round(items.reduce((s, i) => s + (i.priceUsd || 0), 0) * 100) / 100, totalTon: Math.round(items.reduce((s,i)=>s+(i.priceTon||0),0)*10000)/10000,
    totalToman: items.some((i) => i.priceToman == null) ? null : items.reduce((s, i) => s + i.priceToman, 0),
    balance: await (async () => { const w = await getWallet(user.id); return w.error ? null : w.balance; })(),
  };
}

async function handleApp(input, ctx) {
  const user = ctx?.initData?.user;
  if (!user?.id) throw new EndpointError('احراز هویت انجام نشد. مینی‌اپ رو از داخل بات باز کن.', { code: 'UNAUTHORIZED' });
  const action = String(input?.action ?? '');
  const isAdmin = user.id === ADMIN_CHAT_ID;
  // Fire-and-forget must never surface as an unhandled rejection that
  // kills the whole endpoint invocation ("Server error").
  await registerKnownUser(user).catch(() => {});
  if (!isAdmin && await isBlacklisted(user.id) && !['bootstrap','ticket:create','ticket:list','status'].includes(action))
    throw new EndpointError('حسابت محدود شده. با پشتیبانی در تماس باش.', { code: 'BLACKLISTED' });
  if (!isAdmin && ['order:create','cart:checkout','wallet:topup','ticket:create','review:submit','gift:redeem','gift:create','spin:go','cardgozar:check','ton:check','usdt:check','promo:apply','favorite:toggle','order:cancel','cart:add','cart:remove','cart:clear'].includes(action)) {
    const rl = await rateLimit(user.id, 'miniapp-sensitive', 20, 60000);
    if (!rl.ok) throw new EndpointError('کمی آروم‌تر؛ چند ثانیه بعد دوباره تلاش کن.', { code: 'RATE_LIMITED' });
  }

  if (action.startsWith('admin:') && !isAdmin)
    throw new EndpointError('این بخش فقط برای ادمینه.', { code: 'FORBIDDEN' });
  if (!isAdmin && await maintenanceOn() && !['bootstrap', 'status'].includes(action))
    throw new EndpointError('پروبات موقتاً در حال تعمیر و به‌روزرسانیه. کمی بعد برگرد.', { code: 'MAINTENANCE' });

  if (!isAdmin && ['promo:apply','order:create'].includes(action) && !await featureOn('shop'))
    throw new EndpointError('فروشگاه موقتاً غیرفعاله.', { code: 'SHOP_DISABLED' });
  if (!isAdmin && ['cart:add','cart:checkout'].includes(action) && !await featureOn('cart'))
    throw new EndpointError('سبد خرید موقتاً غیرفعاله.', { code: 'CART_DISABLED' });
  if (!isAdmin && action==='cart:checkout' && !await featureOn('shop'))
    throw new EndpointError('فروشگاه موقتاً غیرفعاله.', { code: 'SHOP_DISABLED' });
  if (!isAdmin && (action==='promo:apply' || action==='gift:redeem')) {
    const rl=await rateLimit(user.id, action==='promo:apply'?'promo-code':'gift-code',10,600000);
    if(!rl.ok)throw new EndpointError('تلاش‌ها زیاده؛ کمی بعد دوباره تلاش کن.',{code:'RATE_LIMITED'});
  }
  await loadCatalog();
  const rates = await getPricingRates().catch(() => ({ usdToman: null, tonUsd: null, tonToman: null })); const rate = rates.usdToman;

  switch (action) {
    case 'bootstrap': {
      const [prof, cart, sold, maintenance, flags, botUsername, lang, watchRaw] = await Promise.all([
        profile(user), cartState(user, rates), soldCounts(), maintenanceOn(), featureFlags(),
        getBotUsername().catch(() => 'PromplyBot'), getLang(user).catch(() => 'fa'),
        getWatchlist(user.id).catch(() => []),
      ]);
      // Watchlist prices only when the user actually watches something:
      // currentPrices() re-fetches every rate source, and paying that
      // on every bootstrap for an empty list helped time the endpoint
      // out into "Server error" (2026-12-26).
      const watchlist = watchRaw.length
        ? evaluateWatchlist(watchRaw, await currentPrices().catch(() => ({})))
        : [];
      return {
        ok: true, maintenance, usdToman: rate, tonUsd: rates.tonUsd, tonToman: rates.tonToman, flags,
        categories: SHOP_CATEGORIES, groups: SHOP_GROUPS, subcategories: aiHubSubcategories(), telegramSubcategories: TELEGRAM_SUBCATEGORIES,
        popular: popularProducts().map((p) => pub(p, rates, sold, prof.favorites)),
        profile: prof, cart, topupPresets: TOPUP_PRESETS,
        channels: CHANNELS, botUsername, lang, watchlist,
        systemStatus: systemStatus({ maintenance, usdToman: rate, flags }),
      };
    }
    case 'catalog': {
      const q = String(input.query ?? '').trim().slice(0, 80);
      let list;
      if (q) list = searchProducts(q, 60);
      else if (input.category === 'popular') list = popularProducts();
      else if (input.category === 'all') list = SHOP_PRODUCTS;
      else if (input.category === 'aihub') list = shopProducts('aihub');
      else if (String(input.category ?? '').startsWith('api:')) list = shopProducts('aihub', String(input.category).slice(4));
      else if (String(input.category ?? '').startsWith('group:')) list = groupProducts(String(input.category).slice(6));
      else if (input.subcategory) list = shopProducts(String(input.subcategory).startsWith('tg-') ? 'telegram' : 'aihub', String(input.subcategory));
      else if (input.category === 'favorites') { const favs = await getFavorites(user.id); list = favs.map((id) => shopProduct(id)).filter(Boolean); }
      else if (input.category) list = shopProducts(String(input.category));
      else list = popularProducts();
      if (input.duration === 'month' || input.duration === 'year')
        list = list.filter((p) => ((p.durationMonths ?? 1) >= 12 ? 'year' : 'month') === input.duration);
      const maxUsd = Number(input.maxUsd);
      if (Number.isFinite(maxUsd) && maxUsd > 0) list = list.filter((p) => (finalPriceUsd(p, rates.tonUsd) ?? Infinity) <= maxUsd);
      if (input.sort === 'priceAsc') list = [...list].sort((a, b) => (finalPriceUsd(a, rates.tonUsd) ?? Infinity) - (finalPriceUsd(b, rates.tonUsd) ?? Infinity));
      if (input.sort === 'priceDesc') list = [...list].sort((a, b) => (finalPriceUsd(b, rates.tonUsd) ?? -Infinity) - (finalPriceUsd(a, rates.tonUsd) ?? -Infinity));
      const [sold, favorites] = await Promise.all([soldCounts(), getFavorites(user.id)]);
      const pg = paginate(list, Number(input.page) || 0, Math.min(200, Math.max(1, Number(input.pageSize) || 60)));
      const withRatings = await Promise.all(pg.items.map(async (p) => ({ ...p, _rating: await productReviews(p.id).catch(() => null) })));
      return { ok: true, usdToman: rate, tonUsd: rates.tonUsd, tonToman: rates.tonToman, products: withRatings.map((p) => pub(p, rates, sold, favorites)), page: pg.page, totalPages: pg.totalPages, total: pg.total };
    }
    case 'favorite:toggle': {
      const pid = String(input.productId ?? '');
      if (!shopProduct(pid)) throw new EndpointError('محصول پیدا نشد.');
      const r = await toggleFavorite(user.id, pid);
      if (!r.ok) throw new EndpointError('ذخیره علاقه‌مندی انجام نشد. دوباره تلاش کن.');
      return { ok: true, favorites: r.favorites, favorite: r.favorite };
    }
    case 'cart:add': {
      if (!isProductAvailable(shopProduct(String(input.productId ?? '')))) throw new EndpointError('این محصول فعلاً ناموجوده.');
      const r = await addToCart(user.id, String(input.productId));
      if (r.error) throw new EndpointError('سبد خرید موقتاً قابل ذخیره نیست. دوباره تلاش کن.', { code: 'CART_ERROR' });
      return { ok: true, full: !!r.full, cart: await cartState(user, rates) };
    }
    case 'cart:remove': {
      const r = await removeFromCart(user.id, Number(input.index));
      if (r.error) throw new EndpointError('حذف از سبد انجام نشد. دوباره تلاش کن.', { code: 'CART_ERROR' });
      return { ok: true, cart: await cartState(user, rates) };
    }
    case 'cart:clear':
      if (!await clearCart(user.id)) throw new EndpointError('خالی کردن سبد انجام نشد. دوباره تلاش کن.', { code: 'CART_ERROR' });
      return { ok: true, cart: await cartState(user, rates) };
    case 'cart:checkout': {
      const { items: ids, error: cartErr } = await getCartResult(user.id);
      if (cartErr) throw new EndpointError('سبد خرید موقتاً قابل خواندن نیست؛ چیزی کم نشد.', { code: 'CART_ERROR' });
      if (!ids.length) throw new EndpointError('سبد خرید خالیه.');
      const targetWallet=ids.some((id)=>isGramProduct(shopProduct(id)))?normalizeTonWallet(input.targetWallet??input.targetUsername):null;
      const targetUsername=targetWallet?null:normalizeTelegramUsername(input.targetUsername);
      if (ids.some((id)=>isTelegramProduct(shopProduct(id))&&!isGramProduct(shopProduct(id)))&&!targetUsername)
        throw new EndpointError('آیدی اکانت مقصد رو دقیق وارد کن؛ فعال‌سازی برای همین اکانت انجام می‌شه.',{code:'TARGET_USERNAME_REQUIRED'});
      if (ids.some((id)=>isGramProduct(shopProduct(id)))&&!targetUsername&&!targetWallet)
        throw new EndpointError('آیدی اکانت مورد نظر یا آدرس کیف پول مورد نظر را وارد کنید.',{code:'TARGET_USERNAME_REQUIRED'});
      if (!rate && ids.some((id) => !isFixedTomanProduct(shopProduct(id)))) throw new EndpointError('نرخ دلار الان در دسترس نیست؛ کمی بعد تلاش کن.');
      const r = await checkoutWallet(user, ids, rates, {targetUsername,targetWallet});
      if (!r.ok) {
        const msg = { INSUFFICIENT: 'موجودی کیف پول برای همه سبد کافی نیست؛ چیزی کم نشد.',
          PROMO_RESERVED: 'کد تخفیف برای سفارش دیگه‌ای رزرو شده؛ چیزی کم نشد.',
          UNAVAILABLE: 'یکی از محصولات سبد ناموجوده؛ سبد دست نخورده موند.',
          WALLET_LOCKED: 'کیف پولت قفله؛ با پشتیبانی در تماس باش.',
          DAILY_LIMIT: 'سقف خرج روزانه کیف پول پر شده.' }[r.code] ?? 'خرید انجام نشد و چیزی کم نشد. دوباره تلاش کن.';
        throw new EndpointError(msg, { code: r.code });
      }
      for (const o of r.orders) await notifyPaidOrder(api,o,user);
      await clearCart(user.id);
      return { ok: true, orders: r.orders.map(orderPub), profile: await profile(user), cart: await cartState(user, rates) };
    }
    case 'promo:apply': {
      const p = shopProduct(String(input.productId ?? ''));
      if (!isProductAvailable(p)) throw new EndpointError('این محصول فعلاً ناموجوده.');
      const code = String(input.code ?? '').trim().slice(0, 40);
      if (!code) throw new EndpointError('کد تخفیف رو وارد کن.');
      const check = await validateDiscountForUser(code, user.id, { priceUsd: finalPriceUsd(p, rates.tonUsd), productId: p.id });
      const limits = check.ok ? await checkDiscountLimits(code, user.id, { productId: p.id }) : check;
      if (!check.ok || !limits.ok) {
        const reason = !check.ok ? check.reason : limits.reason;
        throw new EndpointError({ expired: 'این کد تخفیف منقضی شده.', exhausted: 'ظرفیت استفاده از این کد تموم شده.',
          perUser: 'قبلاً از این کد استفاده کردی.', min: `این کد برای خریدهای بالای $${check.minUsd} است.`, not_yours: 'این کد تخفیف شخصی و مال کاربر دیگه‌ایه.', reserved: 'این کد برای یه سفارش در انتظار رزرو شده.', wrong_product: 'این کد فقط برای همون محصولیه که برات فرستادیم، روی این محصول اعمال نمی‌شه.' }[reason]
          ?? 'این کد تخفیف معتبر نیست.', { code: 'PROMO_INVALID' });
      }
      // Quota consumed only on actual payment, not on apply.
      if (!await setPromoApplied(user.id, p.id, check.percent, code))
        throw new EndpointError('ثبت کد تخفیف انجام نشد. دوباره تلاش کن.', { code: 'PROMO_ERROR' });
      const discount = await effectiveDiscount(user.id, p.id);
      const finalUsd = finalPriceUsd(p, rates.tonUsd);
      return { ok: true, percent: check.percent, discount,
        priceUsd: finalUsd == null
          ? (rates?.usdToman && priceTomanFor(p, rates, discount) ? Math.round(priceTomanFor(p, rates, discount) / rates.usdToman * 100) / 100 : null)
          : Math.round(finalUsd * (1 - discount / 100) * 100) / 100,
        priceTon: finalPriceTon(p, rates.tonUsd, discount), priceToman: priceTomanFor(p, rates, discount) };
    }
    case 'order:create': {
      const p = shopProduct(String(input.productId ?? ''));
      if (!isProductAvailable(p)) throw new EndpointError('این محصول فعلاً ناموجوده.');
      if (input.method === 'trx') throw new EndpointError('پرداخت با ترون (TRX) فعلاً حذف شده؛ تتر روی شبکه TON خودکار فعاله.', { code: 'TRX_REMOVED' });
      const method = ['wallet', 'stars', 'card', 'usdt', 'ton'].includes(input.method) ? input.method : 'card';
      if(isGramProduct(p)&&['ton','stars'].includes(method))throw new EndpointError('گرام(تون) با تون یا استارز قابل پرداخت نیست؛ کارت‌به‌کارت، کیف پول یا تتر رو انتخاب کن.',{code:'METHOD_NOT_ALLOWED'});
      // Fixed-Toman paid in Stars/USDT/TON converts at the live rate;
      // without it the amount would be wrong, so fail before creating.
      if(isPremiumProduct(p)&&(((method==='stars'||method==='usdt')&&!rates?.usdToman)||(method==='ton'&&!rates?.tonToman)))
        throw new EndpointError('نرخ لحظه‌ای برای این روش پرداخت در دسترس نیست؛ چند ثانیه بعد دوباره تلاش کن یا کارت‌به‌کارت/کیف پول رو انتخاب کن.',{code:'NO_RATE'});
      const targetWallet=isGramProduct(p)?normalizeTonWallet(input.targetWallet??input.targetUsername):null;
      const targetUsername=targetWallet?null:isTelegramProduct(p)?normalizeTelegramUsername(input.targetUsername):null;
      if(isTelegramProduct(p)&&!targetUsername&&!targetWallet)throw new EndpointError(isGramProduct(p)?'آیدی اکانت مورد نظر یا آدرس کیف پول مورد نظر را وارد کنید.':'آیدی اکانت مقصد رو دقیق وارد کن؛ فعال‌سازی برای همین اکانت انجام می‌شه.',{code:'TARGET_USERNAME_REQUIRED'});
      await cancelSupersededPending(user.id, p.id, targetUsername, method, targetWallet);
      if (method === 'wallet') {
        if (!rate && !isFixedTomanProduct(p)) throw new EndpointError('نرخ دلار الان در دسترس نیست؛ کمی بعد تلاش کن.');
        const r = await checkoutWallet(user, [p.id], rates, {targetUsername,targetWallet});
        if (!r.ok) throw new EndpointError(r.code === 'INSUFFICIENT' ? 'موجودی کیف پول کافی نیست. اول افزایش اعتبار بده.' : r.code === 'PROMO_RESERVED' ? 'کد تخفیف برای سفارش دیگه‌ای رزرو شده؛ چیزی کم نشد.' : 'خرید انجام نشد و چیزی کم نشد. دوباره تلاش کن.', { code: r.code });
        await notifyPaidOrder(api,r.orders[0],user); return { ok: true, order: orderPub(r.orders[0]), profile: await profile(user) };
      }
      let info = await effectiveDiscountInfo(user.id, p.id);
      let order = await createOrder(user, p, rates, { paymentMethod: method, discount: info.percent, discountCode: info.code, targetUsername, targetWallet });
      if (!order && info.code) {
        info = await effectiveDiscountInfo(user.id, p.id, { excludePromo: true });
        order = await createOrder(user, p, rates, { paymentMethod: method, discount: info.percent, discountCode: null, targetUsername, targetWallet });
      }
      if (!order) throw new EndpointError('ثبت سفارش انجام نشد. دوباره تلاش کن.');
      if (method === 'card' && order.priceToman && order.status === 'pending_payment') {
        if (order.cardgozarInvoiceId)
          return { ok: true, order: orderPub(order), paymentUrl: normalizeCardGozarPaymentUrl(order.cardgozarPaymentUrl, order.cardgozarInvoiceId), cardgozar: true };
        const lockRes=await withLock(`cardgozar:order:${order.id}`,async()=>{
          const fresh=await getOrder(user.id,order.id);
          if(fresh?.cardgozarInvoiceId)return{existing:fresh};
          if(fresh?.cardgozarCreatingAt&&Date.now()-fresh.cardgozarCreatingAt<45000)return{creating:true};
          await updateOrder(user.id,order.id,{cardgozarCreatingAt:Date.now()}).catch(()=>null);
          const inv=await createCardGozarInvoice({amountToman:order.priceToman,reference:order.id,description:`ProBot order ${order.id}`});
          if(!inv.ok)return{inv};
          const attached=await updateOrder(user.id,order.id,{paymentMethod:'card',cardgozarInvoiceId:inv.invoiceId,cardgozarPaymentUrl:inv.paymentUrl,cardgozarAmountRials:inv.amountRials,cardgozarFinalAmountRials:inv.finalAmountRials,cardgozarError:null,cardgozarCreatingAt:null});
          return{inv,attached};
        },{retries:0,ttlMs:60000,staleMs:45000});
        if(lockRes.ok&&lockRes.value.existing)return{ok:true,order:orderPub(lockRes.value.existing),paymentUrl:normalizeCardGozarPaymentUrl(lockRes.value.existing.cardgozarPaymentUrl,lockRes.value.existing.cardgozarInvoiceId),cardgozar:true};
        if(lockRes.ok&&lockRes.value.creating)return{ok:true,order:orderPub(order),cardgozar:true,cardgozarError:'LOCKED'};
        if(lockRes.ok&&lockRes.value.inv?.ok)return{ok:true,order:orderPub(lockRes.value.attached??{...order,paymentMethod:'card',cardgozarInvoiceId:lockRes.value.inv.invoiceId,cardgozarPaymentUrl:lockRes.value.inv.paymentUrl}),paymentUrl:lockRes.value.inv.paymentUrl,cardgozar:true};
        const inv=lockRes.ok?lockRes.value.inv:{ok:false,code:'LOCKED'};
        // Invoice creation failed: keep the real provider reason for the
        // admin instead of silently pretending support is the flow.
        try { await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: `⚠️ ساخت لینک پرداخت کارت‌گذر ناموفق بود\n🧾 سفارش: ${orderLabel(order)}\n❌ خطا: ${inv.code}${inv.status ? ` (HTTP ${inv.status})` : ''}${inv.providerCode ? `\n🔎 کد درگاه: ${inv.providerCode}` : ''}${inv.providerError ? `\n📝 پیام درگاه: ${inv.providerError}` : ''}` }); } catch {}
        await updateOrder(user.id, order.id, { cardgozarError: { code: inv.code, status: inv.status ?? null, providerCode: inv.providerCode ?? null, providerError: inv.providerError ?? null, at: Date.now() }, cardgozarCreatingAt: null });
        return { ok: true, order: orderPub(order), cardgozar: true, cardgozarError: inv.code };
      }
      if (method === 'ton' && order.status === 'pending_payment') {
        if (!order.tonAmountNano) {
          const patch = tonInvoicePatch(order, tonNanoForOrder(order, rates), rates);
          if (patch) order = await updateOrder(user.id, order.id, patch) ?? { ...order, ...patch };
        }
        return { ok: true, order: orderPub(order), ton: true, tonPaymentUrl: tonPaymentUrl(order), tonAmount: order.tonAmount ?? null, tonComment: order.tonComment ?? order.id, tonPaymentAddress: order.tonPaymentAddress ?? null };
      }
      if (method === 'usdt' && order.status === 'pending_payment') {
        if (!order.usdtAmountMicro) {
          const patch = usdtInvoicePatch(order, usdtMicroForOrder(order, rates), rates);
          order = await updateOrder(user.id, order.id, patch ?? { paymentMethod: 'usdt' }) ?? { ...order, ...(patch ?? { paymentMethod: 'usdt' }) };
        }
        return { ok: true, order: orderPub(order), usdt: true, usdtPaymentUrl: usdtPaymentUrl(order), usdtAmount: order.usdtAmount ?? null, usdtComment: order.usdtComment ?? order.id, usdtPaymentAddress: order.usdtPaymentAddress ?? null };
      }
      if (method !== 'stars') await notifyPendingOrder(api, order, user);
      if (method === 'stars' && order.status === 'pending_payment') {
        const stars = order.stars ?? starsForUsd(order.priceUsd);
        if (!order.stars) await updateOrder(user.id, order.id, { stars });
        const invoiceLink = await api.createInvoiceLink({
          title: 'پرداخت با استارز تلگرام',
          description: `${order.nameFa} · ${order.id}`,
          payload: order.id, provider_token: '', currency: 'XTR',
          prices: [{ label: 'استارز تلگرام', amount: stars }],
        });
        return { ok: true, order: orderPub(order), invoiceLink, stars };
      }
      return { ok: true, order: orderPub(order), support: SUPPORT_USERNAME };
    }
    case 'order:cancel': {
      const r = await cancelOrder(user.id, String(input.orderId ?? ''), { by: 'customer' });
      if (!r.ok) throw new EndpointError(r.code === 'EXPIRED' ? 'این سفارش منقضی شده و دیگه قابل پرداخت نیست.' : r.code === 'NOT_PENDING' ? 'فقط سفارش در انتظار پرداخت قابل لغوه؛ سفارش پرداخت‌شده رو پشتیبانی بررسی می‌کنه.' : 'لغو سفارش انجام نشد. دوباره تلاش کن.', { code: r.code });
      return { ok: true, order: orderPub(r.order), already: r.already, profile: await profile(user) };
    }
    case 'wallet:topup': {
      const amount = Number(input.amount);
      if (!Number.isInteger(amount) || amount < TOPUP_MIN || amount > TOPUP_MAX)
        throw new EndpointError(`مبلغ شارژ باید بین ${TOPUP_MIN.toLocaleString('en-US')} و ${TOPUP_MAX.toLocaleString('en-US')} تومان باشه.`);
      if (input.method === 'trx') throw new EndpointError('پرداخت با ترون (TRX) فعلاً حذف شده؛ تتر روی شبکه TON خودکار فعاله.', { code: 'TRX_REMOVED' });
      const stars = starsForTopupToman(amount);
      const topup = await createTopup(user, amount, rate, stars);
      if (!topup) throw new EndpointError('درخواست شارژ ثبت نشد. دوباره تلاش کن.');
      if (input.method === 'stars') {
        const invoiceLink = await api.createInvoiceLink({
          title: 'افزایش اعتبار با استارز',
          description: `شارژ کیف پول · ${topup.id}`,
          payload: topup.id, provider_token: '', currency: 'XTR',
          prices: [{ label: 'استارز تلگرام', amount: topup.stars }],
        });
        return { ok: true, topup, invoiceLink };
      }
      if (input.method === 'card' && topup.status === 'pending_payment') {
        if (topup.cardgozarInvoiceId)
          return { ok: true, topup, paymentUrl: normalizeCardGozarPaymentUrl(topup.cardgozarPaymentUrl, topup.cardgozarInvoiceId), cardgozar: true };
        const lockRes=await withLock(`cardgozar:topup:${topup.id}`,async()=>{
          const fresh=await getTopup(user.id,topup.id);
          if(fresh?.cardgozarInvoiceId)return{existing:fresh};
          if(fresh?.cardgozarCreatingAt&&Date.now()-fresh.cardgozarCreatingAt<45000)return{creating:true};
          await updateTopup(user.id,topup.id,{cardgozarCreatingAt:Date.now()}).catch(()=>null);
          const inv=await createCardGozarInvoice({amountToman:topup.amountToman,reference:topup.id,description:`ProBot wallet top-up ${topup.id}`});
          if(!inv.ok)return{inv};
          const attached=await updateTopup(user.id,topup.id,{paymentMethod:'card',cardgozarInvoiceId:inv.invoiceId,cardgozarPaymentUrl:inv.paymentUrl,cardgozarAmountRials:inv.amountRials,cardgozarFinalAmountRials:inv.finalAmountRials,cardgozarError:null,cardgozarCreatingAt:null});
          return{inv,attached};
        },{retries:0,ttlMs:60000,staleMs:45000});
        if(lockRes.ok&&lockRes.value.existing)return{ok:true,topup:lockRes.value.existing,paymentUrl:normalizeCardGozarPaymentUrl(lockRes.value.existing.cardgozarPaymentUrl,lockRes.value.existing.cardgozarInvoiceId),cardgozar:true};
        if(lockRes.ok&&lockRes.value.creating)return{ok:true,topup,cardgozar:true,cardgozarError:'LOCKED'};
        if(lockRes.ok&&lockRes.value.inv?.ok)return{ok:true,topup:lockRes.value.attached??{...topup,paymentMethod:'card',cardgozarInvoiceId:lockRes.value.inv.invoiceId,cardgozarPaymentUrl:lockRes.value.inv.paymentUrl},paymentUrl:lockRes.value.inv.paymentUrl,cardgozar:true};
        const inv=lockRes.ok?lockRes.value.inv:{ok:false,code:'LOCKED'};
        try { await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: `⚠️ ساخت لینک پرداخت کارت‌گذر ناموفق بود\n🧾 شارژ: ${topup.id}\n❌ خطا: ${inv.code}${inv.status ? ` (HTTP ${inv.status})` : ''}${inv.providerCode ? `\n🔎 کد درگاه: ${inv.providerCode}` : ''}${inv.providerError ? `\n📝 پیام درگاه: ${inv.providerError}` : ''}` }); } catch {}
        await updateTopup(user.id, topup.id, { cardgozarError: { code: inv.code, status: inv.status ?? null, providerCode: inv.providerCode ?? null, providerError: inv.providerError ?? null, at: Date.now() }, cardgozarCreatingAt: null });
        return { ok: true, topup:{...topup,cardgozarError:{code:inv.code}}, manualCard: manualCardFallback(topup,topup.amountToman), cardgozar: true, cardgozarError: inv.code };
      }
      if (input.method === 'ton' && topup.status === 'pending_payment') {
        let record = topup;
        if (!record.tonAmountNano) {
          const patch = tonInvoicePatch(record, tonNanoForTopup(record, rates), rates);
          if (patch) record = await updateTopup(user.id, record.id, patch) ?? { ...record, ...patch };
        }
        return { ok: true, topup: record, ton: true, tonPaymentUrl: tonPaymentUrl(record), tonAmount: record.tonAmount ?? null, tonComment: record.tonComment ?? record.id, tonPaymentAddress: record.tonPaymentAddress ?? null };
      }
      if (input.method === 'usdt' && topup.status === 'pending_payment') {
        let record = topup;
        if (!record.usdtAmountMicro) {
          const patch = usdtInvoicePatch(record, usdtMicroForTopup(record, rates), rates);
          record = await updateTopup(user.id, record.id, patch ?? { paymentMethod: 'usdt' }) ?? { ...record, ...(patch ?? { paymentMethod: 'usdt' }) };
        }
        return { ok: true, topup: record, usdt: true, usdtPaymentUrl: usdtPaymentUrl(record), usdtAmount: record.usdtAmount ?? null, usdtComment: record.usdtComment ?? record.id, usdtPaymentAddress: record.usdtPaymentAddress ?? null };
      }
      await notifyPendingTopup(api, topup, user);
      return { ok: true, topup, support: SUPPORT_USERNAME };
    }
    case 'card:manual-paid': {
      const kind=input.kind==='topup'?'topup':'order'; const id=String(input.id??'');
      let rec=kind==='order'?await getOrder(user.id,id):await getTopup(user.id,id);
      if(!rec) throw new EndpointError(kind==='order'?'سفارش پیدا نشد.':'شارژ پیدا نشد.');
      if(rec.status==='pending_payment'&&!rec.manualPaymentClaimedAt){
        const amount=kind==='order'?rec.priceToman:rec.amountToman; const m=manualCardFallback(rec,amount);
        const patch={manualPaymentClaimedAt:Date.now(),manualCardCode:m?.code??null,manualCardAmountRials:m?.amountRials??null,paymentMethod:'card'};
        rec=(kind==='order'?await updateOrder(user.id,id,patch):await updateTopup(user.id,id,patch))??{...rec,...patch};
        try{await api.sendMessage({chat_id:ADMIN_CHAT_ID,text:['💳 پرداخت دستی کارت‌به‌کارت اعلام شد','',`🧾 ${kind==='order'?'سفارش':'شارژ'}: ${kind==='order'?orderLabel(rec):rec.id}`,...(kind==='order'?[`🛍 محصول: ${rec.nameFa}`]:[]),`💵 مبلغ دقیق: ${(m?.amountRials??0).toLocaleString('en-US')} ریال (کد یکتا: ${m?.code??'—'})`,`👤 مشتری: ${user.username?'@'+user.username:user.id}`,`🆔 شناسه مشتری: ${user.id}`,'','واریز رو توی پیامک بانک با کد یکتا چک کن و بعد ثبت پرداخت دستی بزن.'].join('\n')});}catch{}
      }
      return {ok:true,order:kind==='order'?orderPub(rec):null,topup:kind==='topup'?{...rec,manualCard:manualCardFallback(rec,rec.amountToman)}:null,profile:await profile(user)};
    }
    case 'cardgozar:check': {
      const kind = input.kind === 'topup' ? 'topup' : 'order';
      const id = String(input.id ?? '');
      if (kind === 'order') {
        const order = await getOrder(user.id, id);
        if (!order) throw new EndpointError('سفارش پیدا نشد.');
        if (order.status === 'paid') return { ok: true, paid: true, order: orderPub(order), profile: await profile(user) };
        if (!order.cardgozarInvoiceId || !order.priceToman) {
          // No stored invoice: create one so the user gets a real pay
          // link + check flow instead of a support dead-end.
          if (order.status === 'pending_payment' && order.priceToman) {
            // Same lock+claim as order:create (audit 2026-12-27): this
            // path previously minted invoices with no lock at all.
            const lockRes = await withLock(`cardgozar:order:${order.id}`, async () => {
              const fresh = await getOrder(user.id, order.id);
              if (fresh?.cardgozarInvoiceId) return { existing: fresh };
              if (fresh?.cardgozarCreatingAt && Date.now() - fresh.cardgozarCreatingAt < 45000) return { creating: true };
              await updateOrder(user.id, order.id, { cardgozarCreatingAt: Date.now() }).catch(() => null);
              const inv = await createCardGozarInvoice({ amountToman: order.priceToman, reference: order.id, description: `ProBot order ${order.id}` });
              if (!inv.ok) await updateOrder(user.id, order.id, { cardgozarCreatingAt: null }).catch(() => null);
              return { inv };
            }, { retries: 0, ttlMs: 60000, staleMs: 45000 });
            if (lockRes.ok && lockRes.value.existing) return { ok: true, paid: false, code: 'INVOICE_EXISTS', order: orderPub(lockRes.value.existing), paymentUrl: normalizeCardGozarPaymentUrl(lockRes.value.existing.cardgozarPaymentUrl, lockRes.value.existing.cardgozarInvoiceId), profile: await profile(user) };
            if (!lockRes.ok || lockRes.value.creating) return { ok: true, paid: false, code: 'LOCKED', order: orderPub(order), profile: await profile(user) };
            const inv = lockRes.value.inv;
            if (inv.ok) {
              const attached = await updateOrder(user.id, order.id, { paymentMethod: 'card', cardgozarInvoiceId: inv.invoiceId, cardgozarPaymentUrl: inv.paymentUrl, cardgozarAmountRials: inv.amountRials, cardgozarFinalAmountRials: inv.finalAmountRials, cardgozarError: null, cardgozarCreatingAt: null });
              return { ok: true, paid: false, code: 'INVOICE_CREATED', order: orderPub(attached ?? { ...order, paymentMethod: 'card', cardgozarInvoiceId: inv.invoiceId, cardgozarPaymentUrl: inv.paymentUrl }), paymentUrl: inv.paymentUrl, profile: await profile(user) };
            }
            return { ok: true, paid: false, code: inv.code, order: orderPub(order), profile: await profile(user) };
          }
          return { ok: true, paid: false, code: 'NO_INVOICE', order: orderPub(order), profile: await profile(user) };
        }
        const verification = await verifyCardGozarInvoice({
          invoiceId: order.cardgozarInvoiceId, reference: order.id, amountToman: order.priceToman,
        });
        const confirmed = await confirmCardGozarOrder(user.id, order, verification);
        if(confirmed.newlyPaid)await notifyPaidOrder(api,confirmed.order??order,user);
        if(confirmed.code==='PAID_AFTER_EXPIRY'&&!order.cardgozarExpiredAlertAt){await updateOrder(user.id,order.id,{cardgozarExpiredAlertAt:Date.now()});
          try{await api.sendMessage({chat_id:ADMIN_CHAT_ID,text:`🚨 پرداخت کارت‌به‌کارت سفارش منقضی/لغوشده دریافت شد\n🧾 ${orderLabel(order)}\n🆔 مشتری: ${user.id}\nنیازمند بررسی و بازپرداخت دستی.`});}catch{}}
        return { ok: true, paid: confirmed.order?.status === 'paid', code:confirmed.code??verification.code??null, verified: verification.ok, order: orderPub(confirmed.order ?? order), profile: await profile(user) };
      }
      const topup = await getTopup(user.id, id);
      if (!topup) throw new EndpointError('شارژ پیدا نشد.');
      if (topup.status === 'paid') return { ok: true, paid: true, topup, profile: await profile(user) };
      if (!topup.cardgozarInvoiceId) {
        if (topup.status === 'pending_payment') {
          const lockRes = await withLock(`cardgozar:topup:${topup.id}`, async () => {
            const fresh = await getTopup(user.id, topup.id);
            if (fresh?.cardgozarInvoiceId) return { existing: fresh };
            if (fresh?.cardgozarCreatingAt && Date.now() - fresh.cardgozarCreatingAt < 45000) return { creating: true };
            await updateTopup(user.id, topup.id, { cardgozarCreatingAt: Date.now() }).catch(() => null);
            const inv = await createCardGozarInvoice({ amountToman: topup.amountToman, reference: topup.id, description: `ProBot wallet top-up ${topup.id}` });
            if (!inv.ok) await updateTopup(user.id, topup.id, { cardgozarCreatingAt: null }).catch(() => null);
            return { inv };
          }, { retries: 0, ttlMs: 60000, staleMs: 45000 });
          if (lockRes.ok && lockRes.value.existing) return { ok: true, paid: false, code: 'INVOICE_EXISTS', topup: lockRes.value.existing, paymentUrl: normalizeCardGozarPaymentUrl(lockRes.value.existing.cardgozarPaymentUrl, lockRes.value.existing.cardgozarInvoiceId), profile: await profile(user) };
          if (!lockRes.ok || lockRes.value.creating) return { ok: true, paid: false, code: 'LOCKED', topup, profile: await profile(user) };
          const inv = lockRes.value.inv;
          if (inv.ok) {
            const attached = await updateTopup(user.id, topup.id, { paymentMethod: 'card', cardgozarInvoiceId: inv.invoiceId, cardgozarPaymentUrl: inv.paymentUrl, cardgozarAmountRials: inv.amountRials, cardgozarFinalAmountRials: inv.finalAmountRials, cardgozarError: null, cardgozarCreatingAt: null });
            return { ok: true, paid: false, code: 'INVOICE_CREATED', topup: attached ?? { ...topup, paymentMethod: 'card', cardgozarInvoiceId: inv.invoiceId, cardgozarPaymentUrl: inv.paymentUrl }, paymentUrl: inv.paymentUrl, profile: await profile(user) };
          }
          return { ok: true, paid: false, code: inv.code, topup:{...topup,cardgozarError:{code:inv.code}}, manualCard: manualCardFallback(topup,topup.amountToman), profile: await profile(user) };
        }
        return { ok: true, paid: false, code: 'NO_INVOICE', topup, profile: await profile(user) };
      }
      const verification = await verifyCardGozarInvoice({
        invoiceId: topup.cardgozarInvoiceId, reference: topup.id, amountToman: topup.amountToman,
      });
      const confirmed = await confirmCardGozarTopup(user.id, topup, verification);
      if(confirmed.code==='PAID_AFTER_EXPIRY'&&!topup.cardgozarExpiredAlertAt){await updateTopup(user.id,topup.id,{cardgozarExpiredAlertAt:Date.now()});
        try{await api.sendMessage({chat_id:ADMIN_CHAT_ID,text:`🚨 پرداخت کارت‌به‌کارت شارژ منقضی/لغوشده دریافت شد\n🧾 ${topup.id}\n🆔 مشتری: ${user.id}\nنیازمند بررسی و بازپرداخت دستی.`});}catch{}}
      return { ok: true, paid: confirmed.topup?.status === 'paid', code:confirmed.code??verification.code??null, verified: verification.ok, topup: confirmed.topup ?? topup, profile: await profile(user) };
    }

    case 'ton:check': {
      const kind = input.kind === 'topup' ? 'topup' : 'order';
      const id = String(input.id ?? '');
      if (kind === 'order') {
        let order = await getOrder(user.id, id);
        if (!order) throw new EndpointError('سفارش پیدا نشد.');
        if (order.status === 'paid') return { ok: true, paid: true, order: orderPub(order), profile: await profile(user) };
        if (!order.tonAmountNano && order.status === 'pending_payment') {
          const patch = tonInvoicePatch(order, tonNanoForOrder(order, rates), rates);
          if (patch) order = await updateOrder(user.id, order.id, patch) ?? { ...order, ...patch };
          return { ok: true, paid: false, code: patch ? 'INVOICE_CREATED' : 'NO_RATE', order: orderPub(order), tonPaymentUrl: tonPaymentUrl(order), profile: await profile(user) };
        }
        const verification = await verifyTonPayment(order);
        const confirmed = await confirmTonOrder(user.id, order, verification);
        if (confirmed.newlyPaid) await notifyPaidOrder(api, confirmed.order ?? order, user);
        if (confirmed.code === 'PAID_AFTER_EXPIRY' && !order.tonExpiredAlertAt) {
          await updateOrder(user.id, order.id, { tonExpiredAlertAt: Date.now() });
          try { await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: `🚨 پرداخت TON سفارش منقضی/لغوشده دریافت شد\n🧾 ${orderLabel(order)}\n🆔 مشتری: ${user.id}\nنیازمند بررسی و بازپرداخت دستی.` }); } catch {}
        }
        return { ok: true, paid: confirmed.order?.status === 'paid', code: confirmed.code ?? verification.code ?? null, verified: verification.ok, order: orderPub(confirmed.order ?? order), tonPaymentUrl: tonPaymentUrl(confirmed.order ?? order), profile: await profile(user) };
      }
      let topup = await getTopup(user.id, id);
      if (!topup) throw new EndpointError('شارژ پیدا نشد.');
      if (topup.status === 'paid') return { ok: true, paid: true, topup, profile: await profile(user) };
      if (!topup.tonAmountNano && topup.status === 'pending_payment') {
        const patch = tonInvoicePatch(topup, tonNanoForTopup(topup, rates), rates);
        if (patch) topup = await updateTopup(user.id, topup.id, patch) ?? { ...topup, ...patch };
        return { ok: true, paid: false, code: patch ? 'INVOICE_CREATED' : 'NO_RATE', topup, tonPaymentUrl: tonPaymentUrl(topup), profile: await profile(user) };
      }
      const verification = await verifyTonPayment(topup);
      const confirmed = await confirmTonTopup(user.id, topup, verification);
      if (confirmed.code === 'PAID_AFTER_EXPIRY' && !topup.tonExpiredAlertAt) {
        await updateTopup(user.id, topup.id, { tonExpiredAlertAt: Date.now() });
        try { await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: `🚨 پرداخت TON شارژ منقضی/لغوشده دریافت شد\n🧾 ${topup.id}\n🆔 مشتری: ${user.id}\nنیازمند بررسی و بازپرداخت دستی.` }); } catch {}
      }
      return { ok: true, paid: confirmed.topup?.status === 'paid', code: confirmed.code ?? verification.code ?? null, verified: verification.ok, topup: confirmed.topup ?? topup, tonPaymentUrl: tonPaymentUrl(confirmed.topup ?? topup), profile: await profile(user) };
    }

    case 'usdt:check': {
      const kind = input.kind === 'topup' ? 'topup' : 'order';
      const id = String(input.id ?? '');
      if (kind === 'order') {
        let order = await getOrder(user.id, id);
        if (!order) throw new EndpointError('سفارش پیدا نشد.');
        if (order.status === 'paid') return { ok: true, paid: true, order: orderPub(order), profile: await profile(user) };
        if (!order.usdtAmountMicro && order.status === 'pending_payment') {
          const patch = usdtInvoicePatch(order, usdtMicroForOrder(order, rates), rates);
          if (patch) order = await updateOrder(user.id, order.id, patch) ?? { ...order, ...patch };
          return { ok: true, paid: false, code: patch ? 'INVOICE_CREATED' : 'NO_RATE', order: orderPub(order), usdtPaymentUrl: usdtPaymentUrl(order), profile: await profile(user) };
        }
        const verification = await verifyUsdtPayment(order);
        const confirmed = await confirmUsdtOrder(user.id, order, verification);
        if (confirmed.newlyPaid) await notifyPaidOrder(api, confirmed.order ?? order, user);
        if (confirmed.code === 'PAID_AFTER_EXPIRY' && !order.usdtExpiredAlertAt) {
          await updateOrder(user.id, order.id, { usdtExpiredAlertAt: Date.now() });
          try { await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: `🚨 پرداخت تتر سفارش منقضی/لغوشده دریافت شد\n🧾 ${orderLabel(order)}\n🆔 مشتری: ${user.id}\nنیازمند بررسی و بازپرداخت دستی.` }); } catch {}
        }
        return { ok: true, paid: confirmed.order?.status === 'paid', code: confirmed.code ?? verification.code ?? null, verified: verification.ok, order: orderPub(confirmed.order ?? order), usdtPaymentUrl: usdtPaymentUrl(confirmed.order ?? order), profile: await profile(user) };
      }
      let topup = await getTopup(user.id, id);
      if (!topup) throw new EndpointError('شارژ پیدا نشد.');
      if (topup.status === 'paid') return { ok: true, paid: true, topup, profile: await profile(user) };
      if (!topup.usdtAmountMicro && topup.status === 'pending_payment') {
        const patch = usdtInvoicePatch(topup, usdtMicroForTopup(topup, rates), rates);
        if (patch) topup = await updateTopup(user.id, topup.id, patch) ?? { ...topup, ...patch };
        return { ok: true, paid: false, code: patch ? 'INVOICE_CREATED' : 'NO_RATE', topup, usdtPaymentUrl: usdtPaymentUrl(topup), profile: await profile(user) };
      }
      const verification = await verifyUsdtPayment(topup);
      const confirmed = await confirmUsdtTopup(user.id, topup, verification);
      if (confirmed.code === 'PAID_AFTER_EXPIRY' && !topup.usdtExpiredAlertAt) {
        await updateTopup(user.id, topup.id, { usdtExpiredAlertAt: Date.now() });
        try { await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: `🚨 پرداخت تتر شارژ منقضی/لغوشده دریافت شد\n🧾 ${topup.id}\n🆔 مشتری: ${user.id}\nنیازمند بررسی و بازپرداخت دستی.` }); } catch {}
      }
      return { ok: true, paid: confirmed.topup?.status === 'paid', code: confirmed.code ?? verification.code ?? null, verified: verification.ok, topup: confirmed.topup ?? topup, usdtPaymentUrl: usdtPaymentUrl(confirmed.topup ?? topup), profile: await profile(user) };
    }
    case 'ticket:create': {
      if (!await featureOn('tickets')) throw new EndpointError('تیکت پشتیبانی موقتاً غیرفعاله.');
      const ticket = await createTicket(user, String(input.text ?? ''), input.orderId ? String(input.orderId) : null);
      if (!ticket) throw new EndpointError('متن تیکت خالیه یا ثبت نشد.');
      try { await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: `🎫 تیکت جدید ${ticket.id}\n👤 ${user.username ? '@'+user.username : user.id} (${user.id})\n${ticket.text}`, reply_markup: { inline_keyboard: [navRow('fa', 'support')] } }); } catch {}
      return { ok: true, ticket, tickets: await listUserTickets(user.id) };
    }
    case 'ticket:list':
      return { ok: true, tickets: await listUserTickets(user.id) };
    case 'review:submit': {
      if (!await featureOn('reviews')) throw new EndpointError('امتیازدهی موقتاً غیرفعاله.');
      const p = shopProduct(String(input.productId ?? ''));
      if (!p) throw new EndpointError('محصول پیدا نشد.');
      const orders = await listOrders(user.id);
      if (!orders.some((o) => o.productId === p.id && o.status === 'paid'))
        throw new EndpointError('فقط خریداران پرداخت‌کرده می‌تونن امتیاز بدن.', { code: 'NOT_BUYER' });
      const r = await addReview(user.id, p.id, Number(input.stars), String(input.text ?? ''));
      if (!r) throw new EndpointError('امتیاز معتبر نیست (1 تا 5).');
      return { ok: true, rating: r };
    }
    case 'rate':
      // Lightweight live USD + TON poll for the Mini App (every ~90s).
      return { ok: true, usdToman: rate, tonUsd: rates.tonUsd, tonToman: rates.tonToman };
    case 'status':
      return { ok: true, systemStatus: systemStatus({ maintenance: await maintenanceOn(), usdToman: rate, flags: await featureFlags() }) };
    case 'spin:go': {
      const r = await spinWheel(user.id);
      if (!r.ok && r.code !== 'ALREADY_SPUN') throw new EndpointError('گردونه موقتاً غیرفعاله یا ثبت نشد.', { code: r.code });
      return { ok: true, already: !r.ok, percent: r.percent ?? 0, spin: await spinStatus(user.id), profile: await profile(user) };
    }
    case 'gift:redeem': {
      const r = await redeemGiftCard(user.id, String(input.code ?? ''));
      if (!r.ok) throw new EndpointError({ INVALID: 'این کد کارت هدیه معتبر نیست.', USED: 'این کارت هدیه قبلاً استفاده شده.',
        ALREADY_YOURS: 'این کارت هدیه قبلاً به کیف پول خودت اضافه شده.', EXPIRED: 'این کارت هدیه منقضی شده.',
        DISABLED: 'کارت هدیه موقتاً غیرفعاله.', SELF: 'کارتی که خودت ساختی رو نمی‌تونی استفاده کنی؛ کد رو به دوستت بده.' }[r.code] ?? 'ثبت کارت هدیه انجام نشد. دوباره تلاش کن.', { code: r.code });
      return { ok: true, amountToman: r.amountToman, balance: r.balance, profile: await profile(user) };
    }
    case 'gift:create': {
      const r = await createGiftCardFromWallet(user.id, Number(input.amountToman));
      if (!r.ok) throw new EndpointError({ INVALID_AMOUNT: 'مبلغ کارت هدیه باید بین 100,000 تا 100,000,000 تومان باشه.',
        INSUFFICIENT: 'موجودی کیف پولت برای این کارت کافی نیست.', DISABLED: 'کارت هدیه موقتاً غیرفعاله.',
        BLACKLISTED: 'حسابت محدود شده؛ با پشتیبانی در تماس باش.' }[r.code] ?? 'ساخت کارت هدیه انجام نشد و چیزی از کیف پولت کم نشد. دوباره تلاش کن.', { code: r.code });
      return { ok: true, code: r.code, amountToman: r.amountToman, balance: r.balance, expiresAt: r.expiresAt,
        myGiftCards: await listUserGiftCards(user.id), profile: await profile(user) };
    }
    case 'gift:mine':
      return { ok: true, myGiftCards: await listUserGiftCards(user.id) };
    case 'invoice:get': {
      const order = await getOrder(user.id, String(input.orderId ?? ''));
      if (!order) throw new EndpointError('سفارش پیدا نشد.');
      return { ok: true, filename: `probot-invoice-${order.displayNo ? order.displayNo : order.id}.txt`, text: orderInvoiceText(order, 'fa') };
    }
    case 'terms':
      return { ok: true, termsFa: 'ضمانت فعال‌سازی: اگر فعال‌سازی ممکن نباشد مبلغ کامل برمی‌گردد. فعال‌سازی معمولاً تا 24 ساعت. رمز عبور را هرگز نفرست. کش‌بک اعتبار داخل پروبات است و کد تخفیف معرفی شخصی و یک‌بارمصرف است.', aboutFa: 'پروبات؛ فعال‌سازی اشتراک‌های دیجیتال با قیمت رسمی + 10٪ کارمزد خدمت، شفاف و بدون فروش اکانت آماده.' };
    case 'profile':
      return { ok: true, profile: await profile(user), cart: await cartState(user, rates) };
    case 'watch:add': {
      if (!await featureOn('watchlist')) throw new EndpointError('پیگیری قیمت موقتاً غیرفعاله.');
      const next = await addWatch(user.id, String(input.asset ?? ''), Number(input.target));
      if (!next) throw new EndpointError('دارایی یا قیمت هدف معتبر نیست.');
      return { ok: true, watchlist: evaluateWatchlist(next, await currentPrices().catch(() => ({}))) };
    }
    case 'watch:remove': {
      const next = await removeWatch(user.id, String(input.asset ?? ''));
      return { ok: true, watchlist: evaluateWatchlist(next, await currentPrices().catch(() => ({}))) };
    }
    case 'lang:set': {
      const lang = input.lang === 'en' ? 'en' : 'fa';
      await setLang(user.id, lang);
      return { ok: true, lang };
    }

    // ---- Admin panel (ADMIN_CHAT_ID only, checked above) ----
    case 'admin:stats': {
      await ensureOrderDisplayNumbers().catch(() => 0);
      const [usersR, indexedR, journalR, queueR, ticketsR, auditR, blacklistR, indexErrR] = await Promise.all([listKnownUsersResult(), listAllOrdersResult(100000), listJournalResult(50), listNotificationQueueResult(50), listTicketsResult(100000), listAuditLogResult(100000), listBlacklistResult(), listIndexErrorsResult()]);
      const users=usersR.users, indexed=indexedR.orders, journalRows=journalR.items, queue=queueR.items;
      const pendingAll = indexed.filter((o) => o.status === 'pending_payment');
      const pendingCard = [...pendingAll.filter((o) => isExpired(o)), ...pendingAll.filter((o) => !isExpired(o)).sort((a,b)=>(b.createdAt??0)-(a.createdAt??0))].slice(0, 10);
      for (const summary of pendingCard) {
        const full = await getOrder(summary.userId, summary.id).catch(() => null);
        if (full?.cardgozarInvoiceId) await reconcileCardOrder(full, { username: full.username });
      }
      const reconciled = pendingCard.length ? await listAllOrders(100000) : indexed;
      const orders = (await expireAllPendingOrders(reconciled)).orders;
      // Full ID reconciliation (audit 2026-12-28c): pass actual ID sets
      // from the complete KV lists (not capped slices / counts), plus a
      // per-user order scan so orders pruned from the admin index still
      // backfill. walletOps has no KV list; its id-index is the truth.
      // Rotating cursor scan (#2/#13): 50 users per stats load, cursor
      // persisted, wraps around; partial until a full cycle completes.
      // input.reconcile=1 scans 200. Opportunistic mirror drain (#15).
      await processMirrorRetry(5).catch(()=>null);
      const scanSize=input.reconcile?200:50;
      let cursor=0;try{cursor=Number(await kv.get('admin:scan-cursor'))||0}catch{}
      if(cursor>=users.length)cursor=0;
      const scanUsers=users.slice(cursor,cursor+scanSize);
      const nextCursor=cursor+scanUsers.length>=users.length?0:cursor+scanUsers.length;
      try{await kv.set('admin:scan-cursor',nextCursor)}catch{}
      const scannedOrderIds=[];let scanErrors=0;
      for(let i=0;i<scanUsers.length;i+=20){
        const chunk=await Promise.all(scanUsers.slice(i,i+20).map(u=>listOrdersResult(u.id).catch(()=>({orders:[],error:true}))));
        for(const r of chunk){if(r.error)scanErrors++;for(const o of r.orders)scannedOrderIds.push(o.id)}
      }
      const scanPartial=nextCursor!==0||scanErrors>0;
      const sqlite = await sqliteMigrationStatus({
        orders:[...new Set([...orders.map(o=>o.id),...scannedOrderIds])],
        tickets:ticketsR.items.map(x=>x.id),
        audit:auditR.items.map(x=>x.id),
        knownUsers:users.map(u=>u.id),
        walletOps:null},{partial:scanPartial});
      sqlite.scan={usersScanned:scanUsers.length,usersTotal:users.length,cursor,nextCursor,partial:scanPartial,errors:scanErrors};
      sqlite.deadLetters=await listDeadLetters(20).catch(()=>[]);
      const paid = orders.filter((o) => o.status === 'paid');
      return {
        ok: true, maintenance: await maintenanceOn(),
        stats: {
          users: users.length, orders: orders.length, paid: paid.length,
          pending: orders.filter((o) => o.status === 'pending_payment').length,
          refunded: orders.filter((o) => o.status === 'refunded').length,
          revenueToman: paid.reduce((s, o) => s + (o.priceToman || 0), 0),
          revenueUsd: Math.round(paid.reduce((s, o) => s + (o.priceUsd || 0), 0) * 100) / 100,
        },
        orders: orders.slice(0, 100).map(orderPub), revenueChart: dailyRevenue(orders), reconciliation: reconciliation(orders, journalRows, queue), analytics: analytics(orders, users), journal: journalRows, notificationQueue: queue, expiry: expirySweep(orders, 7), flags: await featureFlags(), blacklist: blacklistR.items, audit: auditR.items.slice(0,100), tickets: ticketsR.items.slice(0,100), sqlite, indexErrors: indexErrR.items, listErrors: {users:usersR.error,orders:indexedR.error,journal:journalR.error,queue:queueR.error,tickets:ticketsR.error,audit:auditR.error,blacklist:blacklistR.error,index:indexErrR.error}, giftCards: (await listGiftCards()).slice(0, 30), discountCodes: await listAdminDiscountCodes(),
      };
    }
    case 'admin:activate':
    case 'admin:refund':
    case 'admin:cancel':
    case 'admin:deactivate':
    case 'admin:mark-paid': {
      const orderId = String(input.orderId ?? '');
      const all = await listAllOrders(2000);
      const summary = findOrderSummaryByRef(all, orderId);
      if (!summary) throw new EndpointError('سفارش پیدا نشد.');
      const uid = summary.userId;
      let order = await getOrder(uid, summary.id);
      if (!order) throw new EndpointError('سفارش پیدا نشد.');
      // A gateway-paid order must not block manual activation: re-verify
      // with CardGozar first instead of trusting the stored status.
      if (order.status === 'pending_payment' && order.cardgozarInvoiceId)
        order = await reconcileCardOrder(order, { username: order.username });
      if (action === 'admin:cancel') {
        const r = await cancelOrder(uid, summary.id, { by: 'admin' });
        if (!r.ok) throw new EndpointError(r.code === 'EXPIRED' ? 'این سفارش منقضی شده.' : r.code === 'NOT_PENDING' ? 'فقط سفارش در انتظار پرداخت لغو می‌شه؛ برای سفارش پرداخت‌شده غیرفعال‌سازی یا بازپرداخت رو بزن.' : 'لغو سفارش انجام نشد. دوباره تلاش کن.', { code: r.code });
        await auditLog('order.cancel', user.id, { orderId: summary.id, displayNo: r.order.displayNo ?? null }).catch(() => {});
        if (!r.already) { try { await api.sendMessage({ chat_id: uid, text: '❌ سفارش ' + orderLabel(r.order) + ' لغو شد.\n🛍 ' + r.order.nameFa }); } catch {} }
        return { ok: true, order: orderPub(r.order), already: r.already };
      }
      if (action === 'admin:deactivate') {
        const r = await deactivateOrder(uid, summary.id, { by: 'admin' });
        if (!r.ok) throw new EndpointError(r.code === 'NOT_PAID' ? 'فقط سفارش پرداخت‌شده غیرفعال می‌شه؛ سفارش در انتظار پرداخت رو لغو کن.' : 'غیرفعال‌سازی انجام نشد. دوباره تلاش کن.', { code: r.code });
        await auditLog('order.deactivate', user.id, { orderId: summary.id, displayNo: r.order.displayNo ?? null }).catch(() => {});
        if (!r.already) { try { await api.sendMessage({ chat_id: uid, text: '⛔ سفارش ' + orderLabel(r.order) + ' غیرفعال شد. برای بررسی با پشتیبانی در تماس باش.\n🛍 ' + r.order.nameFa }); } catch {} }
        return { ok: true, order: orderPub(r.order), already: r.already };
      }
      if (action === 'admin:mark-paid') {
        // Explicit admin override for a payment confirmed in the gateway
        // panel while verify is failing; audited, never automatic.
        if (order.status === 'paid') return { ok: true, order: orderPub(order), already: true };
        if (order.status !== 'pending_payment') throw new EndpointError('فقط سفارش در انتظار پرداخت دستی ثبت می‌شه.', { code: 'NOT_PENDING' });
        const updated = await updateOrder(uid, summary.id, { status: 'paid', paidAt: Date.now(), paymentMethod: order.paymentMethod ?? 'card', manualPaidAt: Date.now(), manualPaidBy: user.id });
        if (updated?.status !== 'paid') throw new EndpointError('ثبت پرداخت دستی انجام نشد. دوباره تلاش کن.', { code: 'UPDATE_FAILED' });
        await auditLog('order.manual-paid', user.id, { orderId: summary.id, verifyCode: order.cardgozarVerify?.code ?? null }).catch(() => {});
        await notifyPaidOrder(api, updated, { username: updated.username }).catch(() => {});
        return { ok: true, order: orderPub(updated), already: false };
      }
      if (action === 'admin:activate') {
        const r = await activateOrder(api, uid, order, input.deliveryNote ?? null);
        if (!r.ok) throw new EndpointError(r.code === 'NOT_PAID'
          ? `سفارش هنوز پرداخت‌شده ثبت نشده. آخرین استعلام کارت‌گذر: ${order.cardgozarVerify?.code ?? 'نامشخص'}${order.cardgozarVerify?.httpStatus ? ' (HTTP '+order.cardgozarVerify.httpStatus+')' : ''}. اگه توی پنل درگاه پرداخت موفقه، «ثبت پرداخت دستی» رو بزن.`
          : `فعال‌سازی ثبت نشد (${r.code ?? 'UNKNOWN'}). دوباره تلاش کن.`, { code: r.code });
        return { ok: true, order: orderPub(r.order), already: r.already };
      }
      const r = await refundOrder(api, uid, order);
      if (!r.ok) throw new EndpointError(r.code === 'STARS_CHARGE_MISSING'
        ? 'این سفارش استارزی شناسه تراکنش نداره؛ بازپرداخت خودکار ممکن نیست و به کیف پول هم منتقل نشد. دستی بررسی کن.'
        : 'بازپرداخت انجام نشد؛ سفارش هنوز پرداخت‌شده است و می‌توانی دوباره تلاش کنی.', { code: r.code });
      return { ok: true, order: orderPub(r.order), already: r.already, refundMethod: r.method ?? null };
    }
    case 'admin:wallet-lock': {
      const uid = Number(input.userId);
      if (!Number.isInteger(uid) || uid <= 0) throw new EndpointError('شناسه کاربر معتبر نیست.');
      const wallet = await setWalletLocked(uid, !!input.locked);
      if (!wallet) throw new EndpointError('تغییر وضعیت قفل کیف پول انجام نشد.');
      return { ok: true, userId: uid, walletLocked: wallet.locked === true };
    }
    case 'admin:note': {
      const uid = Number(input.userId);
      if (!Number.isInteger(uid) || uid <= 0) throw new EndpointError('شناسه کاربر معتبر نیست.');
      if (input.text) { await addAdminNote(uid, String(input.text), user.id); await auditLog('admin.note', user.id, { uid }); }
      return { ok: true, notes: await listAdminNotes(uid) };
    }
    case 'admin:blacklist': {
      const uid = Number(input.userId);
      if (!Number.isInteger(uid) || uid <= 0) throw new EndpointError('شناسه کاربر معتبر نیست.');
      const list = await setBlacklisted(uid, !!input.on, String(input.reason ?? ''));
      if (!list) throw new EndpointError('ثبت لیست سیاه انجام نشد.');
      await auditLog('admin.blacklist', user.id, { uid, on: !!input.on });
      return { ok: true, blacklist: list };
    }
    case 'admin:flag': {
      const flags = await setFeatureFlag(String(input.name ?? ''), !!input.on);
      if (!flags) throw new EndpointError('نام قابلیت معتبر نیست.');
      await auditLog('admin.flag', user.id, { name: input.name, on: !!input.on });
      return { ok: true, flags };
    }
    case 'admin:ticket-reply':
    case 'admin:ticket-close': {
      const tid = String(input.ticketId ?? '');
      const ticket = (await listTickets(500)).find((x) => x.id === tid);
      if (!ticket) throw new EndpointError('تیکت پیدا نشد.');
      if (action === 'admin:ticket-close') {
        await updateTicket(tid, { status: 'closed' }); await auditLog('ticket.close', user.id, { tid });
        try { await api.sendMessage({ chat_id: ticket.userId, text: `🎫 تیکت ${tid} بسته شد.` }); } catch {}
      } else {
        const text = String(input.text ?? '').trim();
        if (!text) throw new EndpointError('متن پاسخ خالیه.');
        await updateTicket(tid, { status: 'open', replies: [...(ticket.replies ?? []), { text, by: 'admin', at: Date.now() }] });
        await auditLog('ticket.reply', user.id, { tid });
        try { await api.sendMessage({ chat_id: ticket.userId, text: `💬 پاسخ پشتیبانی به تیکت ${tid}:\n${text}` }); } catch {}
      }
      return { ok: true, tickets: await listTickets(30) };
    }
    case 'admin:giftcard': {
      const card = await createGiftCard(Number(input.amount), { expiresDays: Number(input.days) || 90, note: String(input.note ?? ''), by: user.id });
      if (!card) throw new EndpointError('مبلغ کارت هدیه معتبر نیست (حداقل 100,000 تومان).');
      return { ok: true, code: card.code, amountToman: card.amountToman, expiresAt: card.expiresAt, giftCards: (await listGiftCards()).slice(0, 30) };
    }
    case 'admin:discount-code': {
      const entry=await createAdminDiscountCode({code:input.code,percent:input.percent,days:Number(input.days)||30,maxUses:Number(input.maxUses)||0,perUserLimit:input.perUserLimit==null?1:Number(input.perUserLimit),by:user.id});
      if(!entry)throw new EndpointError('کد تخفیف ساخته نشد؛ کد باید انگلیسی/عدد و یکتا و درصد بین 1 تا 90 باشد.');
      await auditLog('admin.discount-code',user.id,{code:entry.code,percent:entry.percent});
      return {ok:true,discountCode:entry,discountCodes:await listAdminDiscountCodes()};
    }
    case 'admin:discount-delete': {
      const ok=await deleteAdminDiscountCode(String(input.code??''));
      if(!ok)throw new EndpointError('کد تخفیف پیدا نشد یا حذف نشد.');
      await auditLog('admin.discount.delete',user.id,{code:String(input.code).toUpperCase()});
      return {ok:true,discountCodes:await listAdminDiscountCodes()};
    }
    case 'admin:vip': {
      const uid = Number(input.userId);
      const rec = await setVip(uid, Number(input.days ?? 30), user.id);
      if (!rec) throw new EndpointError('شناسه کاربر معتبر نیست.');
      return { ok: true, userId: uid, vip: rec.vip, expiresAt: rec.expiresAt };
    }
    case 'admin:export': {
      const kind = input.kind === 'users' ? 'users' : 'orders';
      const csv = kind === 'users' ? usersCsv(await listKnownUsers()) : ordersCsv(await listAllOrders(500));
      await auditLog('admin.export', user.id, { kind });
      return { ok: true, kind, filename: `probot-${kind}.csv`, csv };
    }
    case 'admin:queue-process': return { ok: true, ...(await processNotificationQueue(api)) };
    case 'admin:mirror-replay': {
      const r=await replayDeadLetters(100);
      await auditLog('admin.mirror-replay',user.id,r).catch(()=>{});
      return { ok:true, ...r, deadLetters: await listDeadLetters(20).catch(()=>[]) };
    }
    case 'admin:maintenance': {
      if (!await setMaintenance(!!input.on)) throw new EndpointError('تغییر حالت تعمیر ذخیره نشد؛ دوباره تلاش کن.');
      return { ok: true, maintenance: !!input.on };
    }
    case 'admin:broadcast': {
      const text = String(input.text ?? '').trim().slice(0, 3500);
      if (!text) throw new EndpointError('متن پیام همگانی خالیه.');
      const allUsers=await listKnownUsers();const users=[];let skippedOptOut=0;
      for(const u of allUsers){if(await isMarketingOptedOut(u.id)){skippedOptOut++;continue;}users.push(u);}
      const q=await enqueueBroadcast(users,text);await tasks.enqueue('notify',{}).catch(()=>null);await auditLog('admin.broadcast',user.id,{queued:q.queued,skippedOptOut,total:allUsers.length}).catch(()=>{});
      const processed=await processNotificationQueue(api,20); return {ok:q.ok,...q,skippedOptOut,...processed};
    }
    default:
      throw new EndpointError('درخواست نامعتبره.', { code: 'BAD_ACTION' });
  }
}

// Any unexpected throw must reach the Mini App as a Persian message
// with a code, not the platform's bare "Server error" (2026-12-26
// screenshot) which gave Martin nothing to report and us no signal.
export default async function (input, ctx) {
  try {
    return await handleApp(input, ctx);
  } catch (e) {
    if (e instanceof EndpointError) throw e;
    throw new EndpointError('خطای موقت سرور پیش اومد؛ چند ثانیه بعد دوباره تلاش کن. (کد: SERVER_ERROR)', { code: 'SERVER_ERROR' });
  }
}
