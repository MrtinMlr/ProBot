import { api, tasks, kv, InputFile } from 'sdk';
import { ADMIN_CHAT_ID } from './config.js';
import { SHOP_PRODUCTS, SHOP_CATEGORIES, shopCategory, shopProduct, loadCatalog, getCatalogState, adminAddProduct, adminUpdateProduct, adminDeleteProduct, adminRestoreProduct, baseProduct, priceTomanFor, finalPriceUsd, isProductAvailable, createAdminDiscountCode, listAdminDiscountCodes, deleteAdminDiscountCode, searchProducts } from './shop.js';
import { listAllOrders, listAllOrdersResult, listIndexErrorsResult, getOrder, updateOrder, orderLabel, ensureOrderDisplayNumbers, cancelOrder, deactivateOrder, expireAllPendingOrders, listOrders } from './orders.js';
import { activateOrder, refundOrder } from './checkout.js';
import { listKnownUsers, listKnownUsersResult, maintenanceOn, setMaintenance } from './extras.js';
import { featureFlags, setFeatureFlag, isBlacklisted, setBlacklisted, addAdminNote, listAdminNotes, auditLog, listAuditLog, listAuditLogResult, listTickets, listTicketsResult, updateTicket, createGiftCard, listGiftCards, setVip, vipStatus, ordersCsv, usersCsv } from './features.js';
import { getWallet, setWalletLocked, creditWallet, debitWalletClawback, normalizeDigits } from './wallet.js';
import { enqueueBroadcast, processNotificationQueue } from './reliability.js';
import { isMarketingOptedOut } from './marketing.js';
import { setInputState } from './inputstate.js';
import { getPricingRates } from './rates.js';
import { getBotUsername } from './user.js';

// In-bot admin panel (Martin, 2026-12-27). Every adm: callback and every
// admin text prompt is re-checked against ADMIN_CHAT_ID server-side in
// the handlers before reaching here; hiding the home button is only UX.
export const isAdminUser = (user) => user?.id === ADMIN_CHAT_ID;
const cb = (text, data, style) => ({ text, callback_data: data, ...(style ? { style } : {}) });
const money = (v) => Number(v || 0).toLocaleString('en-US');
const nav = (back = 'adm:home') => [cb('⬅️ بازگشت', back, 'primary'), cb('🏠 منوی اصلی', 'menu', 'success')];
const view = (lines, rows) => ({ text: (Array.isArray(lines) ? lines.join('\n') : lines).slice(0, 4000), reply_markup: { inline_keyboard: rows } });
const selKey = (uid) => `adm:sel:${uid}`;
const draftKey = (uid) => `adm:draft:${uid}`;
async function setSel(uid, patch) {
  let cur = {};
  try { cur = (await kv.get(selKey(uid))) || {}; } catch {}
  const next = { ...cur, ...patch };
  try { await kv.set(selKey(uid), next, { ttl: 3600 }); } catch { try { await kv.set(selKey(uid), next); } catch {} }
  return next;
}
async function getSel(uid) { try { return (await kv.get(selKey(uid))) || {}; } catch { return {}; } }
async function setDraft(uid, draft) {
  try { await kv.set(draftKey(uid), draft, { ttl: 3600 }); } catch { try { await kv.set(draftKey(uid), draft); } catch {} }
}
async function getDraft(uid) { try { return await kv.get(draftKey(uid)); } catch { return null; } }
async function prompt(uid, action, extra = {}) { await setInputState(uid, { kind: 'admin', action, ...extra }); }
// User identity line: @username when present, else a tappable
// tg://openmessage link with the numeric id (Martin, 2026-12-27).
export const userLink = (u) => u?.username ? `@${u.username} (${u.id})` : `tg://openmessage?user_id=${u?.id ?? u}`;
const tehranDate = (ts) => new Date(ts + 3.5 * 3600000).toISOString().slice(0, 10);
const pager=(prefix,pg,totalPages)=>totalPages>1?[[...(pg>0?[cb('⬅️ قبلی',`${prefix}:${pg-1}`)]:[]),cb(`${pg+1}/${totalPages}`,`${prefix}:${pg}`),...(pg<totalPages-1?[cb('بعدی ➡️',`${prefix}:${pg+1}`)]:[])]]:[];
const listErrorView=(title,back)=>view([title,'','⚠️ خطای خواندن از دیتابیس؛ لیست خالی نیست، موقتاً قابل خواندن نیست. دوباره تلاش کن.'],[[cb('🔄 تلاش دوباره',back,'success')],nav()]);
const parseNum = (text) => {
  const n = Number(normalizeDigits(text).replace(/[,٬\s]/g, ''));
  return Number.isFinite(n) ? n : null;
};

export async function adminHomeView() {
  await loadCatalog();
  const [ordersR, usersR, maint, indexErr] = await Promise.all([listAllOrdersResult(2000), listKnownUsersResult(), maintenanceOn(), listIndexErrorsResult()]);
  const orders=ordersR.orders, users=usersR.users;
  const paid = orders.filter((o) => o.status === 'paid');
  const today = tehranDate(Date.now()); // Tehran day, matching wallet logic
  const paidToday = paid.filter((o) => o.paidAt && tehranDate(o.paidAt) === today);
  return view([
    '🛠️ پنل ادمین پروبات', '',
    `👥 کاربران: ${users.length} · 🧾 سفارش‌ها: ${orders.length}`,
    `✅ پرداخت‌شده: ${paid.length} · ⏳ در انتظار: ${orders.filter((o) => o.status === 'pending_payment').length}`,
    `💵 فروش کل: ${money(paid.reduce((a, o) => a + (o.priceToman || 0), 0))} تومان`,
    `📅 فروش امروز: ${money(paidToday.reduce((a, o) => a + (o.priceToman || 0), 0))} تومان (${paidToday.length} سفارش)`,
    `🛍 محصولات فعال: ${SHOP_PRODUCTS.filter(isProductAvailable).length} از ${SHOP_PRODUCTS.length}`,
    `🛠️ حالت تعمیر: ${maint ? 'روشن 🔴' : 'خاموش 🟢'}`,
    (ordersR.error||usersR.error) ? '⚠️ بخشی از آمار موقتاً قابل خواندن نیست (خطای دیتابیس)، صفر نیست.' : '',
    indexErr.items.length ? `⚠️ خطای همگام‌سازی ایندکس سفارش: ${indexErr.items.length} مورد ثبت‌شده` : '',
  ], [
    [cb('🛍 محصولات', 'adm:products:0', 'primary'), cb('🧾 سفارش‌ها', 'adm:orders:0', 'primary')],
    [cb('👥 کاربران', 'adm:users:0', 'primary'), cb('📣 پیام همگانی', 'adm:broadcast', 'primary')],
    [cb('🏷️ کد تخفیف', 'adm:discounts', 'primary'), cb('🎁 کارت هدیه', 'adm:giftcards', 'primary')],
    [cb('🎫 تیکت‌ها', 'adm:tickets:0', 'primary'), cb('⚙️ تنظیمات', 'adm:settings', 'primary')],
    [cb('🧾 لاگ اقدامات', 'adm:audit', 'primary'), cb('📥 خروجی CSV', 'adm:export', 'primary')],
    [cb('🔗 لینک‌های مستقیم', 'adm:links', 'primary'), cb('🔄 تازه‌سازی', 'adm:home', 'success')],
    [cb('🏠 منوی اصلی', 'menu', 'success')],
  ]);
}

// ---------- Products ----------
const EDITABLE_CATEGORIES = () => SHOP_CATEGORIES.filter((c) => c.id !== 'telegram' && c.id !== 'aihub' && !c.id.startsWith('coin-'));
function productLine(p, rates) {
  const toman = priceTomanFor(p, rates);
  const usd = finalPriceUsd(p, rates?.tonUsd);
  return `${isProductAvailable(p) ? '🟢' : '🔴'} ${p.nameFa}\n💰 ${toman ? `${money(toman)} تومان` : '—'}${usd ? ` · $${usd}` : ''}${p.priceTomanOverride ? ' (قیمت ثابت دستی)' : ''} · 📂 ${shopCategory(p.category)?.nameFa ?? p.category}${p.custom ? ' · سفارشی' : ''}`;
}
async function productsView(page = 0, query = null) {
  await loadCatalog();
  const list = query ? searchProducts(query, 200) : SHOP_PRODUCTS;
  const size = 8, totalPages = Math.max(1, Math.ceil(list.length / size));
  const pg = Math.min(Math.max(0, page), totalPages - 1);
  const items = list.slice(pg * size, pg * size + size);
  const rows = [[cb('➕ افزودن محصول', 'adm:add', 'success'), cb('🔎 جستجو', 'adm:psearch', 'primary')]];
  for (const p of items) rows.push([cb(`${isProductAvailable(p) ? '🟢' : '🔴'} ${p.nameFa}`.slice(0, 60), `adm:product:${p.id}`)]);
  if (!items.length) rows.push([cb('محصولی نیست', 'adm:products:0')]);
  if (totalPages > 1) rows.push([
    ...(pg > 0 ? [cb('⬅️ قبلی', `adm:products:${pg - 1}`)] : []),
    cb(`${pg + 1}/${totalPages}`, 'adm:products:' + pg),
    ...(pg < totalPages - 1 ? [cb('بعدی ➡️', `adm:products:${pg + 1}`)] : []),
  ]);
  rows.push([cb('🗑 حذف‌شده‌ها', 'adm:deleted', 'danger')]);
  rows.push(nav());
  return view([`🛍 محصولات (${list.length})`, query ? `🔎 «${query}»` : '', 'روی محصول بزن تا ویرایشش کنی:'].filter(Boolean), rows);
}
async function productView(id) {
  await loadCatalog();
  const p = shopProduct(id);
  if (!p) return productsView(0);
  const rates = await getPricingRates().catch(() => null);
  const state = await getCatalogState();
  const edited = !!state.overrides[id];
  return view([
    `🛍 ${p.nameFa}`, `🇬🇧 ${p.nameEn}`, `🆔 ${p.id}`, '',
    productLine(p, rates),
    `📅 مدت: ${p.durationMonths ?? '—'} ماه · وضعیت: ${isProductAvailable(p) ? 'فعال 🟢' : 'ناموجود 🔴'}`,
    edited ? '✏️ این محصول ویرایش دستی دارد.' : '',
    '', '📝 توضیحات:', p.descriptionFa || '—',
  ].filter((x) => x !== ''), [
    [cb('✏️ نام فارسی', 'adm:edit:nameFa'), cb('✏️ نام انگلیسی', 'adm:edit:nameEn')],
    [cb('💰 قیمت دلاری', 'adm:edit:priceUsd', 'success'), cb('💵 قیمت ثابت تومانی', 'adm:edit:priceTomanOverride', 'success')],
    [cb('📝 توضیحات فارسی', 'adm:edit:descriptionFa'), cb('📝 توضیحات انگلیسی', 'adm:edit:descriptionEn')],
    [cb('📂 دسته‌بندی', 'adm:editcat:0'), cb('📅 مدت (ماه)', 'adm:edit:durationMonths')],
    [cb(isProductAvailable(p) ? '🔴 ناموجود کن' : '🟢 فعال کن', 'adm:toggleavail', isProductAvailable(p) ? 'danger' : 'success')],
    ...(edited ? [[cb('↩️ برگرداندن به حالت اولیه', 'adm:reset')]] : []),
    [cb('🗑 حذف محصول', 'adm:delete:ask', 'danger')],
    nav('adm:products:0'),
  ]);
}
function categoryPickView(page, mode) {
  const cats = EDITABLE_CATEGORIES();
  const size = 10, totalPages = Math.max(1, Math.ceil(cats.length / size));
  const pg = Math.min(Math.max(0, page), totalPages - 1);
  const items = cats.slice(pg * size, pg * size + size);
  const rows = [];
  for (let i = 0; i < items.length; i += 2)
    rows.push(items.slice(i, i + 2).map((c) => cb(`${c.icon} ${c.nameFa}`, `adm:cat:${mode}:${c.id}`, 'primary')));
  if (totalPages > 1) rows.push([
    ...(pg > 0 ? [cb('⬅️ قبلی', `adm:${mode === 'add' ? 'addcat' : 'editcat'}:${pg - 1}`)] : []),
    cb(`${pg + 1}/${totalPages}`, 'adm:home'),
    ...(pg < totalPages - 1 ? [cb('بعدی ➡️', `adm:${mode === 'add' ? 'addcat' : 'editcat'}:${pg + 1}`)] : []),
  ]);
  rows.push(nav(mode === 'add' ? 'adm:products:0' : 'adm:product:back'));
  return view('📂 دسته‌بندی رو انتخاب کن:', rows);
}
const EDIT_PROMPTS = {
  nameFa: '✏️ نام فارسی جدید رو بفرست:',
  nameEn: '✏️ نام انگلیسی جدید رو بفرست:',
  priceUsd: '💰 قیمت دلاری جدید رو بفرست (قیمت نهایی = دلار × 1.10 × نرخ آزاد). مثال: 20',
  priceTomanOverride: '💵 قیمت ثابت تومانی رو بفرست (بدون نرخ لحظه‌ای، دقیقاً همین مبلغ فروخته می‌شه). مثال: 500000',
  descriptionFa: '📝 توضیحات فارسی جدید رو بفرست:',
  descriptionEn: '📝 توضیحات انگلیسی جدید رو بفرست:',
  durationMonths: '📅 مدت رو به ماه بفرست (0 تا 60):',
};

// ---------- Orders ----------
async function ordersView(page = 0) {
  await ensureOrderDisplayNumbers().catch(() => 0);
  const ordersR=await listAllOrdersResult(2000); if(ordersR.error)return listErrorView('🧾 سفارش‌ها','adm:orders:0');
  const all = (await expireAllPendingOrders(ordersR.orders)).orders;
  const size = 8, totalPages = Math.max(1, Math.ceil(all.length / size));
  const pg = Math.min(Math.max(0, page), totalPages - 1);
  const items = all.slice(pg * size, pg * size + size);
  const rows = items.map((o) => [cb(`${orderLabel(o)} · ${o.nameFa} · ${o.status}`.slice(0, 60), `adm:order:${o.id}`)]);
  if (!items.length) rows.push([cb('سفارشی نیست', 'adm:orders:0')]);
  if (totalPages > 1) rows.push([
    ...(pg > 0 ? [cb('⬅️ قبلی', `adm:orders:${pg - 1}`)] : []),
    cb(`${pg + 1}/${totalPages}`, 'adm:orders:' + pg),
    ...(pg < totalPages - 1 ? [cb('بعدی ➡️', `adm:orders:${pg + 1}`)] : []),
  ]);
  rows.push(nav());
  return view(`🧾 سفارش‌ها (${all.length})`, rows);
}
async function orderView(orderId) {
  const all = await listAllOrders(2000);
  const summary = all.find((o) => o.id === orderId);
  if (!summary) return ordersView(0);
  const o = (await getOrder(summary.userId, orderId)) ?? summary;
  const rows = [];
  if (o.status === 'pending_payment') {
    rows.push([cb('✅ ثبت پرداخت دستی', 'adm:orderact:paid', 'success'), cb('❌ لغو سفارش', 'adm:orderact:cancel', 'danger')]);
  }
  if (o.status === 'paid') {
    rows.push([cb('⚡ فعال‌سازی', 'adm:orderact:activate', 'success'), cb('⛔ غیرفعال‌سازی', 'adm:orderact:deactivate', 'danger')]);
    rows.push([cb('↩️ بازپرداخت', 'adm:orderact:refund:ask', 'danger')]);
  }
  rows.push([cb('👤 مشتری', `adm:user:${o.userId}`)]);
  rows.push(nav('adm:orders:0'));
  return view([
    `🧾 سفارش ${orderLabel(o)}`, `🛍 ${o.nameFa}`, `🆔 ${o.id}`,
    `👤 مشتری: ${userLink({ id: o.userId, username: o.username })}`,
    `🎯 مقصد: ${o.targetWallet ?? (o.targetUsername ? '@' + o.targetUsername : '—')}`,
    `💵 مبلغ: ${o.priceToman ? money(o.priceToman) + ' تومان' : '—'}${o.priceUsd ? ` · $${o.priceUsd}` : ''}`,
    `⭐ وضعیت پرداخت: ${o.status} · فعال‌سازی: ${o.activationStatus ?? 'not_started'}`,
    `💳 روش پرداخت: ${o.paymentMethod ?? '—'}`,
    o.cardgozarVerify ? `🔎 آخرین استعلام کارت‌گذر: ${o.cardgozarVerify.code}` : '',
    `📅 ثبت: ${new Date(o.createdAt).toISOString().slice(0, 16).replace('T', ' ')}`,
  ].filter(Boolean), rows);
}

// ---------- Users ----------
async function usersView(page = 0) {
  const usersR = await listKnownUsersResult(); if(usersR.error)return listErrorView('👥 کاربران','adm:users:0');
  const users = usersR.users;
  const size = 8, totalPages = Math.max(1, Math.ceil(users.length / size));
  const pg = Math.min(Math.max(0, page), totalPages - 1);
  const items = users.slice(pg * size, pg * size + size);
  const rows = items.map((u) => [cb(`👤 ${u.username ? '@' + u.username : u.id} · ${u.id}`.slice(0, 60), `adm:user:${u.id}`)]);
  const lines = items.map((u) => `👤 ${userLink(u)}`);
  if (!items.length) rows.push([cb('کاربری نیست', 'adm:users:0')]);
  if (totalPages > 1) rows.push([
    ...(pg > 0 ? [cb('⬅️ قبلی', `adm:users:${pg - 1}`)] : []),
    cb(`${pg + 1}/${totalPages}`, 'adm:users:' + pg),
    ...(pg < totalPages - 1 ? [cb('بعدی ➡️', `adm:users:${pg + 1}`)] : []),
  ]);
  rows.push([cb('🔎 جستجو با آیدی عددی', 'adm:usearch', 'primary')]);
  rows.push(nav());
  return view([`👥 کاربران (${users.length})`, ...lines], rows);
}
async function userView(uid) {
  const [wallet, orders, black, vip, notes, known] = await Promise.all([
    getWallet(uid), listOrders(uid), isBlacklisted(uid), vipStatus(uid).catch(() => null), listAdminNotes(uid).catch(() => []),
    listKnownUsers().catch(() => []),
  ]);
  const knownUser = known.find((u) => u.id === uid) ?? { id: uid, username: orders[0]?.username ?? null };
  const paid = orders.filter((o) => o.status === 'paid');
  return view([
    `👤 کاربر ${userLink(knownUser)}`,
    `👛 موجودی کیف پول: ${wallet.error ? '⚠️ قابل خواندن نیست' : money(wallet.balance) + ' تومان'}${wallet.locked ? ' 🔒 قفل' : ''}`,
    `🧾 سفارش‌ها: ${orders.length} · پرداخت‌شده: ${paid.length} · مجموع خرید: ${money(paid.reduce((a, o) => a + (o.priceToman || 0), 0))} تومان`,
    `⛔ لیست سیاه: ${black ? 'بله 🔴' : 'نه 🟢'} · 💎 VIP: ${vip?.vip ? 'فعال' : '—'}`,
    notes.length ? `📝 آخرین یادداشت: ${notes[notes.length - 1].text}` : '',
  ].filter(Boolean), [
    [cb('➕ شارژ کیف پول', 'adm:wallet:add', 'success'), cb('➖ کم کردن از کیف پول', 'adm:wallet:sub', 'danger')],
    [cb(wallet.locked ? '🔓 باز کردن قفل کیف پول' : '🔒 قفل کیف پول', 'adm:walletlock'), cb(black ? '✅ خروج از لیست سیاه' : '⛔ لیست سیاه', 'adm:blacklist', black ? 'success' : 'danger')],
    [cb('💎 VIP (روز)', 'adm:vip'), cb('📝 یادداشت', 'adm:note')],
    [cb('💬 پیام به کاربر', 'adm:msguser', 'primary')],
    nav('adm:users:0'),
  ]);
}

// ---------- Settings / misc ----------
async function settingsView() {
  const [flags, maint] = await Promise.all([featureFlags(), maintenanceOn()]);
  const rows = [[cb(maint ? '🟢 خاموش کردن حالت تعمیر' : '🔴 روشن کردن حالت تعمیر', 'adm:maintenance', maint ? 'success' : 'danger')]];
  const names = Object.keys(flags);
  for (let i = 0; i < names.length; i += 2)
    rows.push(names.slice(i, i + 2).map((n) => cb(`${flags[n] ? '🟢' : '🔴'} ${n}`, `adm:flag:${n}`)));
  rows.push(nav());
  return view(['⚙️ تنظیمات', '', 'روی هر مورد بزن تا روشن/خاموش بشه:'], rows);
}
async function discountsView(page=0) {
  const list = await listAdminDiscountCodes().catch(() => []);
  const size=8,totalPages=Math.max(1,Math.ceil(list.length/size)),pg=Math.min(Math.max(0,page),totalPages-1);
  const items=list.slice(pg*size,pg*size+size);
  const rows = [[cb('➕ ساخت کد تخفیف', 'adm:discount:new', 'success')]];
  for (const x of items) rows.push([cb(`🗑 حذف ${x.code}`, `adm:discount:del:${x.code}`, 'danger')]);
  rows.push(...pager('adm:discounts',pg,totalPages));
  rows.push(nav());
  return view(['🏷️ کدهای تخفیف', '',
    ...(items.length ? items.map((x) => `🏷️ ${x.code} · ${x.percent}٪ · استفاده ${x.uses}${x.maxUses ? '/' + x.maxUses : ''} · رزرو فعال ${x.reserved??0}${x.expiresAt ? ` · تا ${new Date(x.expiresAt).toISOString().slice(0, 10)}` : ''}`) : ['کد تخفیفی ساخته نشده.']),
  ], rows);
}
async function giftcardsView(page=0) {
  const list = await listGiftCards().catch(() => []);
  const size=8,totalPages=Math.max(1,Math.ceil(list.length/size)),pg=Math.min(Math.max(0,page),totalPages-1);
  const items=list.slice(pg*size,pg*size+size);
  return view(['🎁 کارت‌های هدیه', '',
    ...(items.length ? items.map((x) => `🎁 ${money(x.amountToman)} تومان · ${x.status}${x.redeemedBy ? ` · کاربر ${x.redeemedBy}` : ''} · انقضا ${new Date(x.expiresAt).toISOString().slice(0, 10)}`) : ['کارت هدیه‌ای ساخته نشده.']),
  ], [[cb('➕ ساخت کارت هدیه', 'adm:giftcard:new', 'success')], ...pager('adm:giftcards',pg,totalPages), nav()]);
}
async function ticketsView(page = 0) {
  const ticketsR = await listTicketsResult(500); if(ticketsR.error)return listErrorView('🎫 تیکت‌ها','adm:tickets:0');
  const list = ticketsR.items;
  const size = 8, totalPages = Math.max(1, Math.ceil(list.length / size));
  const pg = Math.min(Math.max(0, page), totalPages - 1);
  const items = list.slice(pg * size, pg * size + size);
  const rows = items.map((x) => [cb(`🎫 ${x.id} · ${x.status} · ${x.username ? '@' + x.username : x.userId}`.slice(0, 60), `adm:ticket:${x.id}`)]);
  if (!items.length) rows.push([cb('تیکتی نیست', 'adm:tickets:0')]);
  if (totalPages > 1) rows.push([
    ...(pg > 0 ? [cb('⬅️ قبلی', `adm:tickets:${pg - 1}`)] : []),
    cb(`${pg + 1}/${totalPages}`, 'adm:tickets:' + pg),
    ...(pg < totalPages - 1 ? [cb('بعدی ➡️', `adm:tickets:${pg + 1}`)] : []),
  ]);
  rows.push(nav());
  return view(`🎫 تیکت‌ها (${list.length})`, rows);
}

// ---------- Callback router (admin already verified by handler) ----------
export async function handleAdminCallback(data, user, chatId) {
  const uid = user.id;
  await loadCatalog();
  if (data === 'adm:home') return adminHomeView();
  let m;
  if ((m = /^adm:products:(\d+)$/.exec(data))) return productsView(Number(m[1]));
  if (data === 'adm:psearch') { await prompt(uid, 'psearch'); return view('🔎 اسم محصول رو بفرست:', [nav('adm:products:0')]); }
  if ((m = /^adm:product:(.+)$/.exec(data))) {
    if (m[1] === 'back') { const sel = await getSel(uid); return sel.productId ? productView(sel.productId) : productsView(0); }
    await setSel(uid, { productId: m[1] });
    return productView(m[1]);
  }
  if (data === 'adm:deleted') {
    const state = await getCatalogState();
    const rows = state.deleted.map((id) => [cb(`↩️ ${baseProduct(id)?.nameFa ?? id}`.slice(0, 60), `adm:restore:${id}`, 'success')]);
    if (!rows.length) rows.push([cb('حذف‌شده‌ای نیست', 'adm:deleted')]);
    rows.push(nav('adm:products:0'));
    return view('🗑 محصولات حذف‌شده — برای برگرداندن روی هرکدام بزن:', rows);
  }
  if ((m = /^adm:restore:(.+)$/.exec(data))) {
    await adminRestoreProduct(m[1]);
    await auditLog('admin.product.restore', uid, { productId: m[1] }).catch(() => {});
    return productView(m[1]);
  }
  if ((m = /^adm:edit:(\w+)$/.exec(data)) && EDIT_PROMPTS[m[1]]) {
    await prompt(uid, 'edit', { field: m[1] });
    return view(EDIT_PROMPTS[m[1]], [nav('adm:product:back')]);
  }
  if ((m = /^adm:editcat:(\d+)$/.exec(data))) return categoryPickView(Number(m[1]), 'edit');
  if ((m = /^adm:addcat:(\d+)$/.exec(data))) return categoryPickView(Number(m[1]), 'add');
  if ((m = /^adm:cat:(add|edit):(.+)$/.exec(data))) {
    if (m[1] === 'edit') {
      const sel = await getSel(uid);
      const updated = sel.productId ? await adminUpdateProduct(sel.productId, { category: m[2] }) : null;
      if (updated) await auditLog('admin.product.edit', uid, { productId: sel.productId, field: 'category' }).catch(() => {});
      return sel.productId ? productView(sel.productId) : productsView(0);
    }
    const draft = (await getDraft(uid)) || {};
    draft.category = m[2];
    await setDraft(uid, draft);
    return view('💰 نوع قیمت رو انتخاب کن:', [
      [cb('💵 قیمت ثابت تومانی', 'adm:addprice:toman', 'success')],
      [cb('💲 قیمت دلاری (+10٪ و نرخ آزاد)', 'adm:addprice:usd', 'primary')],
      nav('adm:products:0'),
    ]);
  }
  if (data === 'adm:add') {
    await setDraft(uid, {});
    await prompt(uid, 'add', { step: 'nameFa' });
    return view('➕ افزودن محصول\n\n✏️ نام فارسی محصول رو بفرست:', [nav('adm:products:0')]);
  }
  if ((m = /^adm:addprice:(toman|usd)$/.exec(data))) {
    const draft = (await getDraft(uid)) || {};
    draft.priceMode = m[1];
    await setDraft(uid, draft);
    await prompt(uid, 'add', { step: 'price' });
    return view(m[1] === 'toman' ? '💵 قیمت ثابت تومانی رو بفرست. مثال: 500000' : '💲 قیمت دلاری رو بفرست. مثال: 20', [nav('adm:products:0')]);
  }
  if (data === 'adm:addskip') {
    const draft = (await getDraft(uid)) || {};
    draft.descriptionEn = draft.descriptionFa || '';
    await setDraft(uid, draft);
    await prompt(uid, 'add', { step: 'duration' });
    return view('📅 مدت رو به ماه بفرست (0 تا 60، پیش‌فرض 1):', [nav('adm:products:0')]);
  }
  if (data === 'adm:addconfirm') {
    const draft = (await getDraft(uid)) || {};
    const id = 'cust-' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
    const created = await adminAddProduct({ ...draft, id });
    await setDraft(uid, {});
    if (!created) return view('❌ ساخت محصول انجام نشد. اطلاعات رو چک کن و دوباره از «افزودن محصول» شروع کن.', [nav('adm:products:0')]);
    await auditLog('admin.product.add', uid, { productId: created.id }).catch(() => {});
    await setSel(uid, { productId: created.id });
    return productView(created.id);
  }
  if (data === 'adm:toggleavail') {
    const sel = await getSel(uid);
    const p = sel.productId ? shopProduct(sel.productId) : null;
    if (p) {
      await adminUpdateProduct(p.id, { available: !isProductAvailable(p) });
      await auditLog('admin.product.availability', uid, { productId: p.id, available: !isProductAvailable(p) }).catch(() => {});
    }
    return sel.productId ? productView(sel.productId) : productsView(0);
  }
  if (data === 'adm:reset') {
    const sel = await getSel(uid);
    if (sel.productId) { await adminRestoreProduct(sel.productId); await auditLog('admin.product.reset', uid, { productId: sel.productId }).catch(() => {}); }
    return sel.productId ? productView(sel.productId) : productsView(0);
  }
  if (data === 'adm:delete:ask') {
    const sel = await getSel(uid);
    const p = sel.productId ? shopProduct(sel.productId) : null;
    return view(`🗑 «${p?.nameFa ?? ''}» حذف بشه؟\nاز کاتالوگ، مینی‌اپ و اینلاین برداشته می‌شه. سفارش‌های قبلی دست نمی‌خورن.`, [
      [cb('✅ بله، حذف کن', 'adm:delete:yes', 'danger')],
      nav('adm:product:back'),
    ]);
  }
  if (data === 'adm:delete:yes') {
    const sel = await getSel(uid);
    if (sel.productId) { await adminDeleteProduct(sel.productId); await auditLog('admin.product.delete', uid, { productId: sel.productId }).catch(() => {}); }
    return productsView(0);
  }
  if ((m = /^adm:orders:(\d+)$/.exec(data))) return ordersView(Number(m[1]));
  if ((m = /^adm:order:(.+)$/.exec(data))) { await setSel(uid, { orderId: m[1] }); return orderView(m[1]); }
  if ((m = /^adm:orderact:(\w+)(:ask)?$/.exec(data))) {
    const sel = await getSel(uid);
    const all = await listAllOrders(2000);
    const summary = all.find((o) => o.id === sel.orderId);
    if (!summary) return ordersView(0);
    const order = (await getOrder(summary.userId, summary.id)) ?? summary;
    if (m[1] === 'refund' && m[2]) return view(`↩️ بازپرداخت ${orderLabel(order)} انجام بشه؟ مبلغ به کیف پول/استارز مشتری برمی‌گرده.`, [
      [cb('✅ بله، بازپرداخت کن', 'adm:orderact:refund', 'danger')], nav(`adm:order:${order.id}`),
    ]);
    let msg = '';
    if (m[1] === 'paid') {
      if (order.status !== 'pending_payment') msg = '❌ فقط سفارش در انتظار پرداخت قابل تأییده.';
      else if (order.paymentMethod === 'stars') msg = '❌ سفارش استارزی فقط با پرداخت خودکار تأیید می‌شه.';
      else {
        const updated = await updateOrder(order.userId, order.id, { status: 'paid', paidAt: Date.now(), manualPaidAt: Date.now(), paymentMethod: order.paymentMethod ?? 'manual' });
        msg = updated?.status === 'paid' ? '✅ پرداخت ثبت شد.' : '❌ ثبت پرداخت انجام نشد.';
        if (updated?.status === 'paid') {
          await auditLog('order.paid.manual', uid, { orderId: order.id, via: 'panel' }).catch(() => {});
          try { await api.sendMessage({ chat_id: order.userId, text: `✅ پرداختت تأیید شد و سفارشت ثبت شد. فعال‌سازی شروع می‌شود.\n🧾 ${orderLabel(order)}\n🛍 ${order.nameFa}` }); } catch {}
        }
      }
    } else if (m[1] === 'activate') {
      const r = await activateOrder(api, order.userId, order);
      msg = r.ok ? (r.already ? 'ℹ️ قبلاً فعال شده بود.' : '✅ فعال‌سازی ثبت شد.') : `❌ فعال‌سازی انجام نشد (${r.code}).`;
    } else if (m[1] === 'cancel') {
      const r = await cancelOrder(order.userId, order.id, { by: 'admin' });
      msg = r.ok ? '❌ سفارش لغو شد.' : `❌ لغو انجام نشد (${r.code}).`;
      if (r.ok && !r.already) { await auditLog('order.cancel', uid, { orderId: order.id, via: 'panel' }).catch(() => {}); try { await api.sendMessage({ chat_id: order.userId, text: `❌ سفارش ${orderLabel(order)} لغو شد.\n🛍 ${order.nameFa}` }); } catch {} }
    } else if (m[1] === 'deactivate') {
      const r = await deactivateOrder(order.userId, order.id, { by: 'admin' });
      msg = r.ok ? '⛔ سفارش غیرفعال شد.' : `❌ غیرفعال‌سازی انجام نشد (${r.code}).`;
      if (r.ok && !r.already) { await auditLog('order.deactivate', uid, { orderId: order.id, via: 'panel' }).catch(() => {}); try { await api.sendMessage({ chat_id: order.userId, text: `⛔ سفارش ${orderLabel(order)} غیرفعال شد. برای بررسی با پشتیبانی در تماس باش.\n🛍 ${order.nameFa}` }); } catch {} }
    } else if (m[1] === 'refund') {
      const r = await refundOrder(api, order.userId, order);
      msg = r.ok ? (r.already ? 'ℹ️ قبلاً بازپرداخت شده بود.' : '↩️ بازپرداخت انجام شد.') : `❌ بازپرداخت انجام نشد (${r.code}).`;
    }
    const v = await orderView(order.id);
    return { ...v, text: `${msg}\n\n${v.text}`.slice(0, 4000) };
  }
  if ((m = /^adm:users:(\d+)$/.exec(data))) return usersView(Number(m[1]));
  if (data === 'adm:usearch') { await prompt(uid, 'usearch'); return view('🔎 آیدی عددی کاربر رو بفرست:', [nav('adm:users:0')]); }
  if ((m = /^adm:user:(\d+)$/.exec(data))) { await setSel(uid, { userId: Number(m[1]) }); return userView(Number(m[1])); }
  if (data === 'adm:wallet:add' || data === 'adm:wallet:sub') {
    await prompt(uid, data === 'adm:wallet:add' ? 'walletAdd' : 'walletSub');
    return view(data === 'adm:wallet:add' ? '➕ مبلغ شارژ کیف پول کاربر رو به تومان بفرست:' : '➖ مبلغی که از کیف پول کاربر کم بشه رو به تومان بفرست:', [nav('adm:users:0')]);
  }
  if (data === 'adm:walletlock' || data === 'adm:blacklist') {
    const sel = await getSel(uid);
    if (!sel.userId) return usersView(0);
    if (data === 'adm:walletlock') {
      const w = await getWallet(sel.userId);
      await setWalletLocked(sel.userId, !w.locked);
      await auditLog('admin.walletlock', uid, { uid: sel.userId, locked: !w.locked }).catch(() => {});
    } else {
      const black = await isBlacklisted(sel.userId);
      await setBlacklisted(sel.userId, !black, '');
      await auditLog('admin.blacklist', uid, { uid: sel.userId, on: !black }).catch(() => {});
    }
    return userView(sel.userId);
  }
  if (data === 'adm:vip') { await prompt(uid, 'vip'); return view('💎 تعداد روزهای VIP رو بفرست (0 = لغو):', [nav('adm:users:0')]); }
  if (data === 'adm:note') { await prompt(uid, 'note'); return view('📝 متن یادداشت رو بفرست:', [nav('adm:users:0')]); }
  if (data === 'adm:msguser') { await prompt(uid, 'msguser'); return view('💬 متن پیام به کاربر رو بفرست:', [nav('adm:users:0')]); }
  if (data === 'adm:broadcast') { await prompt(uid, 'broadcast'); return view('📣 متن پیام همگانی رو بفرست.\nبه همه کاربران شناخته‌شده می‌ره، به‌جز کسایی که پیام تبلیغاتی رو لغو کردن.', [nav()]); }
  if ((m = /^adm:discounts(?::(\d+))?$/.exec(data))) return discountsView(Number(m[1]||0));
  if (data === 'adm:discount:new') { await prompt(uid, 'discount'); return view('🏷️ کد تخفیف رو این‌جوری بفرست:\nCODE PERCENT DAYS MAX_USES\nمثال: FIRST10 10 30 100', [nav('adm:discounts')]); }
  if ((m = /^adm:discount:del:([A-Z0-9-]+)$/.exec(data))) {
    return view(`🗑 کد تخفیف ${m[1]} حذف بشه؟ دیگه قابل استفاده نیست.`, [
      [cb('✅ بله، حذف کن', `adm:discount:delok:${m[1]}`, 'danger'), cb('❌ نه', 'adm:discounts')],
      nav('adm:discounts'),
    ]);
  }
  if ((m = /^adm:discount:delok:([A-Z0-9-]+)$/.exec(data))) {
    const ok = await deleteAdminDiscountCode(m[1]);
    if (ok) await auditLog('admin.discount.delete', uid, { code: m[1] }).catch(() => {});
    const v = await discountsView();
    return { ...v, text: `${ok ? `🗑 کد ${m[1]} حذف شد.` : '❌ حذف انجام نشد (شاید قبلاً حذف شده).'}\n\n${v.text}`.slice(0, 4000) };
  }
  if ((m = /^adm:giftcards(?::(\d+))?$/.exec(data))) return giftcardsView(Number(m[1]||0));
  if (data === 'adm:giftcard:new') { await prompt(uid, 'giftcard'); return view('🎁 مبلغ کارت هدیه رو به تومان بفرست (حداقل 100,000):', [nav('adm:giftcards')]); }
  if ((m = /^adm:tickets:(\d+)$/.exec(data))) return ticketsView(Number(m[1]));
  if ((m = /^adm:ticket:(.+)$/.exec(data))) {
    await setSel(uid, { ticketId: m[1] });
    const ticket = (await listTickets(500)).find((x) => x.id === m[1]);
    if (!ticket) return ticketsView(0);
    return view([
      `🎫 تیکت ${ticket.id} · ${ticket.status}`,
      `👤 کاربر ${userLink({ id: ticket.userId, username: ticket.username })}`,
      '', ticket.text,
      ...((ticket.replies ?? []).map((r) => `\n💬 ${r.by === 'admin' ? 'پشتیبانی' : 'کاربر'}: ${r.text}`)),
    ], [
      [cb('💬 پاسخ', 'adm:ticket:reply', 'success'), cb('✅ بستن تیکت', 'adm:ticket:close', 'danger')],
      [cb('👤 مشتری', `adm:user:${ticket.userId}`)],
      nav('adm:tickets:0'),
    ]);
  }
  if (data === 'adm:ticket:reply') { await prompt(uid, 'ticketReply'); return view('💬 متن پاسخ به تیکت رو بفرست:', [nav('adm:tickets:0')]); }
  if (data === 'adm:ticket:close') {
    const sel = await getSel(uid);
    const ticket = (await listTickets(500)).find((x) => x.id === sel.ticketId);
    if (ticket) {
      await updateTicket(ticket.id, { status: 'closed' });
      await auditLog('ticket.close', uid, { tid: ticket.id, via: 'panel' }).catch(() => {});
      try { await api.sendMessage({ chat_id: ticket.userId, text: `🎫 تیکت ${ticket.id} بسته شد.` }); } catch {}
    }
    return ticketsView(0);
  }
  if (data === 'adm:settings') return settingsView();
  if (data === 'adm:maintenance') {
    const on = !(await maintenanceOn());
    await setMaintenance(on);
    await auditLog('admin.maintenance', uid, { on }).catch(() => {});
    return settingsView();
  }
  if ((m = /^adm:flag:(\w+)$/.exec(data))) {
    const flags = await featureFlags();
    if (m[1] in flags) {
      await setFeatureFlag(m[1], !flags[m[1]]);
      await auditLog('admin.flag', uid, { name: m[1], on: !flags[m[1]] }).catch(() => {});
    }
    return settingsView();
  }
  if ((m = /^adm:audit(?::(\d+))?$/.exec(data))) {
    const page=Number(m[1]||0), size=15;
    const logR = await listAuditLogResult(500);
    if(logR.error)return listErrorView('🧾 لاگ اقدامات','adm:audit');
    const totalPages=Math.max(1,Math.ceil(logR.items.length/size)),pg=Math.min(page,totalPages-1);
    const items=logR.items.slice(pg*size,pg*size+size);
    return view(['🧾 لاگ اقدامات', '', ...(items.length ? items.map((x) => `${new Date(x.at).toISOString().slice(0, 16).replace('T', ' ')} · ${x.action}`) : ['لاگی نیست.'])], [...pager('adm:audit',pg,totalPages),nav()]);
  }
  if (data === 'adm:export') return view('📥 خروجی CSV رو انتخاب کن:', [
    [cb('🧾 سفارش‌ها', 'adm:export:orders', 'primary'), cb('👥 کاربران', 'adm:export:users', 'primary')],
    nav(),
  ]);
  if ((m = /^adm:export:(orders|users)$/.exec(data))) {
    const kind = m[1];
    const csv = kind === 'users' ? usersCsv(await listKnownUsers()) : ordersCsv(await listAllOrders(500));
    try {
      await api.sendDocument({ chat_id: chatId, caption: `📥 خروجی ${kind}`, document: new InputFile(new TextEncoder().encode('\ufeff' + csv), `probot-${kind}.csv`, { type: 'text/csv' }) });
      await auditLog('admin.export', uid, { kind, via: 'panel' }).catch(() => {});
      return view('✅ فایل ارسال شد.', [nav()]);
    } catch { return view('❌ ارسال فایل انجام نشد.', [nav('adm:export')]); }
  }
  if (data === 'adm:links') {
    const bot = await getBotUsername().catch(() => 'PromplyBot');
    const link = (param) => `https://t.me/${bot}?start=${param}`;
    return view([
      '🔗 لینک‌های مستقیم', '',
      `💎 گرام(تون): ${link('list_tg-ton')}`,
      `⭐ استارز: ${link('list_tg-stars')}`,
      `✈️ پریمیوم: ${link('list_tg-premium')}`,
      '', '🏷️ برندها:',
      ...SHOP_CATEGORIES.slice(0, 30).map((c) => `${c.icon} ${c.nameFa}: ${link(`brand_${c.id}`)}`),
    ], [nav()]);
  }
  return adminHomeView();
}

// ---------- Text prompt router (admin already verified by handler) ----------
export async function handleAdminText(state, text, user) {
  const uid = user.id;
  await loadCatalog();
  const sel = await getSel(uid);
  switch (state.action) {
    case 'psearch': return productsView(0, text.trim().slice(0, 80));
    case 'usearch': {
      const id = Math.floor(parseNum(text) || 0);
      if (!id) return view('❌ آیدی عددی معتبر نیست.', [nav('adm:users:0')]);
      await setSel(uid, { userId: id });
      return userView(id);
    }
    case 'edit': {
      if (!sel.productId) return productsView(0);
      const field = state.field;
      let value = text.trim();
      if (['priceUsd', 'priceTomanOverride', 'durationMonths'].includes(field)) {
        value = parseNum(text);
        if (value == null || value < 0) return view('❌ عدد معتبر نیست. دوباره از صفحه محصول تلاش کن.', [nav('adm:product:back')]);
      }
      const updated = await adminUpdateProduct(sel.productId, { [field]: value });
      if (!updated) return view('❌ ویرایش ذخیره نشد. مقدار رو چک کن.', [nav('adm:product:back')]);
      await auditLog('admin.product.edit', uid, { productId: sel.productId, field }).catch(() => {});
      const v = await productView(sel.productId);
      return { ...v, text: `✅ ویرایش ذخیره شد.\n\n${v.text}`.slice(0, 4000) };
    }
    case 'add': {
      const draft = (await getDraft(uid)) || {};
      if (state.step === 'nameFa') {
        draft.nameFa = text.trim().slice(0, 120);
        await setDraft(uid, draft);
        await prompt(uid, 'add', { step: 'nameEn' });
        return view('✏️ نام انگلیسی محصول رو بفرست:', [nav('adm:products:0')]);
      }
      if (state.step === 'nameEn') {
        draft.nameEn = text.trim().slice(0, 120);
        await setDraft(uid, draft);
        return categoryPickView(0, 'add');
      }
      if (state.step === 'price') {
        const n = parseNum(text);
        if (!n || n <= 0) { await prompt(uid, 'add', { step: 'price' }); return view('❌ قیمت معتبر نیست. یه عدد مثبت بفرست:', [nav('adm:products:0')]); }
        if (draft.priceMode === 'toman') draft.priceTomanOverride = Math.round(n);
        else draft.priceUsd = Math.round(n * 100) / 100;
        await setDraft(uid, draft);
        await prompt(uid, 'add', { step: 'descriptionFa' });
        return view('📝 توضیحات فارسی محصول رو بفرست:', [nav('adm:products:0')]);
      }
      if (state.step === 'descriptionFa') {
        draft.descriptionFa = text.trim().slice(0, 800);
        await setDraft(uid, draft);
        await prompt(uid, 'add', { step: 'descriptionEn' });
        return view('📝 توضیحات انگلیسی رو بفرست، یا رد کن:', [
          [cb('⏭ رد کردن', 'adm:addskip', 'primary')],
          nav('adm:products:0'),
        ]);
      }
      if (state.step === 'descriptionEn') {
        draft.descriptionEn = text.trim().slice(0, 800);
        await setDraft(uid, draft);
        await prompt(uid, 'add', { step: 'duration' });
        return view('📅 مدت رو به ماه بفرست (0 تا 60، پیش‌فرض 1):', [nav('adm:products:0')]);
      }
      if (state.step === 'duration') {
        draft.durationMonths = Math.max(0, Math.min(60, Math.floor(parseNum(text) ?? 1)));
        await setDraft(uid, draft);
        const cat = shopCategory(draft.category);
        return view([
          '➕ محصول جدید', '',
          `🛍 ${draft.nameFa} / ${draft.nameEn}`,
          `📂 ${cat ? cat.icon + ' ' + cat.nameFa : draft.category}`,
          `💰 ${draft.priceTomanOverride ? money(draft.priceTomanOverride) + ' تومان ثابت' : '$' + draft.priceUsd + ' (+10٪ و نرخ آزاد)'}`,
          `📅 مدت: ${draft.durationMonths} ماه`,
          '', draft.descriptionFa || '',
        ], [
          [cb('✅ ساخت محصول', 'adm:addconfirm', 'success')],
          nav('adm:products:0'),
        ]);
      }
      return productsView(0);
    }
    case 'walletAdd':
    case 'walletSub': {
      if (!sel.userId) return usersView(0);
      const amount = Math.floor(parseNum(text) || 0);
      if (!amount || amount <= 0) return view('❌ مبلغ معتبر نیست.', [nav('adm:users:0')]);
      const ref = `admin-adjust:${uid}:${Date.now()}`;
      const balance = state.action === 'walletAdd'
        ? await creditWallet(sel.userId, amount, ref, 'admin_credit')
        : await debitWalletClawback(sel.userId, amount, ref, 'admin_debit');
      if (balance == null) return view('❌ تغییر موجودی انجام نشد.', [nav('adm:users:0')]);
      await auditLog(state.action === 'walletAdd' ? 'admin.wallet.credit' : 'admin.wallet.debit', uid, { uid: sel.userId, amount }).catch(() => {});
      try { await api.sendMessage({ chat_id: sel.userId, text: state.action === 'walletAdd' ? `👛 کیف پولت ${money(amount)} تومان شارژ شد. موجودی: ${money(balance)} تومان` : `👛 ${money(amount)} تومان از کیف پولت کم شد. موجودی: ${money(balance)} تومان` }); } catch {}
      const v = await userView(sel.userId);
      return { ...v, text: `✅ موجودی جدید: ${money(balance)} تومان\n\n${v.text}`.slice(0, 4000) };
    }
    case 'vip': {
      if (!sel.userId) return usersView(0);
      const days = Math.floor(parseNum(text) ?? -1);
      const rec = days >= 0 ? await setVip(sel.userId, days, uid) : null;
      if (!rec) return view('❌ تعداد روز معتبر نیست.', [nav('adm:users:0')]);
      await auditLog('admin.vip', uid, { uid: sel.userId, days }).catch(() => {});
      return userView(sel.userId);
    }
    case 'note': {
      if (!sel.userId) return usersView(0);
      await addAdminNote(sel.userId, text.trim().slice(0, 500), uid);
      await auditLog('admin.note', uid, { uid: sel.userId }).catch(() => {});
      return userView(sel.userId);
    }
    case 'msguser': {
      if (!sel.userId) return usersView(0);
      try { await api.sendMessage({ chat_id: sel.userId, text: text.trim().slice(0, 3000) }); }
      catch { return view('❌ پیام ارسال نشد (شاید کاربر بات رو بلاک کرده).', [nav('adm:users:0')]); }
      await auditLog('admin.msguser', uid, { uid: sel.userId }).catch(() => {});
      const v = await userView(sel.userId);
      return { ...v, text: `✅ پیام ارسال شد.\n\n${v.text}`.slice(0, 4000) };
    }
    case 'broadcast': {
      const allUsers = await listKnownUsers();
      const users = [];
      let skipped = 0;
      for (const u of allUsers) {
        if (await isMarketingOptedOut(u.id)) { skipped += 1; continue; }
        users.push(u);
      }
      const q = await enqueueBroadcast(users, text.trim().slice(0, 3000)); await tasks.enqueue('notify', {}).catch(() => null);
      await auditLog('admin.broadcast', uid, { queued: q.queued, skippedOptOut: skipped, via: 'panel' }).catch(() => {});
      await processNotificationQueue(api, 20).catch(() => {});
      return view(`📣 پیام همگانی در صف قرار گرفت: ${q.queued} پیام.${skipped ? ` (${skipped} نفر به‌خاطر لغو پیام تبلیغاتی رد شدن)` : ''}`, [nav()]);
    }
    case 'discount': {
      const [code, percentRaw, daysRaw, maxUsesRaw] = text.trim().split(/\s+/);
      const entry = await createAdminDiscountCode({ code, percent: parseNum(percentRaw), days: parseNum(daysRaw) || 30, maxUses: parseNum(maxUsesRaw) || 0, perUserLimit: 1, by: uid });
      if (!entry) return view('❌ ساخت کد انجام نشد. قالب: CODE PERCENT DAYS MAX_USES\nمثال: FIRST10 10 30 100', [nav('adm:discounts')]);
      await auditLog('admin.discount-code', uid, { code: entry.code, percent: entry.percent, via: 'panel' }).catch(() => {});
      const v = await discountsView();
      return { ...v, text: `✅ کد ${entry.code} با ${entry.percent}٪ تخفیف ساخته شد.\n\n${v.text}`.slice(0, 4000) };
    }
    case 'giftcard': {
      const amount = Math.floor(parseNum(text) || 0);
      const card = await createGiftCard(amount, { expiresDays: 90, by: uid });
      if (!card) return view('❌ ساخت کارت هدیه انجام نشد (حداقل 100,000 تومان).', [nav('adm:giftcards')]);
      await auditLog('admin.giftcard', uid, { amount }).catch(() => {});
      return view(`🎁 کارت هدیه ساخته شد\nکد: ${card.code}\nمبلغ: ${money(card.amountToman)} تومان\nانقضا: ${new Date(card.expiresAt).toISOString().slice(0, 10)}\nاین کد رو فقط به گیرنده بده؛ دیگه نشون داده نمی‌شه.`, [nav('adm:giftcards')]);
    }
    case 'ticketReply': {
      const ticket = (await listTickets(500)).find((x) => x.id === sel.ticketId);
      if (!ticket) return ticketsView(0);
      await updateTicket(ticket.id, { status: 'open', replies: [...(ticket.replies ?? []), { text: text.trim().slice(0, 2000), by: 'admin', at: Date.now() }] });
      await auditLog('ticket.reply', uid, { tid: ticket.id, via: 'panel' }).catch(() => {});
      try { await api.sendMessage({ chat_id: ticket.userId, text: `💬 پاسخ پشتیبانی به تیکت ${ticket.id}:\n${text.trim().slice(0, 2000)}` }); } catch {}
      return ticketsView(0);
    }
    default: return adminHomeView();
  }
}
