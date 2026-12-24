// Config admin panel (Phase 4) — bot views only. All data comes from
// tgcloud/lib/config_store.js; every action is admin-only (ADMIN_CHAT_ID,
// checked server-side in the handler AND in the store functions).
//
// - This is a section inside the CURRENT admin panel (/admin), not a
//   separate panel and not a Mini App screen (the Mini App is untouched).
// - The config link NEVER appears in any admin view: order/service
//   details, dashboard, lists and history show metadata only. The link
//   lives only on the UserService record and only getPrivateConfig
//   returns it, to the owner of an active service.
// - No fake server health is ever shown: no ping, no speed, no uptime.
//   Capacity is the real reserved/active counters from the store.
// - Prices are edited as generic (location: null) rules in a
//   volume x duration grid. A cell without a price is "not buyable",
//   never zero. Location-specific rules are listed with delete only;
//   creating them stays in the store API for now.
import { kv } from 'sdk';
import { navRow } from './menu.js';
import { flagForCountry, durationLabel, volumeLabel, configOrderStatusFa, configServiceStatusFa } from './config_ui.js';
import { ALLOWED_DURATIONS_DAYS, ALLOWED_VOLUMES_GB, ALLOWED_PROTOCOLS, ruleIsLive } from './config_store.js';

const cb = (text, data, style) => ({ text, callback_data: data, ...(style ? { style } : {}) });
const money = (v, d = 0) => Number(v ?? 0).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const faNum = (v) => String(v).replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);
const dateOf = (ms) => (ms ? new Date(ms).toISOString().slice(0, 10) : '—');
const dateTimeOf = (ms) => (ms ? new Date(ms).toISOString().slice(0, 16).replace('T', ' ') : '—');
const daysLeftOf = (expiresAt, now = Date.now()) => Math.max(0, Math.ceil(((expiresAt ?? 0) - now) / 86400000));
const escHtml = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const slugify = (text) => String(text ?? '').toLowerCase().normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || null;
export const parseToman = (text) => {
  const n = String(text ?? '').replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[,٬\s]/g, '');
  if (!/^\d+$/.test(n)) return null;
  const v = Number(n);
  return Number.isSafeInteger(v) ? v : null;
};
export const parseProtocols = (text) => {
  const list = String(text ?? '').split(/[,،\s]+/).map((p) => p.trim().toLowerCase()).filter(Boolean);
  const ok = [...new Set(list)].filter((p) => ALLOWED_PROTOCOLS.includes(p));
  return ok.length ? ok : null;
};

// Waiting state for admin text input (one prompt at a time, like the
// shop's promo/Stars prompts). The callback that opens a prompt sets it
// after the handler clears all flags; message.js consumes it.
const cfgAdminWaitKey = (uid) => `cfg-admin-wait:${uid}`;
export async function setCfgAdminWaiting(uid, state) { try { await kv.set(cfgAdminWaitKey(uid), state, { ttl: 600 }); } catch { try { await kv.set(cfgAdminWaitKey(uid), state); } catch {} } }
export async function getCfgAdminWaiting(uid) { try { return await kv.get(cfgAdminWaitKey(uid)); } catch { return null; } }
export async function clearCfgAdminWaiting(uid) { try { await kv.set(cfgAdminWaitKey(uid), null); } catch {} }

export const adminHistoryEventFa = (event) => ({
  created: 'ایجاد سفارش', 'paid:wallet': 'پرداخت با کیف پول', 'paid:manual': 'تأیید پرداخت دستی',
  'paid:stars': 'پرداخت با استارز', 'paid:card': 'پرداخت کارتی', delivered: 'تحویل سرویس',
  'delivered:renewal': 'تحویل تمدید', expired: 'انقضا', cancelled: 'لغو سفارش',
  rejected: 'رد پرداخت', revoked: 'لغو سرویس', 'revoked:refund': 'لغو به‌خاطر بازپرداخت',
  renewed: 'تمدید', restored: 'بازگردانی سرویس',
}[event] ?? event);

export function adminConfigErrorText(code, lang = 'fa') {
  const fa = lang === 'fa';
  return {
    FORBIDDEN: fa ? '⛔ به این بخش دسترسی نداری؛ فقط ادمین.' : '⛔ Access denied; admin only.',
    NOT_FOUND: fa ? 'موردی پیدا نشد.' : 'Not found.',
    NOT_PAYABLE: fa ? 'این سفارش دیگر قابل پرداخت نیست.' : 'This order is no longer payable.',
    NOT_DELIVERABLE: fa ? 'این سفارش فعلاً قابل تحویل نیست.' : 'This order cannot be delivered yet.',
    NOT_REJECTABLE: fa ? 'این سفارش قابل رد نیست؛ فقط سفارش پرداخت‌شده در انتظار تحویل رد می‌شود.' : 'This order cannot be rejected; only a paid order awaiting delivery can.',
    NOT_CANCELLABLE: fa ? 'این سفارش قابل لغو نیست؛ فقط سفارش در انتظار پرداخت لغو می‌شود.' : 'This order cannot be cancelled; only an unpaid order can.',
    NOT_REVOKABLE: fa ? 'این سرویس قابل لغو نیست.' : 'This service cannot be revoked.',
    NOT_REFUNDABLE: fa ? 'این سفارش قابل بازپرداخت نیست.' : 'This order cannot be refunded.',
    SERVICE_EXPIRED: fa ? 'این سرویس منقضی شده و قابل بازگردانی نیست؛ تمدیدش کن.' : 'This service expired and cannot be restored; renew it instead.',
    SERVICE_NOT_FOUND: fa ? 'سرویس پیدا نشد.' : 'Service not found.',
    SERVICE_NOT_RENEWABLE: fa ? 'این سرویس قابل تمدید نیست.' : 'This service cannot be renewed.',
    NO_CAPACITY: fa ? 'ظرفیت سرور پر است.' : 'The server is full.',
    SERVER_OFFLINE: fa ? 'سرور این سرویس آنلاین نیست.' : 'The server for this service is not online.',
    INVALID_CONFIG_LINK: fa ? 'فرمت لینک کانفیگ نامعتبر است؛ باید با vless:// ،vmess:// ،trojan:// ،ss:// ،wireguard:// یا hysteria2:// شروع شود.' : 'Invalid config link format; it must start with vless://, vmess://, trojan://, ss://, wireguard:// or hysteria2://.',
    CONFIG_LINK_REQUIRED: fa ? 'برای تحویل، لینک واقعی کانفیگ لازم است.' : 'A real config link is required for delivery.',
    STORE_ERROR: fa ? 'ذخیره‌سازی موقتاً در دسترس نیست؛ دوباره تلاش کن.' : 'Storage is temporarily unavailable; try again.',
    LOCKED: fa ? 'درخواستی دیگر در حال انجام است؛ چند ثانیه بعد دوباره تلاش کن.' : 'Another request is in progress; try again shortly.',
    AT_EDGE: fa ? 'این پلن همین حالا اول یا آخر فهرست است.' : 'This plan is already first or last.',
    INVALID_PRICE: fa ? 'قیمت باید عددی به تومان باشد (۰ یعنی حذف قیمت).' : 'Price must be a number in Toman (0 deletes the price).',
    INVALID_NAME: fa ? 'نام معتبر نیست.' : 'Invalid name.',
    INVALID_ID: fa ? 'شناسه معتبر نیست.' : 'Invalid id.',
    INVALID_COUNTRY: fa ? 'کشور معتبر نیست؛ کد دوحرفی کشور را بفرست (مثلاً DE).' : 'Invalid country; send the two-letter country code (e.g. DE).',
    INVALID_PROTOCOLS: fa ? 'پروتکل‌ها نامعتبرند؛ از این‌ها استفاده کن: vless ،vmess ،trojan ،shadowsocks ،wireguard ،hysteria2.' : 'Invalid protocols; use: vless, vmess, trojan, shadowsocks, wireguard, hysteria2.',
    INVALID_CAPACITY: fa ? 'ظرفیت باید عددی صفر یا بیشتر باشد.' : 'Capacity must be a number, zero or more.',
    INVALID_MAX_DEVICES: fa ? 'دستگاه مجاز باید عددی ۱ یا بیشتر باشد.' : 'Allowed devices must be 1 or more.',
    DUPLICATE_ID: fa ? 'پلن یا سروری با این شناسه از قبل هست.' : 'A plan or server with this id already exists.',
  }[code] ?? (fa ? `خطایی رخ داد (${code})؛ دوباره تلاش کن.` : `Something went wrong (${code}); try again.`);
}
export function adminConfigErrorView(code, lang = 'fa', back = 'admin:vpn:dashboard') {
  return { text: `❌ ${adminConfigErrorText(code, lang)}`, reply_markup: { inline_keyboard: [navRow(lang, back)] } };
}
export function adminConfigForbiddenView(lang = 'fa') {
  return adminConfigErrorView('FORBIDDEN', lang, 'menu');
}

// ---- Dashboard: stats separate from the general shop ----
export function adminConfigDashboardView(stats, flags, lang = 'fa') {
  const fa = lang === 'fa';
  const lines = [`🚀 ${fa ? 'مدیریت کانفیگ' : 'Config management'}`, '━━━━━━━━━━━━━━━', '',
    `${flags.configSales === true ? '🟢' : '🔴'} ${fa ? 'فروش' : 'Sales'}: ${flags.configSales === true ? (fa ? 'فعال' : 'on') : (fa ? 'متوقف' : 'paused')}`,
    '', `🛍 ${fa ? 'پلن‌ها' : 'Plans'}: ${faNum(stats.plansActive)} ${fa ? 'فعال' : 'active'} · ${faNum(stats.plansInactive)} ${fa ? 'غیرفعال' : 'inactive'} · ${faNum(stats.plansArchived)} ${fa ? 'آرشیو' : 'archived'}`,
    `🖥 ${fa ? 'سرورها' : 'Servers'}: ${faNum(stats.serversOnline)} ${fa ? 'آنلاین' : 'online'} · ${faNum(stats.serversMaintenance)} ${fa ? 'تعمیر' : 'maintenance'} · ${faNum(stats.serversOffline)} ${fa ? 'آفلاین' : 'offline'} · ${faNum(stats.serversArchived)} ${fa ? 'آرشیو' : 'archived'}`,
    `🧾 ${fa ? 'سفارش‌ها' : 'Orders'}: ${faNum(stats.ordersPendingPayment)} ${fa ? 'در انتظار پرداخت' : 'awaiting payment'} · ${faNum(stats.ordersPendingDelivery)} ${fa ? 'در انتظار تحویل' : 'awaiting delivery'} · ${fa ? 'امروز' : 'today'} ${faNum(stats.ordersToday)}`,
    `📦 ${fa ? 'سرویس‌ها' : 'Services'}: ${faNum(stats.servicesActive)} ${fa ? 'فعال' : 'active'} · ${faNum(stats.servicesNearExpiry)} ${fa ? 'نزدیک انقضا' : 'near expiry'} · ${faNum(stats.servicesExpired)} ${fa ? 'منقضی' : 'expired'} · ${faNum(stats.servicesRevoked)} ${fa ? 'لغوشده' : 'revoked'}`,
    `💵 ${fa ? 'درآمد کل کانفیگ' : 'Total config revenue'}: ${money(stats.revenueTotalToman)} ${fa ? 'تومان' : 'Toman'}`,
    `💵 ${fa ? 'درآمد این ماه' : 'Revenue this month'}: ${money(stats.revenueMonthToman)} ${fa ? 'تومان' : 'Toman'}`,
    ...(stats.unpricedCombinations > 0 ? [`⚠️ ${fa ? 'ترکیب‌های فعال بدون قیمت' : 'Active combinations without a price'}: ${faNum(stats.unpricedCombinations)}`] : [])];
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: [
    [cb(fa ? '🛍 پلن‌ها' : '🛍 Plans', 'admin:vpn:plans', 'success'), cb(fa ? '🖥 سرورها' : '🖥 Servers', 'admin:vpn:servers', 'success')],
    [cb(fa ? '🧾 سفارش‌ها' : '🧾 Orders', 'admin:vpn:orders', 'success'), cb(fa ? '📦 سرویس‌ها' : '📦 Services', 'admin:vpn:services', 'success')],
    [cb(flags.configSales === true ? (fa ? '⏸ توقف فروش کانفیگ' : '⏸ Pause config sales') : (fa ? '▶ شروع فروش کانفیگ' : '▶ Start config sales'), flags.configSales === true ? 'admin:vpn:sales:off' : 'admin:vpn:sales:on', 'primary')],
    navRow(lang, 'menu'),
  ] } };
}

// ---- Plans ----
export function adminConfigPlansView(plans, lang = 'fa') {
  const fa = lang === 'fa';
  const lines = [`🛍 ${fa ? 'پلن‌های کانفیگ' : 'Config plans'}`, ''];
  const rows = [];
  if (!plans.length) lines.push(fa ? 'هنوز پلنی ثبت نشده.' : 'No plans yet.');
  for (const p of plans) {
    const state = p.published !== true ? (fa ? '📦 آرشیو' : '📦 archived')
      : p.available === true ? (fa ? '✅ فعال' : '✅ active') : (fa ? '⏸ غیرفعال' : '⏸ inactive');
    lines.push(`${p.icon ?? '🚀'} ${fa ? p.nameFa : p.nameEn} · ${state}`);
    rows.push([cb(`${p.icon ?? '🚀'} ${fa ? p.nameFa : p.nameEn} · ${state}`, `admin:vpn:plan:${p.id}`, 'primary')]);
  }
  rows.push([cb(fa ? '➕ پلن جدید' : '➕ New plan', 'admin:vpn:plan:new', 'success')]);
  rows.push(navRow(lang, 'admin:vpn:dashboard'));
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: rows } };
}

const planStateFa = (p, fa) => (p.published !== true ? (fa ? '📦 آرشیو' : '📦 archived')
  : p.available === true ? (fa ? '✅ فعال' : '✅ active') : (fa ? '⏸ غیرفعال' : '⏸ inactive'));
const locationModeFa = (m, fa) => (m === 'all' ? (fa ? 'همه سرورها' : 'all servers')
  : m === 'none' ? (fa ? 'بدون انتخاب' : 'no selection') : (fa ? 'انتخابی' : 'selected'));
export function adminConfigPlanView(plan, servers, durations, volumes, rules, lang = 'fa') {
  const fa = lang === 'fa';
  const mode = plan.locationMode ?? 'selected';
  const liveRules = (rules ?? []).filter((r) => r.planId === plan.id && ruleIsLive(r));
  const activeDurations = (durations ?? []).filter((d) => d.planId === plan.id && d.active === true);
  const activeVolumes = (volumes ?? []).filter((v) => v.planId === plan.id && v.active === true);
  const unpriced = [];
  for (const d of activeDurations) for (const v of activeVolumes) {
    if (!liveRules.some((r) => r.volumeGb === v.volumeGb && r.durationDays === d.durationDays)) unpriced.push(`${volumeLabel(v.volumeGb, fa)} · ${durationLabel(d.durationDays, fa)}`);
  }
  const popular = (durations ?? []).find((d) => d.planId === plan.id && d.popular === true);
  const lines = [`${plan.icon ?? '🚀'} ${fa ? plan.nameFa : plan.nameEn} (${plan.id})`, '',
    `⭐ ${fa ? 'وضعیت' : 'Status'}: ${planStateFa(plan, fa)}`,
    `📱 ${fa ? 'دستگاه مجاز' : 'Allowed devices'}: ${faNum(plan.maxDevices ?? 1)}`,
    `📍 ${fa ? 'حالت لوکیشن' : 'Location mode'}: ${locationModeFa(mode, fa)}`,
    `📍 ${fa ? 'لوکیشن‌ها' : 'Locations'}: ${mode === 'all' ? (fa ? 'همه سرورها' : 'all servers') : mode === 'none' ? '—' : ((plan.locationIds ?? []).map((id) => { const s = (servers ?? []).find((x) => x.id === id); return s ? `${flagForCountry(s.country)} ${fa ? s.countryFa : s.country}` : id; }).join(' · ') || '—')}`,
    `⏳ ${fa ? 'مدت‌ها' : 'Durations'}: ${(durations ?? []).filter((d) => d.planId === plan.id).map((d) => `${durationLabel(d.durationDays, fa)}${d.active ? ' ✓' : ''}${d.popular ? ' ⭐' : ''}`).join(' · ') || '—'}`,
    `📦 ${fa ? 'حجم‌ها' : 'Volumes'}: ${(volumes ?? []).filter((v) => v.planId === plan.id).map((v) => `${volumeLabel(v.volumeGb, fa)}${v.active ? ' ✓' : ''}`).join(' · ') || '—'}`,
    `💵 ${fa ? 'قیمت‌ها' : 'Prices'}: ${faNum(liveRules.length)} ${fa ? 'قانون فعال' : 'live rules'}${unpriced.length ? `\n⚠️ ${fa ? 'بدون قیمت' : 'Unpriced'}: ${unpriced.join('، ')}` : ''}`,
    '', fa ? 'غیرفعال‌کردن پلن، سفارش‌های تاریخی را حفظ می‌کند (قیمت و انتخاب در سفارش اسنپ‌شات شده‌اند).' : 'Disabling a plan keeps its historical orders (price and selection are snapshotted in the order).'];
  const rows = [];
  rows.push([cb(plan.available === true ? (fa ? '⏸ غیرفعال کن' : '⏸ Disable') : (fa ? '▶ فعال کن' : '▶ Enable'), `admin:vpn:plan:toggle:${plan.id}`, 'primary'),
    cb(plan.published === true ? (fa ? '📦 آرشیو' : '📦 Archive') : (fa ? '📤 بازگردانی از آرشیو' : '📤 Unarchive'), plan.published === true ? `admin:vpn:plan:archive:${plan.id}` : `admin:vpn:plan:unarchive:${plan.id}`, 'primary')]);
  rows.push([cb(fa ? '⬆️ بالاتر' : '⬆️ Move up', `admin:vpn:plan:up:${plan.id}`, 'primary'), cb(fa ? '⬇️ پایین‌تر' : '⬇️ Move down', `admin:vpn:plan:down:${plan.id}`, 'primary')]);
  rows.push(['all', 'selected', 'none'].map((m) => cb(`${mode === m ? '✓ ' : ''}${locationModeFa(m, fa)}`, `admin:vpn:plan:locmode:${plan.id}:${m}`, mode === m ? 'success' : 'primary')));
  if (mode === 'selected') for (const s of servers ?? []) {
    const on = (plan.locationIds ?? []).includes(s.id);
    rows.push([cb(`${flagForCountry(s.country)} ${fa ? s.countryFa : s.country} ${on ? '✓' : '·'}`, `admin:vpn:plan:loc:${plan.id}:${s.id}`, on ? 'success' : 'primary')]);
  }
  rows.push(ALLOWED_DURATIONS_DAYS.map((d) => {
    const opt = (durations ?? []).find((x) => x.planId === plan.id && x.durationDays === d);
    return cb(`${opt?.active ? '✓ ' : ''}${durationLabel(d, fa)}${opt?.popular ? ' ⭐' : ''}`, `admin:vpn:plan:dur:${plan.id}:${d}`, opt?.active ? 'success' : 'primary');
  }));
  rows.push([cb(`${fa ? '⭐ محبوب' : '⭐ Popular'}: ${popular ? durationLabel(popular.durationDays, fa) : '—'}`, `admin:vpn:plan:durpop:${plan.id}`, 'primary')]);
  rows.push(ALLOWED_VOLUMES_GB.map((gb) => {
    const opt = (volumes ?? []).find((x) => x.planId === plan.id && x.volumeGb === gb);
    return cb(`${opt?.active ? '✓ ' : ''}${volumeLabel(gb, fa)}`, `admin:vpn:plan:vol:${plan.id}:${gb}`, opt?.active ? 'success' : 'primary');
  }));
  rows.push([cb(fa ? '✏️ ویرایش نام' : '✏️ Edit name', `admin:vpn:plan:edit:name:${plan.id}`, 'primary'),
    cb(fa ? '🎨 ویرایش آیکون' : '🎨 Edit icon', `admin:vpn:plan:edit:icon:${plan.id}`, 'primary'),
    cb(fa ? '📱 دستگاه مجاز' : '📱 Devices', `admin:vpn:plan:edit:devices:${plan.id}`, 'primary')]);
  rows.push([cb(fa ? '💵 قیمت‌ها' : '💵 Prices', `admin:vpn:prices:${plan.id}`, 'success')]);
  rows.push(navRow(lang, 'admin:vpn:plans'));
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: rows } };
}

// ---- Prices: volume x duration grid; a cell without a price is not buyable ----
export function adminConfigPricesView(plan, durations, volumes, rules, lang = 'fa') {
  const fa = lang === 'fa';
  const activeDurations = (durations ?? []).filter((d) => d.planId === plan.id && d.active === true).map((d) => d.durationDays).sort((a, b) => a - b);
  const activeVolumes = (volumes ?? []).filter((v) => v.planId === plan.id && v.active === true).map((v) => v.volumeGb).sort((a, b) => a - b);
  const genericRule = (gb, days) => (rules ?? []).find((r) => r.planId === plan.id && r.volumeGb === gb && r.durationDays === days && r.location === null && ruleIsLive(r)) ?? null;
  const lines = [`💵 ${fa ? 'قیمت‌های' : 'Prices of'} ${plan.icon ?? '🚀'} ${fa ? plan.nameFa : plan.nameEn}`, '',
    fa ? 'روی هر ترکیب بزن تا قیمتش را بگذاری؛ ۰ یعنی حذف قیمت (ترکیب غیرقابل خرید می‌شود، نه صفر).' : 'Tap a combination to set its price; 0 deletes the price (the combination becomes unbuyable, not zero).', ''];
  const rows = [];
  if (!activeDurations.length || !activeVolumes.length) lines.push(fa ? 'اول در صفحه پلن، مدت‌ها و حجم‌های فعال را انتخاب کن.' : 'First pick active durations and volumes on the plan page.');
  for (const gb of activeVolumes) {
    lines.push(`📦 ${volumeLabel(gb, fa)}:`);
    for (const days of activeDurations) {
      const rule = genericRule(gb, days);
      lines.push(`  ${durationLabel(days, fa)}: ${rule ? `${money(rule.priceToman)} ${fa ? 'تومان' : 'Toman'}` : (fa ? '— غیرقابل خرید' : '— not buyable')}`);
    }
    rows.push(activeDurations.map((days) => {
      const rule = genericRule(gb, days);
      return cb(`${volumeLabel(gb, fa)} · ${durationLabel(days, fa)} — ${rule ? money(rule.priceToman) : '—'}`, `admin:vpn:prices:edit:${plan.id}:${gb}:${days}`, rule ? 'success' : 'primary');
    }));
  }
  const locRules = (rules ?? []).filter((r) => r.planId === plan.id && r.location !== null && r.active === true);
  if (locRules.length) {
    lines.push('', fa ? 'قیمت‌های لوکیشن‌محور (فقط حذف؛ ساختشان فعلاً از API بک‌اند است):' : 'Location-specific prices (delete only; creating them is backend-API only for now):');
    for (const r of locRules) {
      lines.push(`  ${volumeLabel(r.volumeGb, fa)} · ${durationLabel(r.durationDays, fa)} · ${r.location}: ${money(r.priceToman)} ${fa ? 'تومان' : 'Toman'}`);
      rows.push([cb(`❌ ${fa ? 'حذف' : 'Delete'} ${volumeLabel(r.volumeGb, fa)} · ${durationLabel(r.durationDays, fa)} · ${r.location}`, `admin:vpn:prices:locdel:${r.id}`, 'danger')]);
    }
  }
  rows.push(navRow(lang, `admin:vpn:plan:${plan.id}`));
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: rows } };
}
export function adminConfigPricePromptView(plan, gb, days, current, lang = 'fa') {
  const fa = lang === 'fa';
  const lines = [`💵 ${fa ? 'قیمت' : 'Price'}: ${plan.icon ?? '🚀'} ${fa ? plan.nameFa : plan.nameEn} — ${volumeLabel(gb, fa)} · ${durationLabel(days, fa)}`, '',
    `${fa ? 'قیمت فعلی' : 'Current price'}: ${current != null ? `${money(current)} ${fa ? 'تومان' : 'Toman'}` : (fa ? '— غیرقابل خرید' : '— not buyable')}`, '',
    fa ? 'قیمت جدید را به تومان بفرست (مثلاً 450000). عدد ۰ یعنی حذف قیمت؛ ترکیب غیرقابل خرید می‌شود.' : 'Send the new price in Toman (e.g. 450000). 0 deletes the price; the combination becomes unbuyable.'];
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: [navRow(lang, `admin:vpn:prices:${plan.id}`)] } };
}

// ---- Servers: real counters only, never fake ping/speed/uptime ----
const serverStatusFa = (s, fa) => (s.published !== true ? (fa ? '📦 آرشیو' : '📦 archived')
  : s.status === 'online' ? (fa ? '🟢 آنلاین' : '🟢 online')
  : s.status === 'maintenance' ? (fa ? '🛠 تعمیرات' : '🛠 maintenance') : (fa ? '🔴 آفلاین' : '🔴 offline'));
export function adminConfigServersView(servers, lang = 'fa') {
  const fa = lang === 'fa';
  const lines = [`🖥 ${fa ? 'سرورهای کانفیگ' : 'Config servers'}`, ''];
  const rows = [];
  if (!servers.length) lines.push(fa ? 'هنوز سروری ثبت نشده.' : 'No servers yet.');
  for (const s of servers) {
    lines.push(`${flagForCountry(s.country)} ${s.name} · ${serverStatusFa(s, fa)} · ${fa ? 'ظرفیت' : 'capacity'} ${faNum((s.activeCount ?? 0) + (s.reservedCount ?? 0))}/${faNum(s.capacity ?? 0)}`);
    rows.push([cb(`${flagForCountry(s.country)} ${s.name} · ${serverStatusFa(s, fa)}`, `admin:vpn:server:${s.id}`, 'primary')]);
  }
  rows.push([cb(fa ? '➕ سرور جدید' : '➕ New server', 'admin:vpn:server:new', 'success')]);
  rows.push(navRow(lang, 'admin:vpn:dashboard'));
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: rows } };
}
export function adminConfigServerView(server, plans, services, lang = 'fa') {
  const fa = lang === 'fa';
  const active = (services ?? []).filter((x) => x.serverId === server.id && x.status === 'active').length;
  const connected = (plans ?? []).filter((p) => (p.locationMode === 'all') || (p.locationIds ?? []).includes(server.id));
  const free = Math.max(0, (server.capacity ?? 0) - (server.reservedCount ?? 0) - (server.activeCount ?? 0));
  const lines = [`🖥 ${server.name} (${server.id})`, '',
    `🌍 ${fa ? 'کشور' : 'Country'}: ${flagForCountry(server.country)} ${fa ? server.countryFa : server.country} (${server.country})`,
    `🏙 ${fa ? 'شهر' : 'City'}: ${server.city ? escHtml(server.city) : '—'}`,
    `⭐ ${fa ? 'وضعیت' : 'Status'}: ${serverStatusFa(server, fa)}`,
    `🔐 ${fa ? 'پروتکل‌ها' : 'Protocols'}: ${(server.protocols ?? []).join('، ') || '—'}`,
    `📊 ${fa ? 'ظرفیت' : 'Capacity'}: ${faNum(server.activeCount ?? 0)} ${fa ? 'فعال' : 'active'} · ${faNum(server.reservedCount ?? 0)} ${fa ? 'رزرو' : 'reserved'} · ${faNum(free)} ${fa ? 'آزاد' : 'free'} / ${faNum(server.capacity ?? 0)}`,
    `🛍 ${fa ? 'پلن‌های متصل' : 'Connected plans'}: ${connected.map((p) => `${p.icon ?? '🚀'} ${fa ? p.nameFa : p.nameEn}`).join(' · ') || '—'}`,
    `📦 ${fa ? 'سرویس‌های فعال روی این سرور' : 'Active services on this server'}: ${faNum(active)}`,
    ...(server.note ? [`📝 ${fa ? 'یادداشت داخلی' : 'Internal note'}: ${escHtml(server.note)}`] : []),
    '', fa ? 'سلامت سرور به‌صورت خودکار پایش نمی‌شود؛ وضعیت تعمیرات دستی است و هیچ پینگ یا سرعتی نمایش داده نمی‌شود.' : 'Server health is not monitored automatically; maintenance is manual and no ping or speed is shown.'];
  const rows = [];
  rows.push([cb(server.status === 'online' ? (fa ? '🔴 آفلاین کن' : '🔴 Set offline') : (fa ? '🟢 آنلاین کن' : '🟢 Set online'), `admin:vpn:server:toggle:${server.id}`, 'primary'),
    cb(server.status === 'maintenance' ? (fa ? '✅ پایان تعمیرات' : '✅ End maintenance') : (fa ? '🛠 تعمیرات' : '🛠 Maintenance'), `admin:vpn:server:maint:${server.id}`, 'primary')]);
  rows.push([cb(server.published === true ? (fa ? '📦 آرشیو' : '📦 Archive') : (fa ? '📤 بازگردانی از آرشیو' : '📤 Unarchive'), server.published === true ? `admin:vpn:server:archive:${server.id}` : `admin:vpn:server:unarchive:${server.id}`, 'primary'),
    cb(fa ? '🔄 بازسازی ظرفیت' : '🔄 Reconcile capacity', `admin:vpn:server:reconcile:${server.id}`, 'primary')]);
  rows.push([cb(fa ? '✏️ ویرایش نام' : '✏️ Edit name', `admin:vpn:server:edit:name:${server.id}`, 'primary'),
    cb(fa ? '🏙 ویرایش شهر' : '🏙 Edit city', `admin:vpn:server:edit:city:${server.id}`, 'primary'),
    cb(fa ? '📊 ویرایش ظرفیت' : '📊 Edit capacity', `admin:vpn:server:edit:capacity:${server.id}`, 'primary'),
    cb(fa ? '📝 یادداشت' : '📝 Note', `admin:vpn:server:edit:note:${server.id}`, 'primary')]);
  rows.push(navRow(lang, 'admin:vpn:servers'));
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: rows } };
}

// ---- Orders: payment status + delivery status, admin list only ----
export function adminConfigOrdersView(orders, filter, lang = 'fa') {
  const fa = lang === 'fa';
  const filtered = filter === 'pending_payment' ? orders.filter((o) => o.status === 'pending_payment')
    : filter === 'pending_fulfillment' ? orders.filter((o) => o.status === 'pending_fulfillment') : orders;
  const lines = [`🧾 ${fa ? 'سفارش‌های کانفیگ' : 'Config orders'}${filter === 'pending_payment' ? (fa ? ' — در انتظار پرداخت' : ' — awaiting payment') : filter === 'pending_fulfillment' ? (fa ? ' — در انتظار تحویل' : ' — awaiting delivery') : ''}`, ''];
  const rows = [];
  rows.push([
    cb(fa ? 'همه' : 'All', 'admin:vpn:orders', filter === 'all' ? 'success' : 'primary'),
    cb(fa ? 'در انتظار پرداخت' : 'Awaiting payment', 'admin:vpn:orders:pending_payment', filter === 'pending_payment' ? 'success' : 'primary'),
    cb(fa ? 'در انتظار تحویل' : 'Awaiting delivery', 'admin:vpn:orders:pending_fulfillment', filter === 'pending_fulfillment' ? 'success' : 'primary'),
  ]);
  if (!filtered.length) lines.push(fa ? 'سفارشی نیست.' : 'No orders.');
  for (const o of filtered.slice(0, 20)) {
    lines.push(`🧾 ${o.id} · ${o.planNameFa ?? o.planId} · ${money(o.priceToman)} ${fa ? 'تومان' : 'Toman'} · ${configOrderStatusFa(o.status)}`);
    rows.push([cb(`🧾 ${o.id} · ${configOrderStatusFa(o.status)}`, `admin:vpn:order:${o.id}`, o.status === 'pending_fulfillment' ? 'success' : 'primary')]);
  }
  if (filtered.length > 20) lines.push(fa ? `… و ${faNum(filtered.length - 20)} سفارش دیگر` : `… and ${filtered.length - 20} more`);
  rows.push(navRow(lang, 'admin:vpn:dashboard'));
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: rows } };
}
export function adminConfigOrderView(order, lang = 'fa') {
  const fa = lang === 'fa';
  const s = order.selection ?? {};
  const lines = [`🧾 ${fa ? 'سفارش کانفیگ' : 'Config order'} ${order.id}`, '━━━━━━━━━━━━━━━', '',
    `👤 ${fa ? 'مشتری' : 'Customer'}: ${order.username ? `@${order.username} ` : ''}(${order.userId})`,
    `🛍 ${fa ? 'پلن' : 'Plan'}: ${fa ? (s.planNameFa ?? s.planId) : (s.planNameEn ?? s.planId)}`,
    `📍 ${fa ? 'لوکیشن' : 'Location'}: ${flagForCountry(s.country)} ${fa ? (s.countryFa ?? s.country) : s.country}`,
    `📦 ${fa ? 'حجم' : 'Volume'}: ${volumeLabel(s.volumeGb ?? 0, fa)}`,
    `⏳ ${fa ? 'مدت' : 'Duration'}: ${durationLabel(s.durationDays ?? 30, fa)}`,
    `💵 ${fa ? 'مبلغ' : 'Amount'}: ${money(s.priceToman ?? 0)} ${fa ? 'تومان' : 'Toman'}${s.originalPriceToman != null && s.originalPriceToman > s.priceToman ? ` (${fa ? 'اصلی' : 'original'} ${money(s.originalPriceToman)} ${fa ? 'تومان' : 'Toman'})` : ''}`,
    `💳 ${fa ? 'روش پرداخت' : 'Payment method'}: ${order.paymentMethod ?? '—'}`,
    `⭐ ${fa ? 'وضعیت پرداخت' : 'Payment status'}: ${order.paidAt ? `${fa ? 'پرداخت‌شده' : 'paid'} · ${dateOf(order.paidAt)}` : (fa ? 'پرداخت‌نشده' : 'unpaid')}`,
    `⚙️ ${fa ? 'وضعیت تحویل' : 'Delivery status'}: ${configOrderStatusFa(order.status)}`,
    ...(order.serviceId ? [`📦 ${fa ? 'سرویس' : 'Service'}: ${order.serviceId}`] : []),
    ...(order.renewalOfServiceId ? [`🔁 ${fa ? 'تمدید سرویس' : 'Renewal of service'}: ${order.renewalOfServiceId}`] : []),
    `📅 ${fa ? 'تاریخ ثبت' : 'Created'}: ${dateOf(order.createdAt)}`,
    ...(order.deliveredAt ? [`🚀 ${fa ? 'تاریخ تحویل' : 'Delivered'}: ${dateOf(order.deliveredAt)}`] : []),
    ...(order.adminNote ? [`📝 ${fa ? 'یادداشت ادمین' : 'Admin note'}: ${escHtml(order.adminNote)}`] : []),
    '', fa ? 'لینک کانفیگ هرگز در این صفحه نمایش داده نمی‌شود؛ تحویل فقط با ثبت لینک واقعی انجام می‌شود.' : 'The config link is never shown on this page; delivery only happens by registering the real link.'];
  const rows = [];
  if (order.status === 'pending_payment') {
    rows.push([cb(fa ? '✅ تأیید پرداخت دستی' : '✅ Confirm manual payment', `admin:vpn:order:approve:${order.id}`, 'success'),
      cb(fa ? '❌ لغو سفارش' : '❌ Cancel order', `admin:vpn:order:cancel:${order.id}`, 'danger')]);
  }
  if (order.status === 'pending_fulfillment') {
    rows.push([cb(fa ? '🚀 تحویل دستی' : '🚀 Deliver manually', `admin:vpn:deliver:${order.id}`, 'success')]);
    rows.push([cb(fa ? '❌ رد پرداخت' : '❌ Reject payment', `admin:vpn:order:reject:${order.id}`, 'danger'),
      cb(fa ? '↩️ بازپرداخت' : '↩️ Refund', `admin:vpn:order:refund:${order.id}`, 'danger')]);
  }
  if (order.status === 'active') rows.push([cb(fa ? '↩️ بازپرداخت' : '↩️ Refund', `admin:vpn:order:refund:${order.id}`, 'danger')]);
  rows.push([cb(fa ? '🧾 تاریخچه' : '🧾 History', `admin:vpn:history:order:${order.id}`, 'primary')]);
  rows.push(navRow(lang, 'admin:vpn:orders'));
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: rows } };
}
export function adminConfigDeliverPromptView(order, lang = 'fa') {
  const fa = lang === 'fa';
  const s = order.selection ?? {};
  const lines = [`🚀 ${fa ? 'تحویل دستی' : 'Manual delivery'}: ${order.id}`, '',
    `👤 ${fa ? 'مشتری' : 'Customer'}: ${order.userId}`,
    `🛍 ${fa ? 'پلن' : 'Plan'}: ${fa ? (s.planNameFa ?? s.planId) : (s.planNameEn ?? s.planId)}`,
    `📍 ${fa ? 'لوکیشن' : 'Location'}: ${flagForCountry(s.country)} ${fa ? (s.countryFa ?? s.country) : s.country}`,
    `📦 ${fa ? 'حجم' : 'Volume'}: ${volumeLabel(s.volumeGb ?? 0, fa)}`,
    `⏳ ${fa ? 'مدت' : 'Duration'}: ${durationLabel(s.durationDays ?? 30, fa)}`,
    `💵 ${fa ? 'مبلغ' : 'Amount'}: ${money(s.priceToman ?? 0)} ${fa ? 'تومان' : 'Toman'}`, '',
    fa ? 'لینک واقعی کانفیگ را بفرست (vless:// ،vmess:// ،trojan:// ،ss:// ،wireguard:// یا hysteria2://). تحویل تکراری همان سرویس قبلی را برمی‌گرداند.' : 'Send the real config link (vless://, vmess://, trojan://, ss://, wireguard:// or hysteria2://). A repeat delivery returns the same service.'];
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: [navRow(lang, `admin:vpn:order:${order.id}`)] } };
}

// ---- Services: status list + detail, never the config link ----
export function adminConfigServicesView(services, filter, lang = 'fa') {
  const fa = lang === 'fa';
  const filtered = filter === 'active' ? services.filter((s) => s.status === 'active')
    : filter === 'expired' ? services.filter((s) => s.status === 'expired')
    : filter === 'revoked' ? services.filter((s) => s.status === 'revoked') : services;
  const lines = [`📦 ${fa ? 'سرویس‌های کانفیگ' : 'Config services'}${filter !== 'all' ? ` — ${configServiceStatusFa(filter)}` : ''}`, ''];
  const rows = [];
  rows.push([
    cb(fa ? 'همه' : 'All', 'admin:vpn:services', filter === 'all' ? 'success' : 'primary'),
    cb(fa ? 'فعال' : 'Active', 'admin:vpn:services:active', filter === 'active' ? 'success' : 'primary'),
    cb(fa ? 'منقضی' : 'Expired', 'admin:vpn:services:expired', filter === 'expired' ? 'success' : 'primary'),
    cb(fa ? 'لغوشده' : 'Revoked', 'admin:vpn:services:revoked', filter === 'revoked' ? 'success' : 'primary'),
  ]);
  if (!filtered.length) lines.push(fa ? 'سرویسی نیست.' : 'No services.');
  for (const s of filtered.slice(0, 20)) {
    const left = s.status === 'active' ? ` · ${faNum(daysLeftOf(s.expiresAt))} ${fa ? 'روز مانده' : 'days left'}` : '';
    lines.push(`📦 ${s.id} · ${s.planId} · ${configServiceStatusFa(s.status)}${left}`);
    rows.push([cb(`📦 ${s.id} · ${configServiceStatusFa(s.status)}`, `admin:vpn:service:${s.id}`, s.status === 'active' ? 'success' : 'primary')]);
  }
  if (filtered.length > 20) lines.push(fa ? `… و ${faNum(filtered.length - 20)} سرویس دیگر` : `… and ${filtered.length - 20} more`);
  rows.push(navRow(lang, 'admin:vpn:dashboard'));
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: rows } };
}
export function adminConfigServiceView(service, plan, server, lang = 'fa') {
  const fa = lang === 'fa';
  // `service` is the admin-safe detail: no configLink ever reaches here.
  const left = service.status === 'active' ? daysLeftOf(service.expiresAt) : null;
  const durationDays = Math.round(((service.expiresAt ?? 0) - (service.activatedAt ?? 0)) / 86400000) || 30;
  const lines = [`📦 ${fa ? 'سرویس کانفیگ' : 'Config service'} ${service.id}`, '',
    `👤 ${fa ? 'مشتری' : 'Customer'}: ${service.userId}`,
    `🛍 ${fa ? 'پلن' : 'Plan'}: ${plan ? `${plan.icon ?? '🚀'} ${fa ? plan.nameFa : plan.nameEn}` : service.planId}`,
    `📍 ${fa ? 'لوکیشن' : 'Location'}: ${server ? `${flagForCountry(server.country)} ${fa ? server.countryFa : server.country} (${server.name})` : (service.location ?? '—')}`,
    `🔐 ${fa ? 'پروتکل' : 'Protocol'}: ${service.protocol ?? '—'}`,
    `📦 ${fa ? 'حجم اولیه' : 'Initial volume'}: ${volumeLabel(service.volumeGbInitial ?? 0, fa)}`,
    `📊 ${fa ? 'حجم مصرف‌شده' : 'Used'}: ${volumeLabel(service.volumeGbUsed ?? 0, fa)}`,
    `📦 ${fa ? 'حجم باقی‌مانده' : 'Remaining'}: ${volumeLabel(service.volumeGbRemaining ?? 0, fa)}`,
    `⏳ ${fa ? 'مدت' : 'Duration'}: ${durationLabel(durationDays, fa)}`,
    `📅 ${fa ? 'فعال‌سازی' : 'Activated'}: ${dateOf(service.activatedAt)}`,
    `📅 ${fa ? 'انقضا' : 'Expires'}: ${dateOf(service.expiresAt)}${left != null ? ` (${fa ? `${faNum(left)} روز مانده` : `${left} days left`})` : ''}`,
    `⭐ ${fa ? 'وضعیت' : 'Status'}: ${configServiceStatusFa(service.status)}`,
    `🔁 ${fa ? 'تمدیدها' : 'Renewals'}: ${faNum(service.renewalCount ?? 0)}`,
    `🧾 ${fa ? 'سفارش' : 'Order'}: ${service.orderId ?? '—'}`,
    ...(service.revokeReason ? [`📝 ${fa ? 'دلیل لغو' : 'Revoke reason'}: ${escHtml(service.revokeReason)}`] : []),
    '', fa ? 'لینک کامل کانفیگ در پنل ادمین نمایش داده نمی‌شود.' : 'The full config link is never shown in the admin panel.'];
  const rows = [];
  if (service.status === 'active' || service.status === 'suspended')
    rows.push([cb(fa ? '⛔ لغو سرویس' : '⛔ Revoke service', `admin:vpn:service:revoke:${service.id}`, 'danger')]);
  if (service.status === 'revoked')
    rows.push([cb(fa ? '♻️ بازگردانی سرویس' : '♻️ Restore service', `admin:vpn:service:restore:${service.id}`, 'success')]);
  rows.push([cb(fa ? '🧾 تاریخچه' : '🧾 History', `admin:vpn:history:service:${service.id}`, 'primary')]);
  rows.push(navRow(lang, 'admin:vpn:services'));
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: rows } };
}

// ---- History (section 19): events only, never a config secret ----
export function adminConfigHistoryView(kind, id, timeline, lang = 'fa') {
  const fa = lang === 'fa';
  const lines = [`🧾 ${fa ? 'تاریخچه' : 'History'} ${kind === 'order' ? (fa ? 'سفارش' : 'order') : (fa ? 'سرویس' : 'service')} ${id}`, ''];
  const events = [...(timeline ?? [])].sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
  if (!events.length) lines.push(fa ? 'رویدادی ثبت نشده.' : 'No events recorded.');
  for (const e of events) lines.push(`• ${dateTimeOf(e.at)} — ${adminHistoryEventFa(e.event)}${e.status ? ` (${e.status})` : ''}`);
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: [navRow(lang, kind === 'order' ? `admin:vpn:order:${id}` : `admin:vpn:service:${id}`)] } };
}

// ---- Generic text prompt for admin input ----
export function adminConfigPromptView(title, hint, back, lang = 'fa') {
  const fa = lang === 'fa';
  return { text: [`✏️ ${title}`, '', hint, '', fa ? 'برای انصراف، با دکمه‌های پایین برگرد.' : 'To cancel, go back with the buttons below.'].join('\n'),
    reply_markup: { inline_keyboard: [navRow(lang, back)] } };
}
