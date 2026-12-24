// Config store Telegram UI (Phase 3) — views only. All data and prices
// come from tgcloud/lib/config_store.js and are re-derived server-side
// there; nothing the client sends is trusted for pricing.
//
// - Store (vpn:store) and My Services (vpn:my-services) are separate
//   screens with separate callbacks; one never stands in for the other.
// - No order is created while the user is still selecting. The order is
//   created only on Confirm, after a server-side re-validation.
// - No QR is rendered: there is no QR encoder in this repo and a fake
//   QR is never shown. The config link is sent only via getPrivateConfig,
//   only in a private chat, only as a separate message the owner can copy.
// - No cancel-order button: the backend has no customer cancel API; a
//   pending order expires after 24h and frees its slot.
import { CONFIG_BANNER_URL, SUPPORT_USERNAME } from './config.js';
import { STARS_TOMAN_EACH } from './shop.js';
import { findPricingRule, configPlanLocationIds } from './config_store.js';
import { navRow, t } from './menu.js';

const cb = (text, data, style) => ({ text, callback_data: data, ...(style ? { style } : {}) });
const money = (v, d = 2) => Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const faNum = (v) => String(v).replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);
const escHtml = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const flagForCountry = (code) => {
  const c = String(code ?? '').toUpperCase();
  if (!/^[A-Z]{2}$/.test(c)) return '🌍';
  return String.fromCodePoint(...[...c].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65));
};
export const durationLabel = (days, fa = true) => (days === 30 ? (fa ? '۱ ماه' : '1 month')
  : days === 60 ? (fa ? '۲ ماه' : '2 months')
  : days === 90 ? (fa ? '۳ ماه' : '3 months')
  : days === 120 ? (fa ? '۴ ماه' : '4 months')
  : (fa ? `${faNum(days)} روز` : `${days} days`));
export const volumeLabel = (gb, fa = true) => (gb >= 1024 ? (fa ? '۱ ترابایت' : '1 TB')
  : (fa ? `${faNum(gb)} گیگابایت` : `${gb} GB`));
// Stars are fixed at 5,000 Toman each (STARS_TOMAN_EACH in shop.js), so
// the Stars amount is deterministic and never depends on a live USD rate.
export const configStarsForToman = (toman) => Math.max(1, Math.ceil(Number(toman ?? 0) / STARS_TOMAN_EACH));

export const configOrderStatusFa = (s) => ({
  pending_payment: '⏳ در انتظار پرداخت', pending_fulfillment: '⚙️ در انتظار تحویل',
  active: '✅ فعال', rejected: '❌ رد شده', refunded: '↩️ بازپرداخت‌شده',
  cancelled: '❌ لغوشده', expired: '⌛ منقضی‌شده',
}[s] ?? s);
export const configServiceStatusFa = (s) => ({
  active: '✅ فعال', pending_activation: '⏳ در انتظار فعال‌سازی', expired: '⌛ منقضی‌شده',
  revoked: '⛔ لغوشده', suspended: '⏸️ معلق',
}[s] ?? s);
const dateOf = (ms) => (ms ? new Date(ms).toISOString().slice(0, 10) : '—');
const daysLeftOf = (expiresAt, now = Date.now()) => Math.max(0, Math.ceil(((expiresAt ?? 0) - now) / 86400000));

export function configErrorText(code, lang = 'fa') {
  const fa = lang === 'fa';
  return {
    SALES_DISABLED: fa ? 'فروش کانفیگ فعلاً متوقف است.' : 'Config sales are currently paused.',
    PLAN_NOT_FOUND: fa ? 'این پلن پیدا نشد.' : 'Plan not found.',
    PLAN_UNAVAILABLE: fa ? 'این پلن فعلاً قابل خرید نیست.' : 'This plan is currently unavailable.',
    DURATION_INVALID: fa ? 'این مدت برای این پلن فعال نیست.' : 'This duration is not active for this plan.',
    VOLUME_INVALID: fa ? 'این حجم برای این پلن فعال نیست.' : 'This volume is not active for this plan.',
    LOCATION_INVALID: fa ? 'این لوکیشن برای این پلن مجاز نیست.' : 'This location is not allowed for this plan.',
    SERVER_OFFLINE: fa ? 'سرور این لوکیشن فعلاً آنلاین نیست.' : 'The server for this location is offline.',
    NOT_PRICED: fa ? 'برای این ترکیب هنوز قیمتی ثبت نشده؛ قابل خرید نیست.' : 'This combination has no price yet and cannot be bought.',
    NO_CAPACITY: fa ? 'ظرفیت این سرور پر شده؛ لوکیشن دیگری انتخاب کن.' : 'This server is full; pick another location.',
    NOT_FOUND: fa ? 'موردی پیدا نشد.' : 'Not found.',
    NOT_ACTIVE: fa ? 'این سرویس فعال نیست؛ لینک کانفیگ در دسترس نیست.' : 'This service is not active; no config link is available.',
    NO_CONFIG: fa ? 'برای این سرویس هنوز لینکی ثبت نشده.' : 'No config link has been registered for this service.',
    STORE_ERROR: fa ? 'ذخیره‌سازی موقتاً در دسترس نیست؛ دوباره تلاش کن.' : 'Storage is temporarily unavailable; try again.',
    LOCKED: fa ? 'درخواستی دیگر در حال انجام است؛ چند ثانیه بعد دوباره تلاش کن.' : 'Another request is in progress; try again shortly.',
    INSUFFICIENT: fa ? 'موجودی کیف پول کافی نیست؛ چیزی کم نشد.' : 'Insufficient wallet balance; nothing was charged.',
    NOT_PAYABLE: fa ? 'این سفارش دیگر قابل پرداخت نیست.' : 'This order is no longer payable.',
    WALLET_LOCKED: fa ? 'کیف پولت قفله؛ با پشتیبانی در تماس باش.' : 'Your wallet is locked; contact support.',
    WALLET_ERROR: fa ? 'کیف پول موقتاً قابل خواندن نیست.' : 'Wallet is temporarily unreadable.',
    CARD_NOT_CONFIGURED: fa ? 'پرداخت کارتی فعلاً فعال نیست.' : 'Card payment is currently unavailable.',
    FORBIDDEN: fa ? 'به این بخش دسترسی نداری.' : 'You do not have access to this section.',
    INVALID_PAYMENT_METHOD: fa ? 'روش پرداخت نامعتبر است.' : 'Invalid payment method.',
    CHARGE_MISSING: fa ? 'شناسه پرداخت استارز ثبت نشد.' : 'Stars charge id was not recorded.',
    DUPLICATE_CHARGE: fa ? 'این پرداخت استارز قبلاً برای سفارش دیگری ثبت شده.' : 'This Stars payment was already used for another order.',
    PAYMENT_FAILED: fa ? 'پرداخت انجام نشد و مبلغ برگشت داده شد.' : 'Payment failed and the amount was refunded.',
    NOT_DELIVERABLE: fa ? 'این سفارش فعلاً قابل تحویل نیست.' : 'This order cannot be delivered yet.',
    SERVICE_NOT_FOUND: fa ? 'سرویس پیدا نشد.' : 'Service not found.',
    SERVICE_NOT_RENEWABLE: fa ? 'این سرویس قابل تمدید نیست.' : 'This service cannot be renewed.',
    NOT_REFUNDABLE: fa ? 'این سفارش قابل بازپرداخت نیست.' : 'This order cannot be refunded.',
  }[code] ?? (fa ? 'خطایی رخ داد؛ دوباره تلاش کن.' : 'Something went wrong; try again.');
}
export function configErrorView(code, lang = 'fa', back = 'vpn:store') {
  return { text: `❌ ${configErrorText(code, lang)}`, reply_markup: { inline_keyboard: [navRow(lang, back)] } };
}

// ---- Catalog helpers (read-only over the catalog snapshot) ----
const pricedDurationsForPlan = (catalog, planId) => {
  const priced = new Set((catalog.pricingRules ?? []).filter((r) => r.planId === planId).map((r) => r.durationDays));
  return (catalog.durations ?? []).filter((d) => d.planId === planId && priced.has(d.durationDays))
    .map((d) => d.durationDays).sort((a, b) => a - b);
};
const pricedVolumesForPlanDuration = (catalog, planId, durationDays) => {
  const priced = new Set((catalog.pricingRules ?? []).filter((r) => r.planId === planId && r.durationDays === durationDays).map((r) => r.volumeGb));
  return (catalog.volumes ?? []).filter((v) => v.planId === planId && priced.has(v.volumeGb))
    .map((v) => v.volumeGb).sort((a, b) => a - b);
};
const volumePriceRange = (catalog, planId, volumeGb, durationDays) => {
  const prices = (catalog.pricingRules ?? []).filter((r) => r.planId === planId && r.volumeGb === volumeGb && r.durationDays === durationDays).map((r) => r.priceToman);
  if (!prices.length) return null;
  return { min: Math.min(...prices), max: Math.max(...prices) };
};
const locationsForSelection = (catalog, plan, volumeGb, durationDays) => (catalog.servers ?? [])
  .filter((s) => configPlanLocationIds(plan, catalog.servers ?? []).includes(s.id)
    && findPricingRule(catalog.pricingRules ?? [], plan.id, volumeGb, durationDays, s.id));
const planById = (catalog, id) => (catalog.plans ?? []).find((p) => p.id === id) ?? null;

// ---- Store intro: only plans and locations that are really live ----
export function configStoreView(catalog, lang = 'fa') {
  const fa = lang === 'fa';
  const salesOff = catalog.salesEnabled !== true;
  const plans = catalog.plans ?? [];
  const locations = catalog.servers ?? [];
  const locLine = locations.length
    ? `${fa ? '📍 لوکیشن‌های فعال' : '📍 Active locations'}: ${locations.map((s) => `${flagForCountry(s.country)} ${fa ? s.countryFa : s.country}`).join(' · ')}`
    : (fa ? '📍 فعلاً لوکیشن فعالی نیست.' : '📍 No active locations right now.');
  const lines = [`🚀 ${fa ? 'فروشگاه کانفیگ' : 'Config store'}`, '', locLine, ''];
  if (salesOff) lines.push(fa ? '⏸️ فروش کانفیگ فعلاً متوقف است.' : '⏸️ Config sales are currently paused.');
  if (salesOff && (catalog.messageFa || catalog.messageEn)) lines.push(fa ? catalog.messageFa : catalog.messageEn);
  if (!salesOff && !plans.length) lines.push(fa ? 'هنوز پلنی ثبت نشده؛ به‌زودی برمی‌گردیم.' : 'No plans yet; check back soon.');
  if (!salesOff && plans.length) lines.push(fa ? 'یک پلن رو انتخاب کن:' : 'Pick a plan:');
  const rows = [];
  if (!salesOff) for (const p of plans) rows.push([cb(`${p.icon ?? '🚀'} ${fa ? p.nameFa : p.nameEn}`, `vpn:store:plan:${p.id}`, 'success')]);
  rows.push([cb(fa ? '📦 کانفیگ‌های من' : '📦 My configs', 'vpn:my-services', 'primary')]);
  rows.push(navRow(lang, 'shop'));
  // Caption cap is 1024 chars: keep the intro short; details live on
  // the plan pages (text messages).
  return { photo: CONFIG_BANNER_URL, caption: lines.join('\n').slice(0, 1024), parse_mode: 'HTML', reply_markup: { inline_keyboard: rows } };
}

// ---- Plan page: compact duration row, full-width volume buttons ----
export function configPlanView(catalog, planId, durationDays, volumeGb, lang = 'fa') {
  // Sales off: refuse even a deep-linked plan view, not just the store intro.
  if (!catalog.salesEnabled) return configStoreView(catalog, lang);
  const fa = lang === 'fa';
  const plan = planById(catalog, planId);
  if (!plan) return configErrorView('PLAN_NOT_FOUND', lang, 'vpn:store');
  const pricedDurations = pricedDurationsForPlan(catalog, plan.id);
  if (!pricedDurations.length)
    return { text: [`${plan.icon ?? '🚀'} ${fa ? plan.nameFa : plan.nameEn}`, '', fa ? 'برای این پلن فعلاً قیمتی ثبت نشده.' : 'No price has been set for this plan yet.'].join('\n'),
      reply_markup: { inline_keyboard: [navRow(lang, 'vpn:store')] } };
  const popular = (catalog.durations ?? []).find((d) => d.planId === plan.id && d.popular === true);
  const selectedDuration = pricedDurations.includes(durationDays) ? durationDays
    : (popular && pricedDurations.includes(popular.durationDays) ? popular.durationDays : pricedDurations[0]);
  const volumes = pricedVolumesForPlanDuration(catalog, plan.id, selectedDuration);
  const selectedVolume = volumes.includes(volumeGb) ? volumeGb : null;
  const lines = [`${plan.icon ?? '🚀'} ${fa ? plan.nameFa : plan.nameEn}`, '',
    `📱 ${fa ? 'دستگاه مجاز' : 'Allowed devices'}: ${faNum(plan.maxDevices ?? 1)}`,
    '', fa ? '⏳ مدت اشتراک:' : '⏳ Duration:'];
  const rows = [];
  rows.push(pricedDurations.map((d) => {
    const isPopular = popular?.durationDays === d;
    const label = `${d === selectedDuration ? '✓ ' : ''}${durationLabel(d, fa)}${isPopular ? ' ⭐' : ''}`;
    return cb(label, `vpn:store:duration:${plan.id}:${d}`, d === selectedDuration ? 'success' : 'primary');
  }));
  lines.push('', fa ? '📦 حجم:' : '📦 Volume:');
  for (const gb of volumes) {
    const range = volumePriceRange(catalog, plan.id, gb, selectedDuration);
    const priceText = range ? (range.min === range.max ? `${money(range.min, 0)} ${fa ? 'تومان' : 'Toman'}` : `${fa ? 'از ' : 'from '}${money(range.min, 0)} ${fa ? 'تومان' : 'Toman'}`) : '—';
    rows.push([cb(`${gb === selectedVolume ? '✓ ' : ''}${volumeLabel(gb, fa)} (${durationLabel(selectedDuration, fa)}) — ${priceText}`, `vpn:store:volume:${plan.id}:${selectedDuration}:${gb}`, gb === selectedVolume ? 'success' : 'primary')]);
  }
  if (selectedVolume != null) {
    const locs = locationsForSelection(catalog, plan, selectedVolume, selectedDuration);
    lines.push('', fa ? '📍 لوکیشن (فقط سرورهای فعال با ظرفیت واقعی):' : '📍 Location (only online servers with real capacity):');
    if (!locs.length) lines.push(fa ? 'برای این ترکیب فعلاً لوکیشن فعالی نیست.' : 'No active location for this combination right now.');
    for (const s of locs) {
      const rule = findPricingRule(catalog.pricingRules ?? [], plan.id, selectedVolume, selectedDuration, s.id);
      rows.push([cb(`${flagForCountry(s.country)} ${fa ? s.countryFa : s.country} — ${money(rule.priceToman, 0)} ${fa ? 'تومان' : 'Toman'}`, `vpn:store:summary:${plan.id}:${selectedDuration}:${selectedVolume}:${s.id}`, 'success')]);
    }
  } else {
    lines.push('', fa ? '👆 اول حجم رو انتخاب کن تا لوکیشن‌ها نشون داده بشن.' : '👆 Pick a volume first to see locations.');
  }
  rows.push(navRow(lang, 'vpn:store'));
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: rows } };
}

// ---- Order summary: exact server-side price, confirm / change / cancel ----
export function configSummaryView(v, lang = 'fa') {
  const fa = lang === 'fa';
  const sel = { planId: v.plan.id, days: v.duration.durationDays, gb: v.volume.volumeGb, loc: v.server.id };
  const lines = [fa ? '🧾 خلاصه سفارش کانفیگ' : '🧾 Config order summary', '━━━━━━━━━━━━━━━', '',
    `🛍 ${fa ? 'پلن' : 'Plan'}: ${v.plan.icon ?? '🚀'} ${fa ? v.plan.nameFa : v.plan.nameEn}`,
    `📦 ${fa ? 'حجم' : 'Volume'}: ${volumeLabel(sel.gb, fa)}`,
    `⏳ ${fa ? 'مدت' : 'Duration'}: ${durationLabel(sel.days, fa)}`,
    `📍 ${fa ? 'لوکیشن' : 'Location'}: ${flagForCountry(v.server.country)} ${fa ? v.server.countryFa : v.server.country} (${v.server.name})`,
    `🔐 ${fa ? 'نوع سرویس' : 'Service type'}: VPN`,
    `📱 ${fa ? 'دستگاه مجاز' : 'Allowed devices'}: ${faNum(v.plan.maxDevices ?? 1)}`,
    ...(v.originalPriceToman != null && v.originalPriceToman > v.priceToman
      ? [`💵 ${fa ? 'قیمت اصلی' : 'Original price'}: ${money(v.originalPriceToman, 0)} ${fa ? 'تومان' : 'Toman'}`,
         `🏷️ ${fa ? 'تخفیف' : 'Discount'}: ${money(v.originalPriceToman - v.priceToman, 0)} ${fa ? 'تومان' : 'Toman'}`] : []),
    `💵 ${fa ? 'مبلغ نهایی' : 'Final amount'}: ${money(v.priceToman, 0)} ${fa ? 'تومان' : 'Toman'}`, '',
    fa ? 'شرایط تمدید: تمدید از بخش «کانفیگ‌های من» انجام می‌شود.' : 'Renewal: renew from My configs.',
    fa ? 'مصرف منصفانه: استفاده متعارف؛ جزئیات دقیق هنوز اعلام نشده است.' : 'Fair use: normal use; exact terms are not published yet.'];
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: [
    [cb(fa ? '✅ تأیید و ثبت سفارش' : '✅ Confirm and place order', `vpn:store:confirm:${sel.planId}:${sel.days}:${sel.gb}:${sel.loc}`, 'success')],
    [cb(fa ? '✏️ تغییر انتخاب' : '✏️ Change selection', `vpn:store:plan:${sel.planId}:${sel.days}:${sel.gb}`, 'primary')],
    [cb(fa ? '❌ انصراف' : '❌ Cancel', 'vpn:store', 'danger')],
  ] } };
}

// ---- Payment (invoice): wallet / Stars / manual only; card stays off ----
export function configInvoiceView(order, lang = 'fa', balance = null) {
  const fa = lang === 'fa';
  const s = order.selection ?? {};
  const stars = configStarsForToman(s.priceToman);
  const isRenewal = order.renewalOfServiceId != null;
  const enough = balance != null && s.priceToman != null && balance >= s.priceToman;
  const lines = [isRenewal ? (fa ? '🔁 فاکتور تمدید کانفیگ' : '🔁 Config renewal invoice') : (fa ? '🧾 فاکتور سفارش کانفیگ' : '🧾 Config order invoice'), '━━━━━━━━━━━━━━━', '',
    `🧾 ${fa ? 'شماره سفارش' : 'Order ID'}: ${order.id}`,
    `🛍 ${fa ? 'پلن' : 'Plan'}: ${fa ? (s.planNameFa ?? s.planId) : (s.planNameEn ?? s.planId)}`,
    `📦 ${fa ? 'حجم' : 'Volume'}: ${volumeLabel(s.volumeGb ?? 0, fa)}`,
    `⏳ ${fa ? 'مدت' : 'Duration'}: ${durationLabel(s.durationDays ?? 30, fa)}`,
    `📍 ${fa ? 'لوکیشن' : 'Location'}: ${flagForCountry(s.country)} ${fa ? (s.countryFa ?? s.country) : s.country}`,
    ...(s.originalPriceToman != null && s.originalPriceToman > s.priceToman ? [`💵 ${fa ? 'قیمت اصلی' : 'Original price'}: ${money(s.originalPriceToman, 0)} ${fa ? 'تومان' : 'Toman'}`] : []),
    `💵 ${fa ? 'مبلغ قابل پرداخت' : 'Amount due'}: ${money(s.priceToman ?? 0, 0)} ${fa ? 'تومان' : 'Toman'}`,
    `👛 ${fa ? 'موجودی کیف پول شما' : 'Your wallet balance'}: ${balance == null ? '—' : `${money(balance, 0)} ${fa ? 'تومان' : 'Toman'}`}`, '',
    fa ? '👇 روش پرداخت رو انتخاب کن:' : '👇 Choose a payment method:',
    fa ? '💳 پرداخت کارتی فعلاً فعال نیست.' : '💳 Card payment is currently unavailable.'];
  const walletLabel = balance == null ? (fa ? '👛 خرید با کیف پول' : '👛 Pay with wallet')
    : enough ? (fa ? `👛 پرداخت با کیف پول (${money(s.priceToman, 0)} تومان)` : `👛 Pay with wallet (${money(s.priceToman, 0)} Toman)`)
    : (fa ? `👛 موجودی کیف پول ناکافی است (${money(balance, 0)} تومان)` : `👛 Wallet balance insufficient (${money(balance, 0)} Toman)`);
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: [
    [cb(walletLabel, `vpn:pay:wallet:${order.id}`, enough ? 'success' : 'danger')],
    [cb(fa ? `⭐ پرداخت با استارز (${stars} ⭐)` : `⭐ Pay with Stars (${stars} ⭐)`, `vpn:pay:stars:${order.id}`, 'primary')],
    [cb(fa ? '💳 پرداخت دستی (پشتیبانی)' : '💳 Manual payment (support)', `vpn:pay:manual:${order.id}`, 'primary')],
    navRow(lang, isRenewal ? 'vpn:my-services' : 'vpn:store'),
  ] } };
}
export function configManualPayView(order, lang = 'fa') {
  const fa = lang === 'fa';
  const s = order.selection ?? {};
  const lines = [fa ? '💳 پرداخت دستی' : '💳 Manual payment', '━━━━━━━━━━━━━━━', '',
    `🧾 ${fa ? 'شماره سفارش' : 'Order ID'}: ${order.id}`,
    `💵 ${fa ? 'مبلغ' : 'Amount'}: ${money(s.priceToman ?? 0, 0)} ${fa ? 'تومان' : 'Toman'}`, '',
    fa ? `برای پرداخت، شماره سفارش رو به پشتیبانی @${SUPPORT_USERNAME} بفرست تا اطلاعات پرداخت رو بگیری. بعد از پرداخت، ادمین پرداختت رو تأیید می‌کنه و تحویل شروع می‌شه.` : `Send the order ID to support @${SUPPORT_USERNAME} for payment details. After you pay, the admin confirms it and delivery starts.`,
    fa ? 'رمز عبور یا اطلاعات ورود اکانتت رو اینجا نفرست.' : 'Do not send your account password or login details here.'];
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: [
    [{ text: t(lang).supportBtn, url: `https://t.me/${SUPPORT_USERNAME}` }],
    navRow(lang, `vpn:order:${order.id}`),
  ] } };
}
export function configPaidView(order, lang = 'fa') {
  const fa = lang === 'fa';
  const s = order.selection ?? {};
  const lines = [fa ? '✅ پرداخت انجام شد!' : '✅ Payment received!', '',
    `🧾 ${fa ? 'شماره سفارش' : 'Order ID'}: ${order.id}`,
    `🛍 ${fa ? 'پلن' : 'Plan'}: ${fa ? (s.planNameFa ?? s.planId) : (s.planNameEn ?? s.planId)}`, '',
    fa ? 'سفارش در انتظار تحویل دستی است؛ ادمین لینک کانفیگ رو تحویل می‌ده و خبرت می‌کنیم.' : 'The order is awaiting manual delivery; the admin will deliver the config link and notify you.'];
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: [
    [cb(fa ? '📦 کانفیگ‌های من' : '📦 My configs', 'vpn:my-services', 'success')],
    navRow(lang, 'vpn:store'),
  ] } };
}
export function configStarsInvoiceView(order, stars, lang = 'fa') {
  const fa = lang === 'fa';
  const s = order.selection ?? {};
  const text = [fa ? '🧾 فاکتور پرداخت با استارز تلگرام (Telegram Stars)' : '🧾 Telegram Stars payment invoice', '━━━━━━━━━━━━━━━', '',
    `📦 ${fa ? 'پلن' : 'Plan'}: ${fa ? (s.planNameFa ?? s.planId) : (s.planNameEn ?? s.planId)}`,
    `🧾 ${fa ? 'شماره سفارش' : 'Order ID'}: ${order.id}`,
    `⭐ ${fa ? 'تعداد استارز' : 'Stars'}: ${stars} Stars`, '',
    fa ? '💡 بلافاصله پس از پرداخت استارز در تلگرام، سفارش ثبت و تحویل شروع می‌شود.' : '💡 Right after you pay with Stars in Telegram, your order is confirmed and delivery starts.', '',
    fa ? '👇 برای پرداخت روی دکمه زیر کلیک کنید:' : '👇 Tap the button below to pay:'].join('\n');
  return { text, reply_markup: { inline_keyboard: [
    [cb(fa ? `⭐ پرداخت ${stars} Stars` : `⭐ Pay ${stars} Stars`, `vpn:stars:pay:${order.id}`, 'success')],
    [cb(fa ? '🔄 استعلام وضعیت پرداخت' : '🔄 Check payment status', `vpn:stars:status:${order.id}`, 'primary')],
    navRow(lang, `vpn:order:${order.id}`),
  ] } };
}
export function configStarsStatusView(order, lang = 'fa') {
  const fa = lang === 'fa';
  const status = !order ? (fa ? 'سفارش پیدا نشد.' : 'Order not found.')
    : configOrderStatusFa(order.status);
  const text = [fa ? '⭐ وضعیت پرداخت استارز' : '⭐ Stars payment status', '',
    ...(order ? [`🧾 ${fa ? 'شماره سفارش' : 'Order ID'}: ${order.id}`,
      `🛍 ${fa ? 'پلن' : 'Plan'}: ${fa ? (order.selection?.planNameFa ?? order.selection?.planId) : (order.selection?.planNameEn ?? order.selection?.planId)}`] : []),
    `⭐ ${fa ? 'وضعیت' : 'Status'}: ${status}`].join('\n');
  return { text, reply_markup: { inline_keyboard: [navRow(lang, order ? `vpn:order:${order.id}` : 'vpn:store')] } };
}

// ---- My Services: active services first, expired kept as history ----
export function configMyServicesView(services, plans, servers, lang = 'fa') {
  const fa = lang === 'fa';
  const planMap = new Map((plans ?? []).map((p) => [p.id, p]));
  const serverMap = new Map((servers ?? []).map((s) => [s.id, s]));
  const all = services ?? [];
  const active = all.filter((s) => s.status === 'active' || s.status === 'pending_activation');
  const history = all.filter((s) => !active.includes(s));
  const cardLine = (s) => {
    const plan = planMap.get(s.planId);
    const server = serverMap.get(s.serverId);
    const left = s.status === 'active' ? (fa ? `${faNum(daysLeftOf(s.expiresAt))} روز مانده` : `${daysLeftOf(s.expiresAt)} days left`) : '';
    return `${plan?.icon ?? '🚀'} ${fa ? (plan?.nameFa ?? s.planId) : (plan?.nameEn ?? s.planId)} · ${flagForCountry(server?.country)} ${fa ? (server?.countryFa ?? '') : (server?.country ?? '')}\n${volumeLabel(s.volumeGbInitial ?? 0, fa)} · ${durationLabel(Math.round(((s.expiresAt ?? 0) - (s.activatedAt ?? 0)) / 86400000) || 30, fa)} · ${configServiceStatusFa(s.status)}${left ? ` · ${left}` : ''}`;
  };
  const lines = [`📦 ${fa ? 'کانفیگ‌های من' : 'My configs'}`, ''];
  const rows = [];
  if (!all.length) lines.push(fa ? 'هنوز کانفیگی نداری. از فروشگاه کانفیگ یکی بخر.' : 'You have no configs yet. Buy one from the config store.');
  else {
    const shown = [...active, ...history].slice(0, 15);
    for (const s of shown) lines.push(cardLine(s), '');
    if (all.length > 15) lines.push(fa ? `… و ${faNum(all.length - 15)} سرویس دیگر` : `… and ${all.length - 15} more`);
    for (const s of shown) {
      const plan = planMap.get(s.planId);
      rows.push([cb(`👁 ${fa ? (plan?.nameFa ?? s.planId) : (plan?.nameEn ?? s.planId)} · ${configServiceStatusFa(s.status)}`, `vpn:service:${s.id}`, s.status === 'active' ? 'success' : 'primary')]);
    }
  }
  rows.push([cb(fa ? '🚀 فروشگاه کانفیگ' : '🚀 Config store', 'vpn:store', 'success')]);
  rows.push(navRow(lang, 'shop'));
  return { text: lines.join('\n').trim(), reply_markup: { inline_keyboard: rows } };
}
export function configServiceView(service, plan, server, lang = 'fa') {
  const fa = lang === 'fa';
  // `service` here is already a safe record: the handler strips the
  // config link before calling this view. Never render a link here.
  const left = service.status === 'active' ? daysLeftOf(service.expiresAt) : null;
  const durationDays = Math.round(((service.expiresAt ?? 0) - (service.activatedAt ?? 0)) / 86400000) || 30;
  const lines = [`${plan?.icon ?? '🚀'} ${fa ? (plan?.nameFa ?? service.planId) : (plan?.nameEn ?? service.planId)}`, '',
    `📍 ${fa ? 'لوکیشن' : 'Location'}: ${flagForCountry(server?.country)} ${fa ? (server?.countryFa ?? '') : (server?.country ?? '')}${server?.name ? ` (${server.name})` : ''}`,
    `🔐 ${fa ? 'پروتکل' : 'Protocol'}: ${service.protocol ?? '—'}`,
    `📦 ${fa ? 'حجم اولیه' : 'Initial volume'}: ${volumeLabel(service.volumeGbInitial ?? 0, fa)}`,
    `📊 ${fa ? 'حجم مصرف‌شده' : 'Used'}: ${volumeLabel(service.volumeGbUsed ?? 0, fa)}`,
    `📦 ${fa ? 'حجم باقی‌مانده' : 'Remaining'}: ${volumeLabel(service.volumeGbRemaining ?? 0, fa)}`,
    `⏳ ${fa ? 'مدت' : 'Duration'}: ${durationLabel(durationDays, fa)}`,
    `📅 ${fa ? 'فعال‌سازی' : 'Activated'}: ${dateOf(service.activatedAt)}`,
    `📅 ${fa ? 'انقضا' : 'Expires'}: ${dateOf(service.expiresAt)}${left != null ? ` (${fa ? `${faNum(left)} روز مانده` : `${left} days left`})` : ''}`,
    `⭐ ${fa ? 'وضعیت' : 'Status'}: ${configServiceStatusFa(service.status)}`,
    `🔁 ${fa ? 'تمدیدها' : 'Renewals'}: ${faNum(service.renewalCount ?? 0)}`,
    `🧾 ${fa ? 'شماره سفارش' : 'Order ID'}: ${service.orderId ?? '—'}`,
    `📊 ${fa ? 'مصرف روزانه' : 'Daily usage'}: ${service.usageAvailable ? (fa ? 'در دسترس است' : 'available') : (fa ? 'در دسترس نیست (بدون اتصال به سرور)' : 'unavailable (no server connection)')}`];
  const rows = [];
  if (service.status === 'active') rows.push([cb(fa ? '📋 دریافت کانفیگ' : '📋 Get config', `vpn:config:get:${service.id}`, 'success')]);
  if (service.status === 'active' || service.status === 'expired')
    rows.push([cb(fa ? '🔁 تمدید' : '🔁 Renew', `vpn:renew:${service.id}`, 'success')]);
  if (service.orderId) rows.push([cb(fa ? '🧾 جزئیات سفارش' : '🧾 Order details', `vpn:order:${service.orderId}`, 'primary')]);
  rows.push(navRow(lang, 'vpn:my-services'));
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: rows } };
}
export function configOrderView(order, lang = 'fa') {
  const fa = lang === 'fa';
  const s = order.selection ?? {};
  const lines = [fa ? '🧾 جزئیات سفارش کانفیگ' : '🧾 Config order details', '━━━━━━━━━━━━━━━', '',
    `🧾 ${fa ? 'شماره سفارش' : 'Order ID'}: ${order.id}`,
    `🛍 ${fa ? 'پلن' : 'Plan'}: ${fa ? (s.planNameFa ?? s.planId) : (s.planNameEn ?? s.planId)}`,
    `📦 ${fa ? 'حجم' : 'Volume'}: ${volumeLabel(s.volumeGb ?? 0, fa)}`,
    `⏳ ${fa ? 'مدت' : 'Duration'}: ${durationLabel(s.durationDays ?? 30, fa)}`,
    `📍 ${fa ? 'لوکیشن' : 'Location'}: ${flagForCountry(s.country)} ${fa ? (s.countryFa ?? s.country) : s.country}`,
    `💵 ${fa ? 'مبلغ' : 'Amount'}: ${money(s.priceToman ?? 0, 0)} ${fa ? 'تومان' : 'Toman'}`,
    `⭐ ${fa ? 'وضعیت' : 'Status'}: ${configOrderStatusFa(order.status)}`,
    ...(order.paymentMethod ? [`💳 ${fa ? 'روش پرداخت' : 'Payment method'}: ${order.paymentMethod}`] : []),
    ...(order.renewalOfServiceId ? [`🔁 ${fa ? 'تمدید سرویس' : 'Renewal of service'}: ${order.renewalOfServiceId}`] : []),
    `📅 ${fa ? 'تاریخ ثبت' : 'Created'}: ${dateOf(order.createdAt)}`,
    ...(order.paidAt ? [`✅ ${fa ? 'تاریخ پرداخت' : 'Paid'}: ${dateOf(order.paidAt)}`] : []),
    ...(order.deliveredAt ? [`🚀 ${fa ? 'تاریخ تحویل' : 'Delivered'}: ${dateOf(order.deliveredAt)}`] : []),
    ...(order.serviceId ? [`📦 ${fa ? 'سرویس' : 'Service'}: ${order.serviceId}`] : [])];
  const rows = [];
  if (order.serviceId) rows.push([cb(fa ? '👁 مشاهده سرویس' : '👁 View service', `vpn:service:${order.serviceId}`, 'success')]);
  rows.push(navRow(lang, 'vpn:my-services'));
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: rows } };
}
export function configRenewView(service, plan, options, lang = 'fa') {
  const fa = lang === 'fa';
  const lines = [`🔁 ${fa ? 'تمدید کانفیگ' : 'Renew config'}`, '',
    `${plan?.icon ?? '🚀'} ${fa ? (plan?.nameFa ?? service.planId) : (plan?.nameEn ?? service.planId)}`,
    `📦 ${fa ? 'حجم' : 'Volume'}: ${volumeLabel(service.volumeGbInitial ?? 0, fa)}`,
    `📅 ${fa ? 'انقضای فعلی' : 'Current expiry'}: ${dateOf(service.expiresAt)}`, '',
    fa ? 'مدت تمدید رو انتخاب کن؛ انقضا از تاریخ فعلی یا انقضای قبلی (هرکدوم دیرتر) جلو می‌ره و حجم تمدید به باقی‌مانده اضافه می‌شه.' : 'Pick a renewal duration; expiry extends from now or the current expiry (whichever is later) and the renewal volume is added to the remaining volume.'];
  const rows = [];
  if (!options.length) lines.push('', fa ? 'برای تمدید این سرویس فعلاً قیمتی ثبت نشده.' : 'No renewal price has been set for this service yet.');
  for (const o of options)
    rows.push([cb(`🔁 ${fa ? 'تمدید' : 'Renew'} ${durationLabel(o.durationDays, fa)} — ${money(o.priceToman, 0)} ${fa ? 'تومان' : 'Toman'}`, `vpn:renew:confirm:${service.id}:${o.durationDays}`, 'success')]);
  rows.push(navRow(lang, `vpn:service:${service.id}`));
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: rows } };
}
// The config link message: sent as a NEW message in a private chat only.
// The link sits in a <code> block so the user can tap-hold to copy it.
export function configLinkMessage(link, expiresAt, lang = 'fa') {
  const fa = lang === 'fa';
  return {
    text: [`🔐 ${fa ? 'لینک کانفیگ شما' : 'Your config link'}`, '',
      `<code>${escHtml(link)}</code>`, '',
      `📅 ${fa ? 'انقضا' : 'Expires'}: ${dateOf(expiresAt)}`, '',
      fa ? '⚠️ این لینک محرمانه است؛ با کسی به اشتراک نذار.' : '⚠️ This link is confidential; do not share it.'].join('\n'),
    parse_mode: 'HTML',
  };
}
