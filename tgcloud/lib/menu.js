import { CHANNELS, SUPPORT_USERNAME, MINI_APP_URL, HOME_BANNER_URL, SUPPORT_BANNER_URL, TOPUP_BANNER_URL, PROFILE_BANNER_URL, CATALOG_BANNER_URL, ORDERS_BANNER_URL, GRAM_BANNER_URL, TELEGRAM_BANNER_URL, STARS_BANNER_URL, PREMIUM_BANNER_URL } from './config.js';
import { SHOP_CATEGORIES, SHOP_GROUPS, SHOP_PRODUCTS, shopGroup, brandsInGroup, groupOfBrand, aiHubSubcategories, shopProducts, finalPriceUsd, finalPriceTon, priceTomanFor, isTelegramProduct, isGramProduct, isStarsProduct, roundToman, discountedToman, isProductAvailable, durationMonthsOf, TELEGRAM_SUBCATEGORIES } from './shop.js';
import { orderFulfillmentStatus, soldCounts, orderLabel } from './orders.js';
import { getUsdToman, getPricingRates } from './rates.js';
import { loyaltyFor, getFavorites } from './extras.js';
import { paginate, productReviews, renewalReminders } from './features.js';
import { shopProduct } from './shop.js';
import { normalizeCardGozarPaymentUrl, isAllowedCardGozarUrl, manualCardFallback } from './cardgozar.js';
import { TON_PAYMENT_ADDRESS } from './config.js';
import { tonPaymentUrl, formatTonNano, usdtPaymentUrl, formatUsdtMicro } from './ton.js';

// Main menu + profile layout inspired by common shop bots: two-column
// green (success) buttons, profile with balance/spent/orders and a green
// full-width Menu button. Skeleton only: balances are honest zeros, lists
// are empty, and there is no payment processing anywhere yet.

export const STRINGS = {
  fa: {
    welcome: (name) => `سلام ${name} 👋\nبه پروبات خوش اومدی.\nاز منوی زیر انتخاب کن:`,
    cart: '🛒 سبد خرید', catalog: '🛍 کاتالوگ / فروشگاه', profile: '👤 پروفایل', addFunds: '➕ افزایش اعتبار',
    purchases: '🧾 خریدهای من', info: 'ℹ️ اطلاعات', support: '🆘 پشتیبانی',
    // legacy / secondary labels kept for commands and reply keyboard
    shop: '🛍 فروشگاه', credit: '💳 اعتبار من', invite: '🎁 معرفی به دوستان',
    channels: '📣 کانال‌ها', help: 'ℹ️ راهنما', settings: '⚙️ تنظیمات',
    back: '🔙 بازگشت به منو', menuBtn: '🏠 منوی اصلی', miniApp: '🚀 باز کردن مینی‌اپ',
    profileTitle: '👤 پروفایل', telegramId: 'شناسه تلگرام', username: 'نام کاربری',
    balance: 'موجودی', spent: 'خرج‌شده', orders: 'سفارش‌ها', zeroMoney: '0 تومان', zero: '0',
    pPurchases: '🧾 خریدها', pLanguage: '🌐 زبان', pTopups: '💳 شارژها',
    pPromo: '🏷️ کد تخفیف', pInvite: '🎁 معرفی دوستان',
    pApiKey: '🔑 کلید API',
    none: '—',
    addFundsTitle: '➕ افزایش اعتبار',
    addFundsBody: 'مبلغ شارژ رو انتخاب کن یا مبلغ دلخواه بفرست:',
    purchasesTitle: '🧾 خریدهای من', purchasesEmpty: 'هنوز سفارشی ثبت نشده.',
    orderBtn: '🛒 ثبت سفارش', orderConfirmBtn: '✅ تأیید سفارش', orderCancelBtn: '❌ انصراف',
    orderConfirmTitle: '🛒 تأیید سفارش', feeNote: 'قیمت نهایی شامل 10٪ کارمزد خدمت ماست.',
    orderCreatedTitle: '✅ سفارش ثبت شد', orderId: 'شماره سفارش', orderStatus: 'وضعیت',
    statusPending: '⏳ در انتظار پرداخت', statusPaid: '✅ پرداخت‌شده', statusCancelled: '❌ لغوشده', statusRefunded: '↩️ بازپرداخت‌شده', statusExpired: '⌛ منقضی‌شده', statusProcessing: '⚙️ در حال انجام', statusFulfilled: '✅ انجام‌شده', statusFailed: '❌ ناموفق', statusDeactivated: '⛔ غیرفعال‌شده',
    orderPayNote: (id) => `برای پرداخت، شماره سفارش ${id} رو به پشتیبانی @${SUPPORT_USERNAME} بفرست.\nرمز عبور یا اطلاعات ورود اکانتت رو اینجا نفرست.`,
    orderConfirmNote: 'با تأیید، سفارش با وضعیت «در انتظار پرداخت» ثبت می‌شه و برای پرداخت به پشتیبانی راهنمایی می‌شی.',
    topupsTitle: '💳 شارژها', topupsEmpty: 'هنوز شارژی ثبت نشده.',
    promoTitle: '🏷️ کد تخفیف', promoBody: 'کد تخفیف هنوز فعال نشده.',
    apiKeyTitle: '🔑 کلید API', apiKeyBody: 'برای حسابت هنوز کلید API صادر نشده.',
    infoTitle: 'ℹ️ اطلاعات',
    infoBody: 'پروبات؛ فروشگاه محصولات و اشتراک‌های دیجیتال و ابزارهای هوش مصنوعی.\nاز کاتالوگ دسته‌ها رو ببین و از پروفایل خریدها و اعتبارت رو مدیریت کن.',
    inviteTitle: '🎁 معرفی به دوستان',
    inviteBody: 'این لینک اختصاصی توئه. برای دوستات بفرست تا مستقیم وارد پروبات بشن:',
    inviteCount: (n) => `تا حالا ${n} نفر با لینک تو اومدن.`,
    share: '📤 اشتراک‌گذاری لینک',
    channelsTitle: '📣 کانال‌های ما',
    supportTitle: '🆘 پشتیبانی',
    supportBody: 'برای هر سؤال یا مشکلی روی دکمه زیر بزن و مستقیم با پشتیبانی حرف بزن:',
    supportBtn: '💬 پیام به پشتیبانی',
    helpTitle: 'ℹ️ راهنما',
    helpBody: ['/start — منوی اصلی', '/shop — کاتالوگ / فروشگاه', '/profile — پروفایل', '/credit — افزایش اعتبار', '/purchases — خریدهای من', '/invite — لینک معرفی', '/channels — کانال‌ها', '/support — پشتیبانی', '/settings — تنظیمات', '/search — جستجوی محصول', '/popular — محصولات محبوب', '/cart — سبد خرید', '/faq — پرسش‌های متداول', '/track — پیگیری سفارش', '', 'از دکمه‌های منو هم می‌تونی استفاده کنی.'].join('\n'),
    settingsTitle: '⚙️ تنظیمات', langBtn: '🌐 زبان: فارسی', langSwitch: 'Switch to English', langChanged: 'زبان به فارسی تغییر کرد ✅',
    shopTitle: '🛍 کاتالوگ / فروشگاه', shopBody: 'فعال‌سازی اشتراک با پرداخت دلاری توسط ما. یه دسته رو انتخاب کن:', shopComingSoon: 'این بخش به‌زودی باز می‌شه. هنوز محصولی برای فروش نیست.', shopNotify: '🔔 وقتی باز شد خبرم کن', shopNotified: '✅ خبرت می‌کنیم', shopNotifyOff: '🔕 دیگه خبرم نکن', shopBack: '🔙 بازگشت به فروشگاه',
    creditTitle: '💳 اعتبار من', creditBody: 'موجودی کیف پولت اینجاست. برای شارژ از افزایش اعتبار استفاده کن.',
    unknown: 'متوجه نشدم. از منوی زیر انتخاب کن یا /help رو بزن.',
  },
  en: {
    welcome: (name) => `Hi ${name} 👋\nWelcome to ProBot.\nChoose from the menu below:`,
    cart: '🛒 Cart', catalog: '🛍 Catalog / Shop', profile: '👤 Profile', addFunds: '➕ Add funds',
    purchases: '🧾 My purchases', info: 'ℹ️ Information', support: '🆘 Support',
    shop: '🛍 Shop', credit: '💳 My credit', invite: '🎁 Invite friends',
    channels: '📣 Channels', help: 'ℹ️ Help', settings: '⚙️ Settings',
    back: '🔙 Back to menu', menuBtn: '🏠 Menu', miniApp: '🚀 Open Mini App',
    profileTitle: '👤 Profile', telegramId: 'Telegram ID', username: 'Username',
    balance: 'Balance', spent: 'Spent', orders: 'Orders', zeroMoney: '$0.00', zero: '0',
    pPurchases: '🧾 Purchases', pLanguage: '🌐 Language', pTopups: '💳 Top-ups',
    pPromo: '🏷️ Promo codes', pInvite: '🎁 Referrals',
    pApiKey: '🔑 API key',
    none: '—',
    addFundsTitle: '➕ Add funds',
    addFundsBody: 'Choose a top-up amount or enter a custom amount:',
    purchasesTitle: '🧾 My purchases', purchasesEmpty: 'No orders yet.',
    orderBtn: '🛒 Place order', orderConfirmBtn: '✅ Confirm order', orderCancelBtn: '❌ Cancel',
    orderConfirmTitle: '🛒 Confirm order', feeNote: 'Final price includes our 10% service fee.',
    orderCreatedTitle: '✅ Order placed', orderId: 'Order ID', orderStatus: 'Status',
    statusPending: '⏳ Pending payment', statusPaid: '✅ Paid', statusCancelled: '❌ Cancelled', statusRefunded: '↩️ Refunded', statusExpired: '⌛ Expired', statusProcessing: '⚙️ Processing', statusFulfilled: '✅ Fulfilled', statusFailed: '❌ Failed', statusDeactivated: '⛔ Deactivated',
    orderPayNote: (id) => `To pay, send order ID ${id} to support @${SUPPORT_USERNAME}.\nDo not send your account password or login details here.`,
    orderConfirmNote: 'Confirming creates the order as pending payment and points you to support for payment.',
    topupsTitle: '💳 Top-ups', topupsEmpty: 'No top-ups yet.',
    promoTitle: '🏷️ Promo codes', promoBody: 'Promo codes are not enabled yet.',
    apiKeyTitle: '🔑 API key', apiKeyBody: 'No API key has been issued for your account yet.',
    infoTitle: 'ℹ️ Information',
    infoBody: 'ProBot: digital products, subscriptions and AI tools.\nBrowse the catalog and manage your purchases and balance from your profile.',
    inviteTitle: '🎁 Invite friends',
    inviteBody: 'This is your personal link. Send it to your friends so they land straight in ProBot:',
    inviteCount: (n) => `${n} people have joined with your link so far.`,
    share: '📤 Share link',
    channelsTitle: '📣 Our channels',
    supportTitle: '🆘 Support',
    supportBody: 'For any question or problem, tap below and talk to support directly:',
    supportBtn: '💬 Message support',
    helpTitle: 'ℹ️ Help',
    helpBody: ['/start — Main menu', '/shop — Catalog / Shop', '/profile — Profile', '/credit — Add funds', '/purchases — My purchases', '/invite — Invite link', '/channels — Channels', '/support — Support', '/settings — Settings', '/search — Search products', '/popular — Popular products', '/cart — Cart', '/faq — FAQ', '/track — Track order', '', 'You can also use the menu buttons.'].join('\n'),
    settingsTitle: '⚙️ Settings', langBtn: '🌐 Language: English', langSwitch: 'تغییر به فارسی', langChanged: 'Language changed to English ✅',
    shopTitle: '🛍 Catalog / Shop', shopBody: 'Subscription activation service — we pay in USD for you. Pick a category:', shopComingSoon: 'This section opens soon. Nothing is for sale yet.', shopNotify: '🔔 Notify me when it opens', shopNotified: "✅ We'll notify you", shopNotifyOff: "🔕 Don't notify me", shopBack: '🔙 Back to shop',
    creditTitle: '💳 My credit', creditBody: 'Your wallet balance is here. Use Add funds to top up.',
    unknown: "I didn't get that. Choose from the menu below or tap /help.",
  },
};

export const t = (lang) => STRINGS[lang] ?? STRINGS.fa;
const cb = (text, data, style) => ({ text, callback_data: data, ...(style ? { style } : {}) });
// Consistent bottom navigation for every section that needs a back
// button: blue Back on the left, green Home on the right (array order
// [back, home] renders that way in both RTL and LTR Telegram clients).
export const navRow = (lang = 'fa', back = 'profile') => [
  cb(lang === 'fa' ? '⬅️ بازگشت' : '⬅️ Back', back, 'primary'),
  cb(t(lang).menuBtn, 'menu', 'success'),
];
// Top-level sections reached from home (profile, support): Back would
// point at the same place as Home, so only Home is shown (Martin).
export const homeRow = (lang = 'fa') => [cb(t(lang).menuBtn, 'menu', 'success')];

// Two-column green grid like the reference shop bots.
export function mainMenu(lang = 'fa', isAdmin = false) {
  const s = t(lang);
  const rows = [];
  if (MINI_APP_URL) rows.push([{ text: s.miniApp, web_app: { url: MINI_APP_URL }, style: 'primary' }]);
  rows.push([cb(s.catalog, 'shop', 'success')]);
  rows.push([cb(s.addFunds, 'addfunds', 'success'), cb(s.profile, 'profile', 'success')]);
  rows.push([cb(s.support, 'support', 'success'), cb(s.cart, 'cart', 'success')]);
  // Admin panel (Martin, 2026-12-27): single full-width blue button at
  // the very bottom of home, rendered ONLY for admins. Every adm:
  // callback is re-checked server-side in the callback handler.
  if (isAdmin) rows.push([cb(lang === 'fa' ? '🛠️ پنل ادمین' : '🛠️ Admin panel', 'adm:home', 'primary')]);
  return { inline_keyboard: rows };
}

const escHtml = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// Home is a photo message: banner on top, bold title and a longer bold
// quote caption (like the reference shop bots), menu buttons below.
export function homeView(lang = 'fa', name = '', isAdmin = false) {
  const fa = lang === 'fa';
  const caption = fa
    ? [`<b>درود${name ? ` ${escHtml(name)}` : ''} به پروبات خوش اومدی 👋</b>`, '',
       '<blockquote><b>پروبات، فروشگاه اشتراک‌های دیجیتال و ابزارهای هوش مصنوعی؛ فعال‌سازی سریع روی اکانت خودت، بدون نیاز به رمز عبور، با پرداخت دلاری توسط ما و قیمت شفاف به تومان. از کاتالوگ انتخاب کن، سفارش بده و بقیه‌ش با ما.</b></blockquote>'].join('\n')
    : [`<b>Hello${name ? ` ${escHtml(name)}` : ''}, welcome to ProBot 👋</b>`, '',
       '<blockquote><b>ProBot — digital subscriptions and AI tools, activated fast on your own account with no password needed. We pay in USD for you, with transparent Toman pricing. Pick from the catalog, place your order, and leave the rest to us.</b></blockquote>'].join('\n');
  return { photo: HOME_BANNER_URL, caption, parse_mode: 'HTML', reply_markup: mainMenu(lang, isAdmin) };
}

export function backMenu(lang = 'fa', back = 'info') {
  return { inline_keyboard: [navRow(lang, back)] };
}

export function profileView(user, lang = 'fa', stats = {}) {
  const s = t(lang);
  const text = [
    s.profileTitle, '',
    `✏️ ${s.username}: ${user?.username ? '@' + user.username : s.none}`,
    `🆔 ${s.telegramId}: ${user?.id ?? s.none}`,
    '',
    `💳 ${s.balance}: ${balText(stats.balance ?? null, lang)}`,
    `📊 ${s.spent}: ${money(stats.spent ?? 0, 0)} ${lang==='fa'?'تومان':'Toman'}`,
    `✅ ${lang==='fa'?'سفارش‌های موفق':'Successful orders'}: ${stats.successfulOrders ?? 0}`,
    ...(stats.joinDate ? [`📅 ${lang==='fa'?'تاریخ عضویت':'Member since'}: ${new Date(stats.joinDate).toISOString().slice(0,10)}`] : []),
    (() => { const l = loyaltyFor(stats.spent ?? 0); return `🏅 ${lang==='fa'?'سطح وفاداری':'Loyalty level'}: ${lang==='fa'?l.fa:l.en}${l.bonusPercent?` (${lang==='fa'?'تخفیف':'bonus'} ${l.bonusPercent}٪)`:''}`; })(),
  ].join('\n');
  return {
    photo: PROFILE_BANNER_URL, caption: text.slice(0, 1024),
    reply_markup: {
      inline_keyboard: [
        [cb(s.addFunds, 'addfunds', 'success'), cb(s.pPurchases, 'purchases')],
        [cb(s.pApiKey, 'apikey'), cb(lang==='fa'?'🎁 جوایز و معرفی':'🎁 Rewards & referrals', 'profile:rewards')],
        [cb(lang==='fa'?'🛍 خرید و سرویس‌ها':'🛍 Shopping & services', 'profile:shopping'), cb(lang==='fa'?'⚙️ تنظیمات':'⚙️ Settings', 'profile:more')],
        homeRow(lang),
      ],
    },
  };
}

// Compact profile groups: every former profile feature stays reachable
// in one tap, while the profile itself fits on a phone screen.
export function profileGroupView(section, lang = 'fa') {
  const s = t(lang), fa = lang === 'fa';
  const groups = {
    rewards: [fa ? '🎁 جوایز و معرفی' : '🎁 Rewards & referrals', [
      [cb(s.pInvite, 'invite'), cb(fa ? '🎁 کارت هدیه' : '🎁 Gift card', 'gift')],
    ]],
    shopping: [fa ? '🛍 خرید و سرویس‌ها' : '🛍 Shopping & services', [
      [cb(s.pPurchases, 'purchases'), cb(fa ? '🛒 سبد خرید' : '🛒 Cart', 'cart')],
      [cb(fa ? '❤️ علاقه‌مندی‌ها' : '❤️ Favorites', 'favorites:profile'), cb(fa ? '🔁 یادآوری تمدید' : '🔁 Renewals', 'renewals')],
    ]],
    more: [fa ? '⚙️ تنظیمات' : '⚙️ Settings', [
      [cb(s.pLanguage, 'settings'), cb(s.info, 'info', 'primary')],
    ]],
  };
  const [title, rows] = groups[section] ?? groups.rewards;
  return { text: title, reply_markup: { inline_keyboard: [...rows, navRow(lang, 'profile')] } };
}

// Honest empty skeleton screens: no payment, no fake records.
const simpleView = (title, body, lang, back = 'profile') => ({
  text: [title, '', body].join('\n'),
  reply_markup: { inline_keyboard: [navRow(lang, back)] },
});
export function addFundsView(lang = 'fa', balance = 0) {
  const s = t(lang), fa = lang === 'fa';
  const rows = [];
  const presets = [200000, 500000, 1000000, 2000000, 5000000, 10000000];
  for (let i = 0; i < presets.length; i += 2)
    rows.push(presets.slice(i, i + 2).map((a) => cb(`💳 ${money(a, 0)} ${fa ? 'تومان' : 'Toman'}`, `topup:amount:${a}`, 'success')));
  rows.push([cb(fa ? '✏️ مبلغ دلخواه' : '✏️ Custom amount', 'topup:custom', 'primary')]);
  rows.push([cb(fa ? '📒 گردش حساب' : '📒 Ledger', 'ledger')]);
  rows.push([cb(s.menuBtn, 'menu', 'success')]);
  return { photo: TOPUP_BANNER_URL, caption: [s.addFundsTitle, '', `👛 ${fa ? 'موجودی کیف پول شما' : 'Your wallet balance'}: ${balText(balance, lang)}`, '', s.addFundsBody].join('\n').slice(0,1024), reply_markup: { inline_keyboard: rows } };
}
export function topupCustomView(lang = 'fa') {
  const fa = lang === 'fa';
  return { text: fa ? '✏️ مبلغ شارژ رو به تومان بفرست (حداقل 100,000):' : '✏️ Send the top-up amount in Toman (minimum 100,000):',
    reply_markup: { inline_keyboard: [navRow(lang, 'addfunds')] } };
}
export function topupInvoiceView(topup, lang = 'fa', balance = 0) {
  const fa = lang === 'fa';
  const lines = [fa ? '🧾 پیش‌فاکتور افزایش اعتبار' : '🧾 Top-up invoice', '━━━━━━━━━━━━━━━', '',
    `🧾 ${fa ? 'شماره شارژ' : 'Top-up ID'}: ${topup.id}`,
    `💵 ${fa ? 'مبلغ شارژ' : 'Top-up amount'}: ${money(topup.amountToman, 0)} ${fa ? 'تومان' : 'Toman'}${topup.amountUsd ? ` · $${money(topup.amountUsd)}` : ''}`,
    `👛 ${fa ? 'موجودی فعلی کیف پول' : 'Current wallet balance'}: ${balText(balance, lang)}`, '',
    fa ? '👇 روش پرداخت رو انتخاب کن:' : '👇 Choose a payment method:'];
  const rows = PAYMENT_METHODS.filter((m) => m.id !== 'wallet').map((m) => {
    let label = fa ? m.fa : m.en;
    if (m.id === 'stars' && topup.stars) label += ` (${topup.stars} ⭐)`;
    if (m.id === 'usdt' && topup.amountUsd) label += `: $${money(topup.amountUsd)}`;
    return [cb(label, `topup:pay:${m.id}:${topup.id}`, m.style)];
  });
  rows.push(navRow(lang, 'addfunds'));
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: rows } };
}
export function topupStarsView(topup, lang = 'fa') {
  const fa = lang === 'fa', stars = topup.stars ?? 0;
  const text = [fa ? '🧾 فاکتور پرداخت با استارز تلگرام (Telegram Stars)' : '🧾 Telegram Stars payment invoice', '━━━━━━━━━━━━━━━', '',
    `➕ ${fa ? 'افزایش اعتبار' : 'Wallet top-up'}: ${money(topup.amountToman, 0)} ${fa ? 'تومان' : 'Toman'}`,
    `🧾 ${fa ? 'شماره شارژ' : 'Top-up ID'}: ${topup.id}`,
    `⭐ ${fa ? 'تعداد استارز' : 'Stars'}: ${stars} Stars`, '',
    fa ? '💡 بلافاصله پس از پرداخت استارز، موجودی کیف پولت شارژ می‌شود.' : '💡 Right after you pay with Stars, your wallet is credited.', '',
    fa ? '👇 برای پرداخت روی دکمه زیر کلیک کنید:' : '👇 Tap the button below to pay:'].join('\n');
  return { text, reply_markup: { inline_keyboard: [
    [cb(fa ? `⭐ پرداخت ${stars} Stars` : `⭐ Pay ${stars} Stars`, `topup:stars:pay:${topup.id}`, 'success')],
    [cb(fa ? '🔄 استعلام وضعیت پرداخت' : '🔄 Check payment status', `topup:stars:status:${topup.id}`, 'primary')],
    [cb(fa ? '❌ لغو شارژ' : '❌ Cancel top-up', `topup:stars:cancel:${topup.id}`, 'danger')],
    navRow(lang, 'addfunds'),
  ] } };
}
export function topupStatusView(topup, lang = 'fa', balance = null) {
  const fa = lang === 'fa', s = t(lang);
  const status = !topup ? (fa ? 'شارژ پیدا نشد.' : 'Top-up not found.')
    : topup.status === 'paid' ? s.statusPaid : topup.status === 'cancelled' ? s.statusCancelled : s.statusPending;
  const text = [fa ? '⭐ وضعیت شارژ کیف پول' : '⭐ Wallet top-up status', '',
    ...(topup ? [`🧾 ${topup.id}`, `💵 ${money(topup.amountToman, 0)} ${fa ? 'تومان' : 'Toman'}`] : []),
    `⭐ ${s.orderStatus}: ${status}`,
    ...(balance !== null ? [`👛 ${fa ? 'موجودی کیف پول' : 'Wallet balance'}: ${balText(balance, lang)}`] : [])].join('\n');
  return { text, reply_markup: { inline_keyboard: [navRow(lang, 'addfunds')] } };
}
export function topupInstructionsView(topup, method, lang = 'fa') {
  const fa = lang === 'fa', s = t(lang);
  const m = PAYMENT_METHODS.find((x) => x.id === method);
  const text = [fa ? '✅ درخواست شارژ ثبت شد' : '✅ Top-up request created', '',
    `🧾 ${fa ? 'شماره شارژ' : 'Top-up ID'}: ${topup.id}`,
    `💵 ${fa ? 'مبلغ شارژ' : 'Top-up amount'}: ${money(topup.amountToman, 0)} ${fa ? 'تومان' : 'Toman'}${topup.amountUsd ? ` · $${money(topup.amountUsd)}` : ''}`,
    `⭐ ${s.orderStatus}: ${s.statusPending}`, '',
    fa ? `برای تکمیل پرداخت با «${m ? m.fa : method}»، شماره شارژ رو به پشتیبانی @${SUPPORT_USERNAME} بفرست تا اطلاعات پرداخت رو بگیری. بعد از پرداخت، موجودی کیف پولت شارژ می‌شه.`
       : `To complete payment via ${m ? m.en : method}, send your top-up ID to support @${SUPPORT_USERNAME} for payment details. Your wallet will be credited after payment.`].join('\n');
  return { text, reply_markup: { inline_keyboard: [
    [{ text: s.supportBtn, url: `https://t.me/${SUPPORT_USERNAME}` }],
    navRow(lang, 'topups'),
  ] } };
}
export function purchasesView(allOrders = [], lang = 'fa', error = false, page = 0) {
  const pg = paginate(allOrders, page, 5); const orders = pg.items;
  const s = t(lang), fa = lang === 'fa';
  if (error) return simpleView(s.purchasesTitle, fa ? '⚠️ سفارش‌ها موقتاً قابل خواندن نیستن؛ کمی بعد دوباره تلاش کن.' : '⚠️ Orders are temporarily unreadable; please try again shortly.', lang);
  if (!orders.length) return simpleView(s.purchasesTitle, s.purchasesEmpty, lang);
  const lines = [s.purchasesTitle, ''];
  for (const o of orders) {
    lines.push(`🧾 ${orderLabel(o)}`, `⭐ ${fa ? o.nameFa : o.nameEn}`,
      `⭐ ${fa ? 'قیمت' : 'Price'}: $${money(o.priceUsd)}${o.priceToman ? ` · ${money(o.priceToman, 0)} ${fa ? 'تومان' : 'Toman'}` : ''}`,
      `⭐ ${s.orderStatus}: ${statusLabel(orderFulfillmentStatus(o), lang)}`, '');
  }
  const rows = orders.map((o) => [cb(`🔎 ${orderLabel(o)}`, `track:${o.id}`, 'primary')]);
  if (pg.totalPages > 1) rows.push([...(pg.hasPrev ? [cb(fa?'⬅️ قبلی':'⬅️ Prev', `purchases:${pg.page-1}`)] : []), cb(`${pg.page+1}/${pg.totalPages}`, 'noop'), ...(pg.hasNext ? [cb(fa?'بعدی ➡️':'Next ➡️', `purchases:${pg.page+1}`)] : [])]);
  rows.push(navRow(lang, 'profile'));
  return { text: lines.join('\n').trim(), reply_markup: { inline_keyboard: rows } };
}
export function topupsView(allTopups = [], lang = 'fa', balance = 0, page = 0) {
  const s = t(lang), fa = lang === 'fa';
  const pg = paginate(allTopups, page, 5); const topups = pg.items;
  const lines = [s.topupsTitle, '', `👛 ${fa ? 'موجودی کیف پول' : 'Wallet balance'}: ${balText(balance, lang)}`, ''];
  if (!allTopups.length) lines.push(s.topupsEmpty);
  for (const x of topups) lines.push(`🧾 ${x.id}`, `💵 ${money(x.amountToman, 0)} ${fa ? 'تومان' : 'Toman'}${x.stars ? ` · ${x.stars} ⭐` : ''}`,
    `⭐ ${s.orderStatus}: ${x.status === 'paid' ? s.statusPaid : x.status === 'cancelled' ? s.statusCancelled : x.status === 'expired' ? s.statusExpired : s.statusPending}`, '');
  const rows = topups.filter((x) => x.status === 'pending_payment' && ['card', 'ton', 'usdt'].includes(x.paymentMethod))
    .map((x) => [cb(`${fa ? '🔄 بررسی پرداخت' : '🔄 Check payment'} ${x.id}`, `${x.paymentMethod}:check:topup:${x.id}`, 'primary')]);
  rows.push([cb(s.addFunds, 'addfunds', 'success')]);
  if (pg.totalPages > 1) rows.push([...(pg.hasPrev ? [cb(fa?'⬅️ قبلی':'⬅️ Prev', `topups:${pg.page-1}`)] : []), cb(`${pg.page+1}/${pg.totalPages}`, 'noop'), ...(pg.hasNext ? [cb(fa?'بعدی ➡️':'Next ➡️', `topups:${pg.page+1}`)] : [])]);
  rows.push(navRow(lang, 'addfunds'));
  return { text: lines.join('\n').trim(), reply_markup: { inline_keyboard: rows } };
}
export function promoView(lang = 'fa', codes = []) {
  const fa = lang === 'fa';
  if (!codes.length) return simpleView(t(lang).promoTitle,
    fa ? 'هنوز کد تخفیفی نداری. با معرفی دوستات، از هر خریدشون یه کد تخفیف 1 تا 20٪ می‌گیری.' : 'No discount codes yet. Invite friends and earn a 1-20% code from each of their purchases.', lang);
  const lines = [t(lang).promoTitle, ''];
  for (const c of codes) {
    const st = c.status === 'used' ? (fa ? '⚪ استفاده‌شده' : '⚪ Used')
      : c.expiresAt && Date.now() > c.expiresAt ? (fa ? '⌛ منقضی‌شده' : '⌛ Expired')
      : c.reserved ? (fa ? '🟡 رزرو سفارش در انتظار' : '🟡 Reserved by a pending order')
      : (fa ? '🟢 فعال' : '🟢 Active');
    lines.push(`🏷️ ${c.code} · ${c.percent}٪ · ${st}`,
      ...(c.expiresAt ? [`📅 ${fa ? 'اعتبار تا' : 'Valid until'}: ${new Date(c.expiresAt).toISOString().slice(0, 10)}`] : []), '');
  }
  lines.push(fa ? 'موقع خرید، توی پیش‌فاکتور «ثبت کد تخفیف» رو بزن و کد رو وارد کن.' : 'At checkout, tap Enter discount code on the invoice and send the code.');
  return { text: lines.join('\n').trim(), reply_markup: { inline_keyboard: [navRow(lang, 'profile')] } };
}
export const apiKeyView = (lang = 'fa') => simpleView(t(lang).apiKeyTitle, t(lang).apiKeyBody, lang);

export function infoView(lang = 'fa') {
  const s = t(lang);
  return {
    text: [s.infoTitle, '', s.infoBody].join('\n'),
    reply_markup: {
      inline_keyboard: [
        [cb(s.channels, 'channels'), cb(s.help, 'help')],
        [cb(s.settings, 'settings'), cb(s.support, 'support')],
        [cb(lang==='fa'?'❓ پرسش‌های متداول':'❓ FAQ', 'faq', 'primary')],[cb(lang==='fa'?'📜 قوانین':'📜 Terms','terms'),cb(lang==='fa'?'ℹ️ درباره پروبات':'ℹ️ About','about')],[cb(lang==='fa'?'🟢 وضعیت سیستم':'🟢 System status','status','primary')],
        navRow(lang, 'profile'),
      ],
    },
  };
}

export function inviteView(botUsername, userId, lang = 'fa', count = 0, stats = null, referrals = [], events = []) {
  const s = t(lang), fa = lang === 'fa';
  const link = `https://t.me/${botUsername}?start=ref_${userId}`;
  const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent('ProBot')}`;
  const lines = [s.inviteTitle, '', s.inviteBody, '', link, '', s.inviteCount(stats?.total ?? count),
    ...(stats ? [fa ? `📊 امروز: ${stats.today} · 7 روز اخیر: ${stats.last7} · 30 روز اخیر: ${stats.last30}` : `📊 Today: ${stats.today} · Last 7 days: ${stats.last7} · Last 30 days: ${stats.last30}`] : []),
    '', fa ? '🎁 از هر خرید فعال‌شده رفرال‌هات، بر اساس مبلغ خرید یه کد تخفیف شخصی 1 تا 20٪ می‌گیری (یک‌بارمصرف، 90 روز اعتبار).' : '🎁 Every activated purchase by your referrals earns you a personal one-time 1-20% discount code scaled by the purchase amount (valid 90 days).'];
  if (referrals.length) {
    lines.push('', fa ? '👥 رفرال‌های تو:' : '👥 Your referrals:');
    for (const r of referrals.slice(0, 20)) {
      const mine = events.filter((e) => e.referredUserId === r.id);
      const total = mine.reduce((a, e) => a + (e.priceToman || 0), 0);
      lines.push(`🆔 ${r.id}${r.username ? ` · @${r.username}` : ''}`,
        ...(r.joinedAt ? [`📅 ${fa ? 'عضویت' : 'Joined'}: ${new Date(r.joinedAt).toISOString().slice(0, 10)}`] : []),
        `🛍 ${fa ? 'خرید فعال‌شده' : 'Activated purchases'}: ${mine.length}${total ? ` · ${money(total, 0)} ${fa ? 'تومان' : 'Toman'}` : ''}`,
        ...(mine.length ? [`🏷️ ${fa ? 'کدهای گرفته‌شده' : 'Codes earned'}: ${mine.map((e) => `${e.code} (${e.percent}٪)`).join(' · ')}`] : []),
        '');
    }
    if (referrals.length > 20) lines.push(fa ? `… و ${referrals.length - 20} نفر دیگه` : `… and ${referrals.length - 20} more`);
  } else lines.push('', fa ? '👥 هنوز رفرالی نداری.' : '👥 No referrals yet.');
  return {
    text: lines.join('\n').trim(),
    reply_markup: { inline_keyboard: [[{ text: s.share, url: shareUrl }], navRow(lang, 'profile')] },
  };
}

export function channelsView(lang = 'fa') {
  const s = t(lang);
  const rows = CHANNELS.map((c) => [{ text: `📣 ${lang === 'fa' ? c.nameFa : c.nameEn}`, url: `https://t.me/${c.username}` }]);
  rows.push(navRow(lang, 'info'));
  return { text: s.channelsTitle, reply_markup: { inline_keyboard: rows } };
}

export function supportView(lang = 'fa') {
  const s = t(lang), fa = lang === 'fa';
  return {
    photo: SUPPORT_BANNER_URL, caption: [s.supportTitle, '', fa ? 'یکی از راه‌های زیر رو انتخاب کن:' : 'Choose one of the options below:'].join('\n'),
    reply_markup: { inline_keyboard: [
      [{ text: fa ? '💬 پیام به اکانت پشتیبانی' : '💬 Message support account', url: `https://t.me/${SUPPORT_USERNAME}` }],
      [{ text: fa ? '👥 پرسش در گروه' : '👥 Ask in the group', url: 'https://t.me/pgapy' }],
      [cb(fa ? '🎫 تیکت پشتیبانی' : '🎫 Support ticket', 'ticket:new', 'success')],
      homeRow(lang),
    ] },
  };
}

export function helpView(lang = 'fa') {
  const s = t(lang);
  return { text: [s.helpTitle, '', s.helpBody].join('\n'), reply_markup: backMenu(lang) };
}

export function settingsView(lang = 'fa') {
  const s = t(lang);
  return {
    text: [s.settingsTitle, '', s.langBtn].join('\n'),
    reply_markup: { inline_keyboard: [[cb(`🌐 ${s.langSwitch}`, 'lang:toggle')], navRow(lang, 'profile')] },
  };
}

const FA_CAT={aihub:'کلید API',lovable:'لاوابل',muse:'میوز',antigravity:'آنتی‌گراویتی',huggingface:'هاگینگ‌فیس',chatgpt:'چت‌جی‌پی‌تی',gemini:'جمنای',capcut:'کپ‌کات',grok:'گراک',claude:'کلاد',spotify:'اسپاتیفای',duolingo:'دولینگو',kling:'کلینگ',suno:'سونو',elevenlabs:'ایلون‌لبز',netflix:'نتفلیکس',veo:'ویو 3',youtube:'یوتیوب',telegram:'تلگرام',midjourney:'میدجورنی',canva:'کانوا',perplexity:'پرپلکسیتی',cursor:'کرسر',applemusic:'اپل موزیک',discord:'دیسکورد',notion:'نوشن',grammarly:'گرامرلی',linkedin:'لینکدین',x:'ایکس (توییتر)',facebook:'فیسبوک',tiktok:'تیک‌تاک',kick:'کیک',twitch:'توییچ',tradingview:'تریدینگ‌ویو',figma:'فیگما',inshot:'اینشات',adobe:'ادوبی',microsoft365:'مایکروسافت 365',googleone:'گوگل وان',youtubemusic:'یوتیوب موزیک',soundcloud:'ساوندکلاد'};
const money=(v,d=2)=>Number(v).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});
const tonText=(v)=>v==null?'—':`${Number(v).toLocaleString('en-US',{maximumFractionDigits:4})} TON`;
const priceLabel=(p,rates,lang,discount=0)=>{const fa=lang==='fa';const toman=priceTomanFor(p,rates,discount);const usd=finalPriceUsd(p,rates?.tonUsd);
 if(p.subcategory==='tg-stars'||isGramProduct(p)) return `${money(toman,0)} ${fa?'تومان':'Toman'}`;
 if(p.subcategory==='tg-premium') return toman?`${money(toman,0)} ${fa?'تومان':'Toman'}`:(fa?'نرخ در دسترس نیست':'Rate unavailable');
 if(isTelegramProduct(p)){const ton=finalPriceTon(p,rates?.tonUsd,discount);return ton==null?(fa?'نرخ تون در دسترس نیست':'TON rate unavailable'):`${tonText(ton)}${toman?` · ${money(toman,0)} ${fa?'تومان':'Toman'}`:''}${usd?` ($${money(Math.round(usd*(1-discount/100)*100)/100)})`:''}`;}
 return usd==null?'—':`$${money(Math.round(usd*(1-discount/100)*100)/100)}${toman?` · ${money(toman,0)} ${fa?'تومان':'Toman'}`:''}`;};
const balText=(v,lang)=>v==null?(lang==='fa'?'⚠️ موقتاً قابل خواندن نیست':'⚠️ temporarily unreadable'):`${money(v,0)} ${lang==='fa'?'تومان':'Toman'}`;
export async function shopAiHubView(lang='fa'){
 const fa=lang==='fa', subs=aiHubSubcategories(); const rows=[];
 for(let i=0;i<subs.length;i+=2) rows.push(subs.slice(i,i+2).map(c=>cb(`${c.icon} ${fa?c.nameFa:c.name}`,`shop:sub:${c.id}`,'primary')));
 rows.push(navRow(lang,'shop:group:ai'));
 return {text:fa?'🔑 کلید API\n\nشرکت رو انتخاب کن؛ قیمت هر مدل بر اساس هر 1 میلیون توکن ورودی و خروجی است و اعتبار 10 دلاری فعال می‌شود:':'🔑 API KEYS\n\nPick a company; each model is priced per 1M input/output tokens and activates $10 of API credit:',reply_markup:{inline_keyboard:rows}};
}
export function shopTelegramView(lang='fa'){
 const fa=lang==='fa'; const rows=TELEGRAM_SUBCATEGORIES.map(c=>[cb(`${c.icon} ${fa?c.nameFa:c.name}`,`shop:tgsub:${c.id}`,'primary')]);
 rows.push(navRow(lang,'shop'));
 return {photo:TELEGRAM_BANNER_URL,caption:'',reply_markup:{inline_keyboard:rows}};
}
export async function shopTelegramStarsView(lang='fa'){
 const fa=lang==='fa'; const view=await shopProductListView(fa?'⭐ خرید استارز':'⭐ Buy Stars',shopProducts('telegram','tg-stars'),lang,'shop:cat:telegram');
 view.reply_markup.inline_keyboard.unshift([cb(fa?'✏️ تعداد دلخواه (حداقل 50)':'✏️ Custom amount (min 50)','shop:stars-custom','success')]);
 return { photo: STARS_BANNER_URL, caption: '', reply_markup: view.reply_markup };
}
export async function shopTelegramGramView(lang='fa'){
 const fa=lang==='fa'; const view=await shopProductListView(fa?'💎 خرید گرام(تون)':'💎 Buy Gram (TON)',shopProducts('telegram','tg-ton'),lang,'shop:cat:telegram');
 view.reply_markup.inline_keyboard.unshift([cb(fa?'✏️ مقدار دلخواه (حداقل 1)':'✏️ Custom amount (min 1)','shop:gram-custom','success')]);
 return { photo: GRAM_BANNER_URL, caption: '', reply_markup: view.reply_markup };
}
export async function shopTelegramPremiumView(lang='fa'){
 const fa=lang==='fa'; const view=await shopProductListView(fa?'✈️ خرید پریمیوم':'✈️ Buy Premium',shopProducts('telegram','tg-premium'),lang,'shop:cat:telegram');
 return { photo: PREMIUM_BANNER_URL, caption: '', reply_markup: view.reply_markup };
}
export function gramCustomPromptView(lang='fa'){
 const fa=lang==='fa';
 return {text:fa?'💎 تعداد گرام(تون) دلخواه رو بفرست (حداقل 1):':'💎 Send the Gram (TON) amount (minimum 1):',reply_markup:{inline_keyboard:[navRow(lang,'shop:tgsub:tg-ton')]}};
}
export function starsCustomPromptView(lang='fa'){
 const fa=lang==='fa';
 return {text:fa?'⭐ تعداد استارز دلخواه رو بفرست (حداقل 50):':'⭐ Send the Stars amount (minimum 50):',reply_markup:{inline_keyboard:[navRow(lang,'shop:tgsub:tg-stars')]}};
}
export async function shopProductListView(title,products,lang='fa',back='shop'){
 const rates=await getPricingRates().catch(()=>null);
 const rows=products.map(p=>[cb(p.subcategory==='tg-stars'?(lang==='fa'?`${p.starsAmount} استارز تلگرام: ${money(priceTomanFor(p,rates),0)} تومن`:`${p.starsAmount} Telegram Stars: ${money(priceTomanFor(p,rates),0)} Toman`):isGramProduct(p)?(lang==='fa'?`${p.tonAmount} عدد گرام(تون): ${money(priceTomanFor(p,rates),0)} تومان`:`${p.tonAmount} Gram (TON): ${money(priceTomanFor(p,rates),0)} Toman`):p.subcategory==='tg-premium'?(lang==='fa'?`${p.nameFa}: ${priceLabel(p,rates,lang)}`:`Premium ${p.durationMonths>=12?'1 year':p.durationMonths===6?'6 months':'3 months'}: ${priceLabel(p,rates,lang)}`):`${lang==='fa'?p.nameFa:p.nameEn}: ${isProductAvailable(p)?priceLabel(p,rates,lang):(lang==='fa'?'ناموجود':'Unavailable')}`,`shop:product:${p.id}`,isProductAvailable(p)?'success':'danger')]);
 if(!products.length) rows.push([cb(lang==='fa'?'هنوز محصولی ثبت نشده':'No products yet','shop:noop')]);
 rows.push(navRow(lang,back));
 return {text:title,reply_markup:{inline_keyboard:rows}};
}
export async function shopProductView(p,lang='fa',botUsername=null,isFavorite=false){
 const fa=lang==='fa'; const [rates, soldMap, rev] = await Promise.all([getPricingRates().catch(()=>null), soldCounts().catch(()=>({})), productReviews(p.id).catch(()=>({count:0,average:null}))]); const sold = soldMap[p.id] ?? 0; const badgeText=(p.badges??[]).map(b=>b==='popular'?(fa?'🔥 پرفروش':'🔥 Bestseller'):(fa?'🆕 جدید':'🆕 New')).join(' · ');
 const icon=SHOP_CATEGORIES.find(c=>c.id===p.category)?.icon??'🛍️';
 const dur=p.apiInputPer1M!=null?(fa?'💳 اعتبار: 10 دلار':'💳 Credit: $10'):p.subcategory==='tg-stars'?(fa?`⭐ تعداد: ${p.starsAmount} استارز`:`⭐ Amount: ${p.starsAmount} Stars`):isGramProduct(p)?(fa?`💎 مقدار: ${p.tonAmount} عدد گرام(تون)`:`💎 Amount: ${p.tonAmount} Gram (TON)`):(fa?`📅 مدت: ${p.durationMonths>=12?'یک سال':p.durationMonths===6?'شش ماه':p.durationMonths===3?'سه ماه':'یک ماه'}`:`📅 Duration: ${p.durationMonths>=12?'1 year':p.durationMonths===6?'6 months':p.durationMonths===3?'3 months':'1 month'}`);
 const lines=[`${icon} ${fa?p.nameFa:p.nameEn}`,'',`💰 ${fa?'قیمت':'Price'}: ${priceLabel(p,rates,lang)}`,dur,`📦 ${fa?p.formatFa:p.formatEn}`,...(badgeText?[`🏷️ ${badgeText}`]:[]),...(sold?[`🛒 ${fa?'فروخته‌شده':'Sold'}: ${sold}`]:[]),...(rev.count?[`⭐ ${rev.average}/5 (${rev.count} ${fa?'نظر':'reviews'})`]:[]),...(isProductAvailable(p)?[]:[fa?'❌ فعلاً ناموجود':'❌ Currently unavailable']),'',fa?p.descriptionFa:p.descriptionEn,'','—',`🛡️ ${fa?p.warrantyFa:p.warrantyEn}`,`⏱️ ${fa?'فعال‌سازی تا 24 ساعت بعد از پرداخت؛ رمز لازم نیست.':'Activation within 24h after payment; no password needed.'}`];
 const actionRows=[...(isProductAvailable(p)?[[cb(t(lang).orderBtn,`shop:order:${p.id}`,'success')],[cb(fa?'🛒 افزودن به سبد':'🛒 Add to cart',`cart:add:${p.id}`),cb(isFavorite?(fa?'❤️ در علاقه‌مندی‌ها':'❤️ Favorited'):(fa?'🤍 علاقه‌مندی':'🤍 Favorite'),`fav:toggle:${p.id}`)]]:[[cb(isFavorite?(fa?'❤️ در علاقه‌مندی‌ها':'❤️ Favorited'):(fa?'🤍 علاقه‌مندی':'🤍 Favorite'),`fav:toggle:${p.id}`)]]),
 [cb(fa?'⭐ امتیاز بده (خریداران)':'⭐ Rate (buyers)',`review:pick:${p.id}`)]];
 const kb={inline_keyboard:[...actionRows,navRow(lang,p.subcategory==='tg-ton'?'shop:tgsub:tg-ton':p.subcategory==='tg-stars'?'shop:tgsub:tg-stars':p.subcategory==='tg-premium'?'shop:tgsub:tg-premium':p.category==='aihub'&&p.subcategory?`shop:sub:${p.subcategory}`:`shop:cat:${p.category}`)]};
 const banner=isGramProduct(p)?GRAM_BANNER_URL:p.subcategory==='tg-stars'?STARS_BANNER_URL:p.subcategory==='tg-premium'?PREMIUM_BANNER_URL:p.category==='telegram'?TELEGRAM_BANNER_URL:null;
 return banner?{photo:banner,caption:lines.join('\n').slice(0,1024),reply_markup:kb}:{text:lines.join('\n'),reply_markup:kb};
}
export async function orderConfirmView(p, lang = 'fa') {
  const fa = lang === 'fa', s = t(lang), rates = await getPricingRates().catch(()=>null);
  const text = [s.orderConfirmTitle, '', `🧩 ${fa ? p.nameFa : p.nameEn}`,
    `💰 ${fa ? 'قیمت' : 'Price'}: ${priceLabel(p,rates,lang)}`, '', s.orderConfirmNote].join('\n');
  return { text, reply_markup: { inline_keyboard: [
    [cb(s.orderConfirmBtn, `shop:confirm:${p.id}`, 'success')],
    [cb(s.orderCancelBtn, `shop:product:${p.id}`, 'danger')],
    navRow(lang, `shop:product:${p.id}`),
  ] } };
}
export function orderCreatedView(order, lang = 'fa') {
  const fa = lang === 'fa', s = t(lang);
  const text = [s.orderCreatedTitle, '', `🧾 ${s.orderId}: ${orderLabel(order)}`,
    `⭐ ${fa ? order.nameFa : order.nameEn}`,
    `⭐ ${fa ? 'قیمت نهایی' : 'Final price'}: ${order.priceTon?`${tonText(order.priceTon)} · `:''}$${money(order.priceUsd)}${order.priceToman ? ` · ${money(order.priceToman, 0)} ${fa ? 'تومان' : 'Toman'}` : ''}`,
    `⭐ ${s.orderStatus}: ${s.statusPending}`, '', s.orderPayNote(orderLabel(order))].join('\n');
  return { text, reply_markup: { inline_keyboard: [
    [{ text: s.supportBtn, url: `https://t.me/${SUPPORT_USERNAME}` }],
    navRow(lang, 'purchases'),
  ] } };
}
export function shopView(lang = 'fa', recentProducts = []) {
  const s = t(lang), fa = lang === 'fa';
  const rows = [
    [cb(fa?'🔎 جستجو':'🔎 Search', 'shop:search', 'success'), cb(fa?'🔥 محبوب‌ها':'🔥 Popular', 'shop:popular', 'success')],
  ];
  // Martin (2026-12-27): no Social / Tools / Coming-soon catalog
  // buttons. Their products stay reachable via All products, search,
  // popular, recent and favorites; old buttons in old messages keep
  // working in the handler.
  // Martin (2026-12-27): All products single full-width on top; below it
  // AI right / Telegram left; below that Virtual Numbers full-width.
  // RTL: the second button in a row renders on the right.
  rows.push([cb(fa?'🛍️ همه محصولات':'🛍️ All products', 'shop:all', 'primary')]);
  const groupBtn = (g) => cb(`${g.icon} ${fa ? g.nameFa : g.name}`, `shop:group:${g.id}`, 'primary');
  const byId = Object.fromEntries(SHOP_GROUPS.map((g) => [g.id, g]));
  rows.push([cb(fa?'✈️ تلگرام':'✈️ Telegram', 'shop:cat:telegram', 'primary'), groupBtn(byId.ai)]);
  rows.push([groupBtn(byId.virtualnumbers)]);
  // Last viewed (max 2): one paired side-by-side row, not two full rows.
  const recent = (recentProducts ?? []).slice(0, 2);
  if (recent.length) rows.push(recent.map((p) => cb(`👁 ${fa ? p.nameFa : p.nameEn}`, `shop:product:${p.id}`, 'success')));
  rows.push([cb(fa?'🛒 سبد خرید':'🛒 Cart', 'cart'), cb(fa?'❤️ علاقه‌مندی‌ها':'❤️ Favorites', 'favorites')]);
  rows.push([cb(s.menuBtn, 'menu', 'success')]);
  return { photo: CATALOG_BANNER_URL, caption: '', reply_markup: { inline_keyboard: rows } };
}

export function shopGroupView(group, lang = 'fa') {
  const fa = lang === 'fa', brands = brandsInGroup(group.id), rows = [];
  if (group.id === 'ai') rows.push([cb(fa ? '🔑 کلید API' : '🔑 API KEYS', 'shop:cat:aihub', 'success')]);
  for (let i = 0; i < brands.length; i += 2)
    rows.push(brands.slice(i, i + 2).map((c) => cb(`${c.icon} ${fa ? (FA_CAT[c.id] ?? c.nameFa ?? c.name) : c.name}`, `shop:cat:${c.id}`, 'primary')));
  rows.push(navRow(lang, 'shop'));
  return { text: `${group.icon} ${fa ? group.nameFa : group.name}\n\n${fa ? 'یه برند رو انتخاب کن:' : 'Pick a brand:'}`,
    reply_markup: { inline_keyboard: rows } };
}

// Brands with no products yet (virtual numbers today): the separate
// Coming soon button lands here; each brand opens its notify-me page.
export function shopComingSoonView(lang = 'fa') {
  const fa = lang === 'fa';
  const brands = SHOP_CATEGORIES.filter((c) => c.id !== 'aihub' && !shopProducts(c.id).length);
  const rows = [];
  for (let i = 0; i < brands.length; i += 2)
    rows.push(brands.slice(i, i + 2).map((c) => cb(`${c.icon} ${fa ? (c.nameFa ?? c.name) : c.name}`, `shop:cat:${c.id}`, 'primary')));
  rows.push(navRow(lang, 'shop'));
  return { text: fa ? '⏳ به‌زودی\n\nاین بخش‌ها هنوز باز نشدن؛ روی هرکدوم بزنی می‌تونی فعال کنی که وقتی باز شد خبرت کنیم:' : '⏳ Coming soon\n\nThese sections are not open yet; tap one to get notified when it launches:',
    reply_markup: { inline_keyboard: rows } };
}

export function shopCategoryView(category, lang = 'fa', notified = false, notifyError = false) {
  const s = t(lang);
  const rows = [
    [cb(notified ? s.shopNotifyOff : s.shopNotify, `shop:notify:${category.id}`, notified ? 'danger' : 'success')],
    navRow(lang, 'shop'),
  ];
  const lines = [`${category.icon} ${category.name}`, '', s.shopComingSoon];
  if (notified) lines.push('', s.shopNotified);
  if (notifyError) lines.push('', lang === 'fa' ? '⚠️ ثبت اعلان انجام نشد. دوباره تلاش کن.' : '⚠️ Could not save the notification setting. Try again.');
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: rows } };
}

export function creditView(lang = 'fa') {
  const s = t(lang);
  return { text: [s.creditTitle, '', s.creditBody].join('\n'), reply_markup: backMenu(lang, 'profile') };
}

// Bottom reply keyboard is disabled for now. Returning ReplyKeyboardRemove
// clears the persistent keyboard already shown on users' phones; the old
// labels below stay mapped so taps sent before removal still route.
export function replyKeyboard() {
  return { remove_keyboard: true };
}

export const REPLY_ACTIONS = Object.fromEntries(
  Object.values(STRINGS).flatMap((s) => [
    [s.catalog, 'shop'], [s.shop, 'shop'], [s.addFunds, 'addfunds'],
    [s.credit, 'addfunds'], [s.purchases, 'purchases'], [s.pPurchases, 'purchases'],
    [s.profile, 'profile'], [s.info, 'info'], [s.invite, 'invite'], [s.pInvite, 'invite'],
    [s.channels, 'channels'], [s.support, 'support'], [s.help, 'help'],
    [s.settings, 'settings'], [s.menuBtn, 'menu'],
  ]).concat([
    // Labels from the previous reply keyboard still on users' phones.
    ['👤 پروفایل من', 'profile'], ['🆘 تماس با پشتیبانی', 'support'],
    ['👤 My profile', 'profile'], ['🆘 Contact support', 'support'],
  ]),
);

// ---- Order invoice (پیش‌فاکتور) with payment methods ----
export const PAYMENT_METHODS = [
  { id:'card', fa:'💳 کارت‌به‌کارت', en:'💳 Card to card', style:'primary' },
  { id:'wallet', fa:'👛 خرید با کیف پول', en:'👛 Pay with wallet', style:'success' },
  { id:'stars', fa:'⭐ استارز تلگرام', en:'⭐ Telegram Stars', style:'primary' },
  { id:'usdt', fa:'🟢 تتر روی TON (USDT)', en:'🟢 Tether on TON (USDT)', style:'primary' },
  { id:'ton', fa:'🔵 تون (TON)', en:'🔵 Toncoin (TON)', style:'primary' },
];
// Telegram Stars: approx 1 star = $0.013.
export const STAR_USD = 0.013;
export const starsForUsd = (usd) => Math.max(1, Math.ceil(usd / STAR_USD));
export const starsApprox = starsForUsd;
const durationOf = (p, fa) => { const m = p.durationMonths ?? durationMonthsOf(p.nameEn ?? '');
  return m >= 12 ? (fa?'یک سال':'1 year') : m === 6 ? (fa?'شش ماه':'6 months') : m === 3 ? (fa?'سه ماه':'3 months') : (fa?'یک ماه':'1 month'); };
export async function invoiceView(p, lang='fa', discount=0, walletBalance=0){
  const fa=lang==='fa';
  if (!isProductAvailable(p)) return {text:fa?'❌ این محصول فعلاً ناموجود و قابل سفارش نیست.':'❌ This product is currently unavailable.',reply_markup:{inline_keyboard:[navRow(lang,`shop:product:${p.id}`)]}};
  const rates=await getPricingRates().catch(()=>null);
  const finalUsd=finalPriceUsd(p,rates?.tonUsd);
  const usd=finalUsd==null?null:Math.round(finalUsd*(1-discount/100)*100)/100;
  const toman=priceTomanFor(p,rates,discount);
  const ton=isTelegramProduct(p)&&!isGramProduct(p)?finalPriceTon(p,rates?.tonUsd,discount):null;
  const lines=[fa?'🧾 پیش‌فاکتور سفارش':'🧾 Order invoice','━━━━━━━━━━━━━━━','',
    `📦 ${fa?'پلن انتخابی':'Selected plan'}: ${fa?p.nameFa:p.nameEn}`,
    `⏳ ${p.apiInputPer1M!=null?(fa?'نوع اعتبار':'Credit type'):(p.subcategory==='tg-stars'||isGramProduct(p))?(fa?'تعداد':'Amount'):(fa?'مدت اعتبار':'Duration')}: ${p.apiInputPer1M!=null?(fa?'اعتبار API؛ مصرف بر اساس توکن ورودی و خروجی':'API credit; usage priced per input/output token'):p.subcategory==='tg-stars'?`${p.starsAmount} ${fa?'استارز':'Stars'}`:isGramProduct(p)?`${p.tonAmount} ${fa?'عدد گرام(تون)':'Gram (TON)'}`:durationOf(p,fa)}`,
    `💵 ${fa?'مبلغ قابل پرداخت':'Amount due'}: ${p.subcategory==='tg-premium'?(toman?`${money(toman,0)} ${fa?'تومان':'Toman'}`:(fa?'نرخ در دسترس نیست':'Rate unavailable')):`${ton?`${tonText(ton)} · `:''}${toman?`${money(toman,0)} ${fa?'تومان':'Toman'} · `:''}${usd?`$${money(usd)}`:''}`}`,
    ...(discount?[`🏷️ ${fa?'تخفیف اعمال شد':'Discount applied'}: ${discount}٪`]:[]),
    `👛 ${fa?'موجودی کیف پول شما':'Your wallet balance'}: ${balText(walletBalance, lang)}`,'',
    fa?'👇 روش پرداخت رو انتخاب کن:':'👇 Choose a payment method:'];
  const rows=PAYMENT_METHODS.filter(m=>(!isGramProduct(p)||!['ton','stars'].includes(m.id))).map(m=>{
    let label=fa?m.fa:m.en;
    const usdLabel=usd??(toman&&rates?.usdToman?toman/rates.usdToman:null); // fixed-Toman converts at live rate
    if(m.id==='stars'&&usdLabel) label+=` (${starsApprox(usdLabel)} ⭐)`;
    if(m.id==='usdt'&&usdLabel) label+=`: $${money(usdLabel)}`; if(m.id==='ton'&&(ton||(toman&&rates?.tonToman))) label+=`: ${tonText(ton??toman/rates.tonToman)}`;
    const enough = m.id==='wallet' && toman && walletBalance != null && walletBalance >= toman;
    if(m.id==='wallet' && !enough) label=walletBalance==null?(fa?'👛 موجودی کیف پول قابل خواندن نیست':'👛 Wallet balance unreadable'):(fa?`👛 موجودی کیف پول ناکافی است (${money(walletBalance,0)} تومان)`:`👛 Wallet balance insufficient (${money(walletBalance,0)})`);
    return [cb(label,`shop:pay:${m.id}:${p.id}`,m.id==='wallet'?(enough?'success':'danger'):m.style)];
  });
  rows.push([cb(fa?'🎁 ثبت کد تخفیف':'🎁 Enter discount code',`shop:promo:${p.id}`,'primary')]);
  rows.push(navRow(lang,`shop:product:${p.id}`));
  return {text:lines.join('\n'),reply_markup:{inline_keyboard:rows}};
}
export const supportRows=(lang='fa')=>{const fa=lang==='fa';return [
 [cb(fa?'🤖 پیام به پشتیبانی ربات':'🤖 Message bot support','ticket:new','success')],
 [{text:fa?'💬 پیام به اکانت پشتیبانی':'💬 Message support account',url:`https://t.me/${SUPPORT_USERNAME}`}],
 [{text:fa?'👥 پرسش در گروه':'👥 Ask in the group',url:'https://t.me/pgapy'}]];};
export function telegramTargetPromptView(p,lang='fa',method=null,ownUsername=null){const fa=lang==='fa',gram=isGramProduct(p);const own=/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(String(ownUsername??'').replace(/^@/,''))?String(ownUsername).replace(/^@/,''):null;return{text:[
 gram?(fa?'💎 آیدی اکانت مورد نظر یا آدرس کیف پول مورد نظر را وارد کنید':'💎 Enter the target account username or wallet address'):fa?'✈️ آیدی اکانت موردنظر رو وارد کن':'✈️ Enter the target account username','',
 `📦 ${fa?p.nameFa:p.nameEn}`,'',
 gram?(fa?'مثال: @username یا آدرس کیف پول TON':'Example: @username or a TON wallet address'):fa?'مثال: @username':'Example: @username',
 ...(method?[fa?'یا اگه برای اکانت خودت می‌خری، دکمه زیر رو بزن تا یوزرنیمت خودکار برداشته بشه.':'Or tap the button below to use your own username automatically.']:[]),'',
 fa?'⚠️ آیدی رو دقیق بررسی کن؛ فعال‌سازی برای همین اکانت انجام می‌شه و اگه اشتباه بدی یا بعداً تغییرش بدی، ممکنه قابل برگشت نباشه.':'⚠️ Check it carefully; activation is for this account and a wrong/changed username may not be reversible.'].join('\n'),
 reply_markup:{inline_keyboard:[
  ...(method?[[cb(fa?`✅ برای همین اکانت ${gram?'ارسال':'فعال'} کن${own?` (@${own})`:''}`:`✅ ${gram?'Send to':'Activate for'} this account${own?` (@${own})`:''}`,`shop:tgself:${method}:${p.id}`,'success')]]:[]),
  navRow(lang,`shop:order:${p.id}`)]}};}
export function paymentSuccessView(order,lang='fa'){const fa=lang==='fa';return{text:[
 fa?'✅ پرداخت با موفقیت انجام شد!':'✅ Payment successful!','',
 `🧾 ${fa?'شماره سفارش':'Order ID'}: ${orderLabel(order)}`,
 `📦 ${fa?order.nameFa:order.nameEn}`,
 ...(order.targetWallet?[`👛 ${fa?'کیف پول مقصد':'Target wallet'}: ${order.targetWallet}`]:order.targetUsername?[`👤 ${fa?'اکانت مقصد':'Target account'}: @${order.targetUsername}`]:[]),
 ...(order.priceToman?[`💵 ${fa?'مبلغ':'Amount'}: ${money(order.priceToman,0)} ${fa?'تومان':'Toman'}`]:[]),'',
 fa?'سفارشت ثبت شد و فعال‌سازی شروع می‌شود. برای پیگیری از یکی از راه‌های پشتیبانی زیر پیام بده:':'Your order is confirmed and activation will start. Contact support below to follow up:'].join('\n'),
 reply_markup:{inline_keyboard:[...supportRows(lang),navRow(lang,'purchases')]}};}
export function promoPromptView(p, lang='fa'){
  const fa=lang==='fa';
  return {text:fa?'🎁 کد تخفیف رو بفرست:':'🎁 Send your discount code:',
    reply_markup:{inline_keyboard:[navRow(lang,`shop:order:${p.id}`)]}};
}
export function paymentInstructionsView(order, method, lang='fa'){
  const fa=lang==='fa', s=t(lang);
  const m=PAYMENT_METHODS.find(x=>x.id===method);
  const extra = method==='wallet' && order.status==='paid'
    ? (fa?'✅ از موجودی کیف پولت پرداخت شد و سفارش ثبت شد. فعال‌سازی شروع می‌شود.':'✅ Paid from your wallet balance. Activation will start.')
    : method==='wallet'
    ? (fa?'موجودی کیف پولت کافی نیست؛ اول از «افزایش اعتبار» شارژ کن یا یه روش دیگه انتخاب کن.':'Your wallet balance is insufficient; top up first or pick another method.')
    : (fa?`برای تکمیل پرداخت با «${m?m.fa:method}»، شماره سفارش رو به پشتیبانی @${SUPPORT_USERNAME} بفرست تا اطلاعات پرداخت رو بگیری.\nرمز عبور یا اطلاعات ورود اکانتت رو اینجا نفرست.`
         :`To complete payment via ${m?m.en:method}, send your order ID to support @${SUPPORT_USERNAME} for payment details.\nDo not send your account password or login details here.`);
  const text=[s.orderCreatedTitle,'',`🧾 ${s.orderId}: ${orderLabel(order)}`,
    `⭐ ${fa?order.nameFa:order.nameEn}`,
    `⭐ ${fa?'مبلغ قابل پرداخت':'Amount due'}: ${order.priceToman?`${money(order.priceToman,0)} ${fa?'تومان':'Toman'} · `:''}$${money(order.priceUsd)}`,
    ...(method==='stars'?[`⭐ ${fa?'استارز تقریبی':'Approx. Stars'}: ${starsApprox(order.priceUsd)} ⭐`]:[]),
    `⭐ ${s.orderStatus}: ${order.status==='paid'?s.statusPaid:s.statusPending}`,'',extra].join('\n');
  const dead=order.status!=='paid'&&(order.status==='cancelled'||order.status==='expired'||(order.expiresAt&&order.expiresAt<Date.now()));
  return {text,reply_markup:{inline_keyboard:[
    ...(dead&&order.productId&&!/^crypto-/.test(order.productId)?[[cb(fa?'🛍 خرید دوباره':'🛍 Buy again',`shop:order:${order.productId}`,'success')]]:[]),
    ...(!dead?cancelOrderRow(order,lang):[]),
    [{text:s.supportBtn,url:`https://t.me/${SUPPORT_USERNAME}`}],
    navRow(lang,'purchases'),
  ]}};
}


// Pending orders can be cancelled by the customer from every payment
// screen and from tracking (Martin, 2026-12-26). Paid orders never get
// a cancel button here: money moved, so only admin deactivate/refund.
const cancelOrderRow = (order, lang = 'fa') => order?.status === 'pending_payment'
  && !(order.expiresAt && order.expiresAt < Date.now())
  ? [[cb(lang === 'fa' ? '❌ لغو سفارش' : '❌ Cancel order', `order:cancel:${order.id}`, 'danger')]] : [];

// ---- CardGozar card-to-card invoice / polling status ----
// No URL global in the serverless sandbox; reuse the regex parser.
const allowedPayUrl=(u)=>isAllowedCardGozarUrl(u);
const manualLines=(rec,amountToman,fa)=>{
  const m=manualCardFallback(rec,amountToman); if(!m) return {lines:[],rows:[]};
  const claimed=rec.manualPaymentClaimedAt;
  return {lines:['',fa?'⚠️ درگاه موقتاً در دسترس نیست؛ مستقیم کارت‌به‌کارت کن:':'⚠️ Gateway unavailable; pay directly by card:',
    `🏦 ${m.bank}`,`👤 ${fa?'به نام':'Holder'}: ${m.holder}`,
    `💳 ${fa?'شماره کارت':'Card number'}:`,m.cardNumber,
    `💵 ${fa?'مبلغ دقیق انتقال':'Exact amount'}: ${money(m.amountRials,0)} ${fa?'ریال':'rials'} (${fa?'کد یکتا':'unique code'}: ${m.code})`,
    fa?'مبلغ رو عیناً تا آخرین رقم واریز کن تا سفارشت از روی کد یکتا شناخته بشه. بعد دکمه «پرداخت کردم» رو بزن.':'Transfer the exact amount, then tap I paid.',
    ...(claimed?[fa?'✅ پرداختت ثبت شد؛ توسط ادمین بررسی می‌شه و سفارش به‌زودی انجام می‌شه.':'✅ Payment reported; admin will review it soon.']:[])],
  rows:[[{text:fa?'📋 کپی شماره کارت':'📋 Copy card number',copy_text:{text:m.cardNumber}}],
    [{text:fa?'📋 کپی مبلغ دقیق (ریال)':'📋 Copy exact amount',copy_text:{text:String(m.amountRials)}}],
    ...(claimed?[]:[[cb(fa?'✅ پرداخت کردم':'✅ I paid',`card:manual:${rec._kind||'order'}:${rec.id}`,'success')]])]};
};
export function cardGozarOrderView(order, lang='fa', note=null){
  order={...order,cardgozarPaymentUrl:normalizeCardGozarPaymentUrl(order?.cardgozarPaymentUrl,order?.cardgozarInvoiceId)};
  const fa=lang==='fa', s=t(lang);
  const paid=order?.status==='paid';
  const dead=!paid&&(order?.status==='cancelled'||order?.status==='expired'||(order?.expiresAt&&order.expiresAt<Date.now()));
  const text=[fa?'💳 پرداخت کارت‌به‌کارت':'💳 Card-to-card payment','━━━━━━━━━━━━━━━','',
    `🧾 ${s.orderId}: ${orderLabel(order)}`,
    `⭐ ${fa?order.nameFa:order.nameEn}`,
    ...(order.targetWallet?[`👛 ${fa?'کیف پول مقصد':'Target wallet'}: ${order.targetWallet}`]:order.targetUsername?[`👤 ${fa?'اکانت مقصد':'Target account'}: @${order.targetUsername}`]:[]),
    `💵 ${fa?'مبلغ قابل پرداخت':'Amount due'}: ${money(order.priceToman,0)} ${fa?'تومان':'Toman'}`,
    `⭐ ${s.orderStatus}: ${paid?s.statusPaid:s.statusPending}`,'',
    ...(note?[note,'']:[]),
    paid
      ? (fa?'✅ پرداخت با موفقیت انجام شد! سفارشت ثبت شد و فعال‌سازی شروع می‌شود. برای پیگیری از پشتیبانی زیر پیام بده:':'✅ Payment successful! Your order is confirmed and activation will start. Contact support below:')
      : allowedPayUrl(order.cardgozarPaymentUrl)
      ? (fa?'👇 روی دکمه پرداخت بزن، کارت‌به‌کارت رو کامل کن و بعد برگرد همین‌جا «بررسی پرداخت» رو بزن.':'👇 Tap pay, complete the card transfer, then return here and tap Check payment.')
      : (fa?'⚠️ لینک پرداخت ساخته نشد.':'⚠️ The payment link could not be created.'),
    ...(!paid&&!dead&&!allowedPayUrl(order.cardgozarPaymentUrl)&&order.cardgozarError?manualLines({...order,_kind:'order'},order.priceToman,fa).lines:[])].join('\n');
  return {text,reply_markup:{inline_keyboard:[
    ...(!paid&&!dead&&!allowedPayUrl(order.cardgozarPaymentUrl)&&order.cardgozarError?manualLines({...order,_kind:'order'},order.priceToman,fa).rows:[]),
    ...(dead&&order.productId&&!/^crypto-/.test(order.productId)?[[cb(fa?'🛍 خرید دوباره':'🛍 Buy again',`shop:order:${order.productId}`,'success')]]:[]),
    ...(!dead && !paid && allowedPayUrl(order.cardgozarPaymentUrl)?[[{text:fa?'💳 پرداخت کارت‌به‌کارت':'💳 Pay by card',url:order.cardgozarPaymentUrl,style:'success'}]]:[]),
    ...(!dead && !paid && allowedPayUrl(order.cardgozarPaymentUrl)?[[cb(fa?'🔄 بررسی پرداخت':'🔄 Check payment',`card:check:order:${order.id}`,'primary')]]:[]),
    ...(!dead && !paid && order.paymentMethod==='ton'?[[cb(fa?'🔵 پرداخت و بررسی TON':'🔵 Pay & check TON',`ton:check:order:${order.id}`,'primary')]]:[]),
    ...(!dead && !paid && order.paymentMethod==='usdt'?[[cb(fa?'🟢 پرداخت و بررسی تتر':'🟢 Pay & check USDT',`usdt:check:order:${order.id}`,'primary')]]:[]),
    ...(!dead && !paid && !allowedPayUrl(order.cardgozarPaymentUrl)?[[cb(fa?'🔄 ساخت لینک پرداخت':'🔄 Create payment link',`card:create:order:${order.id}`,'success')]]:[]),
    ...(!dead&&!paid?cancelOrderRow(order,lang):[]),
    ...(paid?supportRows(lang):[[{text:s.supportBtn,url:`https://t.me/${SUPPORT_USERNAME}`}]]),
    navRow(lang,'purchases'),
  ]}};
}
export function cardGozarTopupView(topup, lang='fa', balance=null, note=null){
  topup={...topup,cardgozarPaymentUrl:normalizeCardGozarPaymentUrl(topup?.cardgozarPaymentUrl,topup?.cardgozarInvoiceId)};
  const fa=lang==='fa', s=t(lang);
  const paid=topup?.status==='paid';
  const text=[fa?'💳 شارژ با کارت‌به‌کارت':'💳 Top up by card','━━━━━━━━━━━━━━━','',
    `🧾 ${fa?'شماره شارژ':'Top-up ID'}: ${topup.id}`,
    `💵 ${fa?'مبلغ شارژ':'Top-up amount'}: ${money(topup.amountToman,0)} ${fa?'تومان':'Toman'}`,
    `⭐ ${s.orderStatus}: ${paid?s.statusPaid:s.statusPending}`,
    ...(balance!==null?[`👛 ${fa?'موجودی کیف پول':'Wallet balance'}: ${balText(balance,lang)}`]:[]),'',
    ...(note?[note,'']:[]),
    paid
      ? (fa?'✅ پرداخت تأیید و کیف پول شارژ شد.':'✅ Payment verified and wallet credited.')
      : allowedPayUrl(topup.cardgozarPaymentUrl)
      ? (fa?'👇 روی دکمه پرداخت بزن، کارت‌به‌کارت رو کامل کن و بعد برگرد همین‌جا «بررسی پرداخت» رو بزن.':'👇 Tap pay, complete the card transfer, then return here and tap Check payment.')
      : (fa?'⚠️ لینک پرداخت ساخته نشد.':'⚠️ The payment link could not be created.'),
    ...(!paid&&!allowedPayUrl(topup.cardgozarPaymentUrl)&&topup.cardgozarError?manualLines({...topup,_kind:'topup'},topup.amountToman,fa).lines:[])].join('\n');
  return {text,reply_markup:{inline_keyboard:[
    ...(!paid&&!allowedPayUrl(topup.cardgozarPaymentUrl)&&topup.cardgozarError?manualLines({...topup,_kind:'topup'},topup.amountToman,fa).rows:[]),
    ...(!paid && allowedPayUrl(topup.cardgozarPaymentUrl)?[[{text:fa?'💳 پرداخت کارت‌به‌کارت':'💳 Pay by card',url:topup.cardgozarPaymentUrl,style:'success'}]]:[]),
    ...(!paid && allowedPayUrl(topup.cardgozarPaymentUrl)?[[cb(fa?'🔄 بررسی پرداخت':'🔄 Check payment',`card:check:topup:${topup.id}`,'primary')]]:[]),
    ...(!paid && topup.paymentMethod==='ton'?[[cb(fa?'🔵 پرداخت و بررسی TON':'🔵 Pay & check TON',`ton:check:topup:${topup.id}`,'primary')]]:[]),
    ...(!paid && topup.paymentMethod==='usdt'?[[cb(fa?'🟢 پرداخت و بررسی تتر':'🟢 Pay & check USDT',`usdt:check:topup:${topup.id}`,'primary')]]:[]),
    ...(!paid && !allowedPayUrl(topup.cardgozarPaymentUrl)?[[cb(fa?'🔄 ساخت لینک پرداخت':'🔄 Create payment link',`card:create:topup:${topup.id}`,'success')]]:[]),
    [{text:s.supportBtn,url:`https://t.me/${SUPPORT_USERNAME}`}],
    navRow(lang,'topups'),
  ]}};
}


// ---- Direct TON payment (address + exact amount + comment = record id) ----
const tonLines=(record,fa)=>[
  `💎 ${fa?'مبلغ دقیق':'Exact amount'}: ${formatTonNano(record.tonAmountNano) ?? record.tonAmount ?? '—'} TON`,
  `👛 ${fa?'آدرس ولت (شبکه TON)':'Wallet address (TON network)'}:`,
  record.tonPaymentAddress ?? TON_PAYMENT_ADDRESS,
  `💬 ${fa?'کامنت انتقال (حتماً همین)':'Transfer comment (exactly this)'}: ${record.tonComment ?? record.id}`,
];
export function tonOrderView(order, lang='fa', note=null){
  const fa=lang==='fa', s=t(lang);
  const paid=order?.status==='paid';
  const dead=!paid&&(order?.status==='cancelled'||order?.status==='expired'||(order?.expiresAt&&order.expiresAt<Date.now()));
  const url=tonPaymentUrl(order);
  const text=[fa?'🔵 پرداخت با تون (TON)':'🔵 Pay with TON','━━━━━━━━━━━━━━━','',
    `🧾 ${s.orderId}: ${orderLabel(order)}`,
    `⭐ ${fa?order.nameFa:order.nameEn}`,
    ...(order.targetWallet?[`👛 ${fa?'کیف پول مقصد':'Target wallet'}: ${order.targetWallet}`]:order.targetUsername?[`👤 ${fa?'اکانت مقصد':'Target account'}: @${order.targetUsername}`]:[]),
    ...tonLines(order,fa),
    `⭐ ${s.orderStatus}: ${paid?s.statusPaid:s.statusPending}`,'',
    ...(note?[note,'']:[]),
    paid
      ? (fa?'✅ پرداخت با موفقیت انجام شد! سفارشت ثبت شد و فعال‌سازی شروع می‌شود. برای پیگیری از پشتیبانی زیر پیام بده:':'✅ Payment successful! Your order is confirmed and activation will start. Contact support below:')
      : url
      ? (fa?'👇 روی دکمه پرداخت بزن تا ولتت با مبلغ و کامنت آماده باز بشه، انتقال رو کامل کن و بعد برگرد همین‌جا «بررسی پرداخت» رو بزن. کامنت رو حذف یا عوض نکن؛ بدون کامنت پرداختت خودکار پیدا نمی‌شه.':'👇 Tap pay to open your wallet with amount and comment prefilled, complete the transfer, then return here and tap Check payment. Do not change the comment.')
      : (fa?'⚠️ نرخ تون الان در دسترس نیست؛ چند ثانیه بعد «بررسی پرداخت» رو بزن تا مبلغ دقیق ساخته بشه.':'⚠️ TON rate unavailable right now; tap Check payment shortly to build the exact amount.')].join('\n');
  return {text,reply_markup:{inline_keyboard:[
    ...(dead&&order.productId&&!/^crypto-/.test(order.productId)?[[cb(fa?'🛍 خرید دوباره':'🛍 Buy again',`shop:order:${order.productId}`,'success')]]:[]),
    ...(!dead&&!paid&&url?[[{text:fa?'🔵 پرداخت با ولت TON':'🔵 Pay with TON wallet',url,style:'success'}]]:[]),
    ...(!dead&&!paid?[[cb(fa?'🔄 بررسی پرداخت':'🔄 Check payment',`ton:check:order:${order.id}`,'primary')]]:[]),
    ...(!dead&&!paid?cancelOrderRow(order,lang):[]),
    ...(paid?supportRows(lang):[[{text:s.supportBtn,url:`https://t.me/${SUPPORT_USERNAME}`}]]),
    navRow(lang,'purchases'),
  ]}};
}
export function tonTopupView(topup, lang='fa', balance=null, note=null){
  const fa=lang==='fa', s=t(lang);
  const paid=topup?.status==='paid';
  const url=tonPaymentUrl(topup);
  const text=[fa?'🔵 شارژ با تون (TON)':'🔵 Top up with TON','━━━━━━━━━━━━━━━','',
    `🧾 ${fa?'شماره شارژ':'Top-up ID'}: ${topup.id}`,
    `💵 ${fa?'مبلغ شارژ':'Top-up amount'}: ${money(topup.amountToman,0)} ${fa?'تومان':'Toman'}`,
    ...tonLines(topup,fa),
    `⭐ ${s.orderStatus}: ${paid?s.statusPaid:s.statusPending}`,
    ...(balance!==null?[`👛 ${fa?'موجودی کیف پول':'Wallet balance'}: ${balText(balance,lang)}`]:[]),'',
    ...(note?[note,'']:[]),
    paid
      ? (fa?'✅ پرداخت تأیید و کیف پول شارژ شد.':'✅ Payment verified and wallet credited.')
      : url
      ? (fa?'👇 روی دکمه پرداخت بزن تا ولتت با مبلغ و کامنت آماده باز بشه، انتقال رو کامل کن و بعد برگرد همین‌جا «بررسی پرداخت» رو بزن. کامنت رو حذف یا عوض نکن.':'👇 Tap pay to open your wallet prefilled, complete the transfer, then return and tap Check payment. Do not change the comment.')
      : (fa?'⚠️ نرخ تون الان در دسترس نیست؛ چند ثانیه بعد «بررسی پرداخت» رو بزن.':'⚠️ TON rate unavailable; tap Check payment shortly.')].join('\n');
  return {text,reply_markup:{inline_keyboard:[
    ...(!paid&&url?[[{text:fa?'🔵 پرداخت با ولت TON':'🔵 Pay with TON wallet',url,style:'success'}]]:[]),
    ...(!paid?[[cb(fa?'🔄 بررسی پرداخت':'🔄 Check payment',`ton:check:topup:${topup.id}`,'primary')]]:[]),
    [{text:s.supportBtn,url:`https://t.me/${SUPPORT_USERNAME}`}],
    navRow(lang,'topups'),
  ]}};
}

// ---- USDT on TON payment (same wallet, jetton, comment = record id) ----
const usdtLines=(record,fa)=>[
  `🟢 ${fa?'مبلغ دقیق':'Exact amount'}: ${formatUsdtMicro(record.usdtAmountMicro) ?? record.usdtAmount ?? '—'} USDT`,
  `👛 ${fa?'آدرس ولت (فقط شبکه TON)':'Wallet address (TON network only)'}:`,
  record.usdtPaymentAddress ?? TON_PAYMENT_ADDRESS,
  `💬 ${fa?'کامنت انتقال (حتماً همین)':'Transfer comment (exactly this)'}: ${record.usdtComment ?? record.id}`,
  fa?'⚠️ فقط تتر روی شبکه TON بفرست؛ تتر روی TRC20 یا BEP20 قبول نیست و برنمی‌گرده.':'⚠️ Send USDT on the TON network only; USDT on TRC20/BEP20 is not accepted and cannot be returned.',
];
export function usdtOrderView(order, lang='fa', note=null){
  const fa=lang==='fa', s=t(lang);
  const paid=order?.status==='paid';
  const dead=!paid&&(order?.status==='cancelled'||order?.status==='expired'||(order?.expiresAt&&order.expiresAt<Date.now()));
  const url=usdtPaymentUrl(order);
  const text=[fa?'🟢 پرداخت با تتر روی TON':'🟢 Pay with USDT on TON','━━━━━━━━━━━━━━━','',
    `🧾 ${s.orderId}: ${orderLabel(order)}`,
    `⭐ ${fa?order.nameFa:order.nameEn}`,
    ...(order.targetWallet?[`👛 ${fa?'کیف پول مقصد':'Target wallet'}: ${order.targetWallet}`]:order.targetUsername?[`👤 ${fa?'اکانت مقصد':'Target account'}: @${order.targetUsername}`]:[]),
    ...usdtLines(order,fa),
    `⭐ ${s.orderStatus}: ${paid?s.statusPaid:s.statusPending}`,'',
    ...(note?[note,'']:[]),
    paid
      ? (fa?'✅ پرداخت با موفقیت انجام شد! سفارشت ثبت شد و فعال‌سازی شروع می‌شود. برای پیگیری از پشتیبانی زیر پیام بده:':'✅ Payment successful! Your order is confirmed and activation will start. Contact support below:')
      : url
      ? (fa?'👇 روی دکمه پرداخت بزن تا ولتت با مبلغ و کامنت آماده باز بشه، انتقال رو کامل کن و بعد برگرد همین‌جا «بررسی پرداخت» رو بزن. کامنت رو حذف یا عوض نکن؛ بدون کامنت پرداختت خودکار پیدا نمی‌شه.':'👇 Tap pay to open your wallet with amount and comment prefilled, complete the transfer, then return here and tap Check payment. Do not change the comment.')
      : (fa?'⚠️ نرخ دلار الان در دسترس نیست؛ چند ثانیه بعد «بررسی پرداخت» رو بزن تا مبلغ دقیق ساخته بشه.':'⚠️ USD rate unavailable right now; tap Check payment shortly to build the exact amount.')].join('\n');
  return {text,reply_markup:{inline_keyboard:[
    ...(dead&&order.productId&&!/^crypto-/.test(order.productId)?[[cb(fa?'🛍 خرید دوباره':'🛍 Buy again',`shop:order:${order.productId}`,'success')]]:[]),
    ...(!dead&&!paid&&url?[[{text:fa?'🟢 پرداخت با ولت TON':'🟢 Pay with TON wallet',url,style:'success'}]]:[]),
    ...(!dead&&!paid?[[cb(fa?'🔄 بررسی پرداخت':'🔄 Check payment',`usdt:check:order:${order.id}`,'primary')]]:[]),
    ...(!dead&&!paid?cancelOrderRow(order,lang):[]),
    ...(paid?supportRows(lang):[[{text:s.supportBtn,url:`https://t.me/${SUPPORT_USERNAME}`}]]),
    navRow(lang,'purchases'),
  ]}};
}
export function usdtTopupView(topup, lang='fa', balance=null, note=null){
  const fa=lang==='fa', s=t(lang);
  const paid=topup?.status==='paid';
  const url=usdtPaymentUrl(topup);
  const text=[fa?'🟢 شارژ با تتر روی TON':'🟢 Top up with USDT on TON','━━━━━━━━━━━━━━━','',
    `🧾 ${fa?'شماره شارژ':'Top-up ID'}: ${topup.id}`,
    `💵 ${fa?'مبلغ شارژ':'Top-up amount'}: ${money(topup.amountToman,0)} ${fa?'تومان':'Toman'}`,
    ...usdtLines(topup,fa),
    `⭐ ${s.orderStatus}: ${paid?s.statusPaid:s.statusPending}`,
    ...(balance!==null?[`👛 ${fa?'موجودی کیف پول':'Wallet balance'}: ${balText(balance,lang)}`]:[]),'',
    ...(note?[note,'']:[]),
    paid
      ? (fa?'✅ پرداخت تأیید و کیف پول شارژ شد.':'✅ Payment verified and wallet credited.')
      : url
      ? (fa?'👇 روی دکمه پرداخت بزن تا ولتت با مبلغ و کامنت آماده باز بشه، انتقال رو کامل کن و بعد برگرد همین‌جا «بررسی پرداخت» رو بزن. کامنت رو حذف یا عوض نکن.':'👇 Tap pay to open your wallet prefilled, complete the transfer, then return and tap Check payment. Do not change the comment.')
      : (fa?'⚠️ نرخ دلار الان در دسترس نیست؛ چند ثانیه بعد «بررسی پرداخت» رو بزن.':'⚠️ USD rate unavailable; tap Check payment shortly.')].join('\n');
  return {text,reply_markup:{inline_keyboard:[
    ...(!paid&&url?[[{text:fa?'🟢 پرداخت با ولت TON':'🟢 Pay with TON wallet',url,style:'success'}]]:[]),
    ...(!paid?[[cb(fa?'🔄 بررسی پرداخت':'🔄 Check payment',`usdt:check:topup:${topup.id}`,'primary')]]:[]),
    [{text:s.supportBtn,url:`https://t.me/${SUPPORT_USERNAME}`}],
    navRow(lang,'topups'),
  ]}};
}

// ---- Telegram Stars invoice screen (like the reference bot) ----
export function starsInvoiceView(order, lang='fa'){
  const fa=lang==='fa', stars=order.stars ?? starsForUsd(order.priceUsd);
  const text=[fa?'🧾 فاکتور پرداخت با استارز تلگرام (Telegram Stars)':'🧾 Telegram Stars payment invoice',
    '━━━━━━━━━━━━━━━','',
    `📦 ${fa?'پلن':'Plan'}: ${fa?order.nameFa:order.nameEn}`,
    `🧾 ${fa?'شماره سفارش':'Order ID'}: ${orderLabel(order)}`,
    `⭐ ${fa?'تعداد استارز':'Stars'}: ${stars} Stars`,'',
    fa?'💡 بلافاصله پس از پرداخت استارز در تلگرام، سفارش ثبت و فعال‌سازی شروع می‌شود.':'💡 Right after you pay with Stars in Telegram, your order is confirmed and activation starts.','',
    fa?'👇 برای پرداخت روی دکمه زیر کلیک کنید:':'👇 Tap the button below to pay:'].join('\n');
  return {text,reply_markup:{inline_keyboard:[
    [cb(fa?`⭐ پرداخت ${stars} Stars`:`⭐ Pay ${stars} Stars`,`shop:stars:pay:${order.id}`,'success')],
    [cb(fa?'🔄 استعلام وضعیت پرداخت':'🔄 Check payment status',`shop:stars:status:${order.id}`,'primary')],
    [cb(fa?'❌ لغو سفارش':'❌ Cancel order',`shop:stars:cancel:${order.id}`,'danger')],
    navRow(lang,'purchases'),
  ]}};
}
export function starsStatusView(order, lang='fa'){
  const fa=lang==='fa', s=t(lang);
  const status = !order ? (fa?'سفارش پیدا نشد.':'Order not found.')
    : order.status==='paid' ? s.statusPaid
    : order.status==='cancelled' ? s.statusCancelled : order.status==='expired' ? s.statusExpired : s.statusPending;
  const text=[fa?'⭐ وضعیت پرداخت استارز':'⭐ Stars payment status','',
    ...(order?[`🧾 ${s.orderId}: ${orderLabel(order)}`,`⭐ ${fa?order.nameFa:order.nameEn}`,...(order.targetUsername?[`👤 ${fa?'اکانت مقصد':'Target account'}: @${order.targetUsername}`]:[])]:[]),
    `⭐ ${s.orderStatus}: ${status}`].join('\n');
  const dead=order&&order.status!=='paid'&&(order.status==='cancelled'||order.status==='expired'||(order.expiresAt&&order.expiresAt<Date.now()));
  return {text,reply_markup:{inline_keyboard:[
    ...(dead&&order.productId&&!/^crypto-/.test(order.productId)?[[cb(fa?'🛍 خرید دوباره':'🛍 Buy again',`shop:order:${order.productId}`,'success')]]:[]),
    ...(order?.status==='paid'?supportRows(lang):[]),
    navRow(lang,'purchases'),
  ]}};
}

// ---- Batch: search / popular / tracking / FAQ / cart / watchlist / ledger / admin ----
export const statusLabel = (status, lang = 'fa') => {
  const s = t(lang);
  return { pending_payment: s.statusPending, paid: s.statusPaid, processing: s.statusProcessing,
    fulfilled: s.statusFulfilled, failed: s.statusFailed, cancelled: s.statusCancelled,
    refunded: s.statusRefunded, expired: s.statusExpired, deactivated: s.statusDeactivated }[status] ?? status;
};
export const activationLabel = (status, lang = 'fa') => {
  const fa = lang === 'fa';
  return { not_started: fa ? 'شروع نشده' : 'Not started', activating: fa ? 'در حال فعال‌سازی' : 'Activating',
    activated: fa ? '✅ فعال شد' : '✅ Activated', failed: fa ? '❌ ناموفق' : '❌ Failed', deactivated: fa ? '⛔ غیرفعال‌شده' : '⛔ Deactivated' }[status] ?? (fa ? 'شروع نشده' : 'Not started');
};
export const SEARCH_MIN_CHARS = 3;
export const SEARCH_PAGE_SIZE = 10;
export function searchPromptView(lang = 'fa') {
  const fa = lang === 'fa';
  return { text: fa ? '🔎 اسم محصول رو بفرست (حداقل 3 کاراکتر؛ مثلاً: کلاد، اسپاتیفای، ChatGPT):' : '🔎 Send a product name (at least 3 characters; e.g. Claude, Spotify, ChatGPT):',
    reply_markup: { inline_keyboard: [navRow(lang, 'shop')] } };
}
export async function searchResultsView(query, products, lang = 'fa', page = 0) {
  const fa = lang === 'fa';
  if ([...String(query ?? '').trim()].length < SEARCH_MIN_CHARS)
    return { text: fa ? '🔎 حداقل سه کاراکتر باید بنویسی تا جستجو کنم.' : '🔎 Type at least 3 characters to search.',
      reply_markup: { inline_keyboard: [[cb(fa ? '🔎 جستجوی دوباره' : '🔎 Search again', 'shop:search', 'primary')], navRow(lang, 'shop')] } };
  if (!products.length) return { text: fa ? `🔎 برای «${query}» محصولی پیدا نشد.` : `🔎 No products found for "${query}".`,
    reply_markup: { inline_keyboard: [[cb(fa ? '🔎 جستجوی دوباره' : '🔎 Search again', 'shop:search', 'primary')], navRow(lang, 'shop')] } };
  const pg = paginate(products, page, SEARCH_PAGE_SIZE);
  const title = fa ? `🔎 نتایج جستجو برای «${query}» (${products.length})${pg.totalPages > 1 ? ` · صفحه ${pg.page + 1} از ${pg.totalPages}` : ''}`
    : `🔎 Results for "${query}" (${products.length})${pg.totalPages > 1 ? ` · page ${pg.page + 1} of ${pg.totalPages}` : ''}`;
  const v = await shopProductListView(title, pg.items, lang, 'shop');
  if (pg.totalPages > 1) {
    const prev = cb(fa ? '⬅️ قبلی' : '⬅️ Prev', `search:page:${pg.page - 1}`, 'primary');
    const next = cb(fa ? 'بعدی ➡️' : 'Next ➡️', `search:page:${pg.page + 1}`, 'primary');
    // Above Back/Home: first page a full-width Next; middle pages Prev
    // left / Next right; last page only Prev.
    const row = pg.hasPrev && pg.hasNext ? [prev, next] : pg.hasNext ? [next] : [prev];
    const rows = v.reply_markup.inline_keyboard;
    rows.splice(rows.length - 1, 0, row);
  }
  return v;
}
export async function popularView(products, lang = 'fa') {
  return shopProductListView(lang === 'fa' ? '🔥 محصولات محبوب' : '🔥 Popular products', products, lang, 'shop');
}
export async function allProductsView(lang = 'fa', page = 0) {
  const fa = lang === 'fa';
  const pg = paginate(SHOP_PRODUCTS, page, SEARCH_PAGE_SIZE);
  const title = fa ? `🛍️\uFE0F \u0647\u0645\u0647 \u0645\u062D\u0635\u0648\u0644\u0627\u062A (${SHOP_PRODUCTS.length})${pg.totalPages > 1 ? ` \u00B7 \u0635\u0641\u062D\u0647 ${pg.page + 1} \u0627\u0632 ${pg.totalPages}` : ''}`
    : `🛍️\uFE0F All products (${SHOP_PRODUCTS.length})${pg.totalPages > 1 ? ` \u00B7 page ${pg.page + 1} of ${pg.totalPages}` : ''}`;
  const v = await shopProductListView(title, pg.items, lang, 'shop');
  if (pg.totalPages > 1) {
    const prev = cb(fa ? '\u2B05\uFE0F \u0642\u0628\u0644\u06CC' : '\u2B05\uFE0F Prev', `shop:all:${pg.page - 1}`, 'primary');
    const next = cb(fa ? '\u0628\u0639\u062F\u06CC \u27A1\uFE0F' : 'Next \u27A1\uFE0F', `shop:all:${pg.page + 1}`, 'primary');
    const row = pg.hasPrev && pg.hasNext ? [prev, next] : pg.hasNext ? [next] : [prev];
    const rows = v.reply_markup.inline_keyboard;
    rows.splice(rows.length - 1, 0, row);
  }
  return v;
}
export function trackOrderView(order, lang = 'fa') {
  const fa = lang === 'fa', s = t(lang);
  if (!order) return { text: fa ? '🔎 سفارشی با این شماره پیدا نشد. شماره سفارش رو درست بفرست.' : '🔎 No order found with that ID.',
    reply_markup: { inline_keyboard: [navRow(lang, 'purchases')] } };
  const lines = [fa ? '🔎 پیگیری سفارش' : '🔎 Order tracking', '',
    `🧾 ${s.orderId}: ${orderLabel(order)}`,
    `⭐ ${fa ? order.nameFa : order.nameEn}`,
    `💵 ${fa ? 'مبلغ' : 'Amount'}: $${money(order.priceUsd)}${order.priceToman ? ` · ${money(order.priceToman, 0)} ${fa ? 'تومان' : 'Toman'}` : ''}`,
    ...(order.cryptoAmount && order.cryptoSymbol ? [`🪙 ${fa ? 'مقدار ارز' : 'Coin amount'}: ${Number(order.cryptoAmount).toLocaleString('en-US', { maximumFractionDigits: 8 })} ${order.cryptoSymbol}`] : []),
    ...(order.targetWallet ? [`👛 ${fa ? 'کیف پول مقصد' : 'Target wallet'}: ${order.targetWallet}`] : order.targetUsername ? [`👤 ${fa ? 'اکانت مقصد' : 'Target account'}: @${order.targetUsername}`] : []),
    `⭐ ${s.orderStatus}: ${statusLabel(orderFulfillmentStatus(order), lang)}`,
    `🚀 ${fa ? 'وضعیت فعال‌سازی' : 'Activation'}: ${activationLabel(order.activationStatus, lang)}`,
    ...(order.paymentMethod ? [`💳 ${fa ? 'روش پرداخت' : 'Payment method'}: ${order.paymentMethod}`] : []),
    `📅 ${fa ? 'تاریخ ثبت' : 'Created'}: ${new Date(order.createdAt).toISOString().slice(0, 10)}`,
    ...(order.paidAt ? [`✅ ${fa ? 'تاریخ پرداخت' : 'Paid'}: ${new Date(order.paidAt).toISOString().slice(0, 10)}`] : []),
    '', order.status === 'paid' && order.activationStatus !== 'activated'
      ? (fa ? `فعال‌سازی در حال انجامه؛ اگه طول کشید با پشتیبانی @${SUPPORT_USERNAME} در تماس باش و شماره سفارش رو بفرست.` : `Activation is in progress; if it takes long, contact support @${SUPPORT_USERNAME} with your order ID.`)
      : order.activationStatus === 'deactivated' ? (fa ? 'این سفارش غیرفعال شده؛ برای بررسی با پشتیبانی در تماس باش.' : 'This order was deactivated; contact support.')
      : order.status === 'pending_payment' ? (fa ? 'برای تکمیل پرداخت از «خریدهای من» یا پشتیبانی اقدام کن، یا همین‌جا لغوش کن.' : 'Complete payment from My purchases or via support, or cancel it here.') : ''];
  const pendingCheck = order.status === 'pending_payment' && ['card', 'ton', 'usdt'].includes(order.paymentMethod)
    ? [[cb(fa ? '🔄 بررسی پرداخت' : '🔄 Check payment', `${order.paymentMethod}:check:order:${order.id}`, 'primary')]] : [];
  return { text: lines.join('\n').trim(), reply_markup: { inline_keyboard: [
    ...pendingCheck,
    ...cancelOrderRow(order, lang),
    [{ text: s.supportBtn, url: `https://t.me/${SUPPORT_USERNAME}` }],
    navRow(lang, 'purchases')] } };
}
export function trackPromptView(lang = 'fa') {
  const fa = lang === 'fa';
  return { text: fa ? '🔎 شماره سفارش رو بفرست (مثلاً #1):' : '🔎 Send your order number (e.g. #1):',
    reply_markup: { inline_keyboard: [navRow(lang, 'purchases')] } };
}
const FAQ = {
  fa: [
    ['چطور خرید کنم؟', 'از کاتالوگ محصول رو انتخاب کن، ثبت سفارش رو بزن و روش پرداخت رو انتخاب کن. پرداخت با کیف پول، استارز، کارت‌به‌کارت، تتر روی TON و تون خودکاره؛ بعد از پرداخت «بررسی پرداخت» رو بزن.'],
    ['فعال‌سازی چطور انجام می‌شه؟', 'ما اشتراک رو با پرداخت دلاری روی اکانت خودت فعال می‌کنیم. رمز عبورت رو هیچ‌وقت اینجا نفرست؛ اگه لازم شد پشتیبانی راهنماییت می‌کنه.'],
    ['قیمت تومانی چطور حساب می‌شه؟', 'قیمت رسمی دلاری + 10٪ سود، با نرخ زنده دلار بازار آزاد و بدون رند کردن. محصولات تلگرام با نرخ زنده تون قیمت‌گذاری می‌شن.'],
    ['کیف پول چیه؟', 'از «افزایش اعتبار» شارژش می‌کنی و بعد می‌تونی باهاش مستقیم خرید کنی.'],
    ['سفارشم رو چطور پیگیری کنم؟', 'از «خریدهای من» روی شماره سفارش بزن یا دستور /track رو بفرست.'],
    ['بازپرداخت چطوره؟', 'اگه فعال‌سازی انجام نشه، مبلغ به کیف پولت برمی‌گرده. برای درخواست با پشتیبانی در تماس باش.'],
  ],
  en: [
    ['How do I buy?', 'Pick a product in the catalog, place the order and choose a payment method. Stars and wallet payments are automatic; other methods go through support.'],
    ['How does activation work?', 'We activate the subscription on your own account with USD payment. Never send your password here; support will guide you if needed.'],
    ['How is the Toman price calculated?', 'Official USD price + 10% margin at the live free-market USD rate, no rounding. Telegram products are priced in TON at the live TON rate.'],
    ['What is the wallet?', 'Top it up via Add funds, then pay for orders directly from your balance.'],
    ['How do I track my order?', 'Tap the order ID in My purchases or send /track.'],
    ['What about refunds?', 'If activation cannot be completed, the amount is credited back to your wallet. Contact support to request it.'],
  ],
};
export function faqView(lang = 'fa', index = null) {
  const fa = lang === 'fa', items = FAQ[fa ? 'fa' : 'en'];
  if (index != null && items[index]) return { text: [`❓ ${items[index][0]}`, '', items[index][1]].join('\n'),
    reply_markup: { inline_keyboard: [navRow(lang, 'faq')] } };
  return { text: fa ? '❓ پرسش‌های متداول\n\nیه سؤال رو انتخاب کن:' : '❓ FAQ\n\nPick a question:',
    reply_markup: { inline_keyboard: [...items.map((q, i) => [cb(`❓ ${q[0]}`, `faq:${i}`, 'primary')]),
      [{ text: t(lang).supportBtn, url: `https://t.me/${SUPPORT_USERNAME}` }],
      navRow(lang, 'info')] } };
}
export async function cartView(items, lang = 'fa', balance = 0, discounts = []) {
  const fa = lang === 'fa', rates = await getPricingRates().catch(()=>null);
  if (!items.length) return { photo: ORDERS_BANNER_URL, caption: fa ? '🛒 سبد خریدت خالیه.' : '🛒 Your cart is empty.',
    reply_markup: { inline_keyboard: [navRow(lang, 'shop')] } };
  // Totals must match checkout exactly: per-item effective discount
  // (promo/loyalty/spin/VIP) and per-item Toman rounding.
  const lineUsd = items.map((p, i) => { const f=finalPriceUsd(p,rates?.tonUsd); return f==null?0:Math.round(f * (1 - (discounts[i] ?? 0) / 100) * 100) / 100; });
  const totalUsd = Math.round(lineUsd.reduce((a, v) => a + v, 0) * 100) / 100;
  const lineToman = items.map((p,i)=>priceTomanFor(p,rates,discounts[i]??0)); const totalToman = lineToman.some(v=>v==null)?null:lineToman.reduce((a,v)=>a+v,0); const totalTon = items.reduce((a,p,i)=>a+(finalPriceTon(p,rates?.tonUsd,discounts[i]??0)??0),0);
  const lines = [fa ? '🛒 سبد خرید' : '🛒 Cart', ''];
  items.forEach((p, i) => lines.push(`${i + 1}. ${fa ? p.nameFa : p.nameEn} — ${priceLabel(p,rates,lang,discounts[i]??0)}${discounts[i] ? ` (${fa ? 'تخفیف' : 'discount'} ${discounts[i]}٪)` : ''}`));
  lines.push('', `💵 ${fa ? 'مجموع' : 'Total'}: $${money(totalUsd)}${totalTon?` · ${tonText(Math.round(totalTon*10000)/10000)}`:''}${totalToman ? ` · ${money(totalToman, 0)} ${fa ? 'تومان' : 'Toman'}` : ''}`,
    `👛 ${fa ? 'موجودی کیف پول' : 'Wallet balance'}: ${balText(balance, lang)}`);
  const rows = items.map((p, i) => [cb(`🗑️ ${i + 1}. ${fa ? p.nameFa : p.nameEn}`, `cart:remove:${i}`, 'danger')]);
  if (totalToman && balance != null && balance >= totalToman) rows.push([cb(fa ? '👛 پرداخت همه با کیف پول' : '👛 Pay all with wallet', 'cart:checkout:wallet', 'success')]);
  rows.push([cb(fa ? '🧾 ثبت سفارش همه (پرداخت از پشتیبانی)' : '🧾 Order all (pay via support)', 'cart:checkout:support', 'primary')]);
  rows.push([cb(fa ? '🗑️ خالی کردن سبد' : '🗑️ Clear cart', 'cart:clear', 'danger')]);
  rows.push(navRow(lang, 'shop'));
  return { photo: ORDERS_BANNER_URL, caption: lines.join('\n').slice(0,1024), reply_markup: { inline_keyboard: rows } };
}
const WATCH_LABEL = { USD: ['🇺🇸 دلار (تومان)', '🇺🇸 USD (Toman)'], GOLD18: ['🥇 گرم 18 (تومان)', '🥇 Gold 18k gram (Toman)'], BTC: ['₿ بیت‌کوین ($)', '₿ BTC ($)'], ETH: ['Ξ اتریوم ($)', 'Ξ ETH ($)'], TON: ['💎 تون ($)', '💎 TON ($)'] };
export function watchlistView(entries, lang = 'fa') {
  const fa = lang === 'fa';
  const lines = [fa ? '👀 لیست پیگیری قیمت' : '👀 Price watchlist', '',
    fa ? 'قیمت هدف رو تعیین کن؛ با «بررسی» وضعیت فعلی رو می‌بینی و اگه به هدف رسیده باشه مشخص می‌شه.' : 'Set a target price; tap Check to see current prices and whether targets are hit.', ''];
  if (!entries.length) lines.push(fa ? 'هنوز چیزی پیگیری نمی‌کنی.' : 'Nothing watched yet.');
  for (const e of entries) lines.push(`${WATCH_LABEL[e.asset]?.[fa ? 0 : 1] ?? e.asset}: ${fa ? 'هدف' : 'target'} ${money(e.target, 0)}${e.current != null ? ` · ${fa ? 'الان' : 'now'} ${money(e.current, e.current < 10 ? 4 : 0)}` : ''}${e.hit ? (fa ? ' 🎯 به هدف رسید!' : ' 🎯 Target hit!') : ''}`);
  const rows = Object.keys(WATCH_LABEL).map((a) => [cb(`${WATCH_LABEL[a][fa ? 0 : 1]}`, `watch:add:${a}`, 'primary')]);
  rows.push([cb(fa ? '🔄 بررسی قیمت‌ها' : '🔄 Check prices', 'watch:check', 'success')]);
  for (const e of entries) rows.push([cb(`🗑️ ${WATCH_LABEL[e.asset]?.[fa ? 0 : 1] ?? e.asset}`, `watch:remove:${e.asset}`, 'danger')]);
  rows.push(navRow(lang, 'profile'));
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: rows } };
}
export function watchTargetPromptView(asset, lang = 'fa') {
  const fa = lang === 'fa';
  return { text: fa ? `🎯 قیمت هدف ${WATCH_LABEL[asset]?.[0] ?? asset} رو بفرست:` : `🎯 Send the target price for ${WATCH_LABEL[asset]?.[1] ?? asset}:`,
    reply_markup: { inline_keyboard: [navRow(lang, 'watchlist')] } };
}
export function ledgerView(ledger = [], balance = 0, lang = 'fa') {
  const fa = lang === 'fa';
  const typeLabel = { gift: fa ? '🎁 کارت هدیه' : '🎁 Gift card', cashback: fa ? '🎁 کش‌بک' : '🎁 Cashback', referral: fa ? '🎁 پاداش معرفی' : '🎁 Referral reward', credit: fa ? '➕ اعتبار' : '➕ Credit', topup: fa ? '➕ شارژ' : '➕ Top-up', purchase: fa ? '🛒 خرید' : '🛒 Purchase', refund: fa ? '↩️ بازپرداخت' : '↩️ Refund' };
  const lines = [fa ? '📒 گردش حساب کیف پول' : '📒 Wallet ledger', '',
    `👛 ${fa ? 'موجودی' : 'Balance'}: ${balText(balance, lang)}`, ''];
  if (!ledger.length) lines.push(fa ? 'هنوز تراکنشی ثبت نشده.' : 'No transactions yet.');
  for (const x of ledger.slice(0, 20)) lines.push(`${typeLabel[x.type] ?? x.type}: ${x.amountToman >= 0 ? '+' : ''}${money(x.amountToman, 0)} ${fa ? 'تومان' : 'Toman'} · ${fa ? 'موجودی بعدش' : 'balance'} ${money(x.balanceAfter, 0)}${x.ref ? ` · ${x.ref}` : ''} · ${new Date(x.at).toISOString().slice(0, 10)}`);
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: [[cb(t(lang).addFunds, 'addfunds', 'success')], navRow(lang, 'profile')] } };
}
export function maintenanceView(lang = 'fa') {
  const fa = lang === 'fa';
  return { text: fa ? '🛠️ پروبات موقتاً در حال تعمیر و به‌روزرسانیه. کمی بعد برگرد.' : '🛠️ ProBot is temporarily under maintenance. Please come back shortly.',
    reply_markup: { inline_keyboard: [[{ text: t(lang).supportBtn, url: `https://t.me/${SUPPORT_USERNAME}` }]] } };
}

// ---- Round-5 views: onboarding / terms / about / favorites / tickets / renewals ----
export function onboardingView(lang='fa', name='') {
  const fa=lang==='fa';
  return { text:[fa?`سلام ${name} 👋 به پروبات خوش اومدی!`:`Hi ${name} 👋 Welcome to ProBot!`,'',
    fa?'1) از کاتالوگ اشتراکت رو انتخاب کن.':'1) Pick a subscription in the catalog.',
    fa?'2) با کیف پول، استارز یا از طریق پشتیبانی پرداخت کن.':'2) Pay with wallet, Stars, or via support.',
    fa?'3) ما با پرداخت دلاری روی اکانت خودت فعالش می‌کنیم؛ رمزت رو هیچ‌وقت نفرست.':'3) We activate it on your account with USD payment; never send your password.',
    fa?'🎁 با هر خرید فعال‌شده کش‌بک می‌گیری و از هر خرید رفرال‌هات کد تخفیف 1 تا 20٪.':'🎁 Activated orders earn cashback; each referral purchase earns you a 1-20% discount code.'].join('\n'),
    reply_markup:{inline_keyboard:[[cb(fa?'🛍 شروع خرید':'🛍 Start shopping','shop','success')],[cb(t(lang).menuBtn,'menu','success')]]}};
}
export function termsView(lang='fa') {
  const fa=lang==='fa';
  return { text:[fa?'📜 قوانین و شرایط':'📜 Terms','',
    fa?'• پروبات خدمت فعال‌سازی اشتراک با پرداخت دلاری است؛ قیمت نهایی = قیمت رسمی + 10٪ سود، با نرخ زنده دلار آزاد و بدون رند؛ تلگرام با نرخ زنده تون.':'• ProBot is a subscription activation service; final price = official price + 10% margin at the live free-market USD rate, no rounding; Telegram at the live TON rate.',
    fa?'• فعال‌سازی معمولاً تا 24 ساعت بعد از پرداخت انجام می‌شود.':'• Activation usually completes within 24h of payment.',
    fa?'• ضمانت فعال‌سازی: اگر فعال‌سازی ممکن نباشد، مبلغ کامل به کیف پول برمی‌گردد یا استارز برگشت داده می‌شود.':'• Activation guarantee: if activation is impossible, full refund to wallet or Stars back.',
    fa?'• رمز عبور اکانتت را هرگز اینجا نفرست.':'• Never send your account password here.',
    fa?'• کش‌بک فقط اعتبار کیف پول داخل پروبات است و قابل برداشت نقدی نیست. کد تخفیف معرفی شخصی و یک‌بارمصرف است.':'• Cashback is in-bot wallet credit only, not cash-withdrawable. Referral discount codes are personal and one-time.'].join('\n'),
    reply_markup:{inline_keyboard:[[cb(fa?'ℹ️ درباره پروبات':'ℹ️ About','about')],navRow(lang,'info')]}};
}
export function aboutView(lang='fa') {
  const fa=lang==='fa';
  return { text:[fa?'ℹ️ درباره پروبات':'ℹ️ About ProBot','',
    fa?'پروبات فروشگاه فعال‌سازی اشتراک‌های دیجیتال و ابزارهای هوش مصنوعی است؛ شفافیت قیمت: قیمت رسمی دلاری + 10٪ کارمزد خدمت، بدون موجودی و فروش اکانت آماده.':'ProBot activates digital subscriptions and AI tools; transparent pricing: official USD price + 10% service fee, no stock and no ready-made accounts.',
    '',fa?`پشتیبانی: @${SUPPORT_USERNAME}`:`Support: @${SUPPORT_USERNAME}`].join('\n'),
    reply_markup:{inline_keyboard:[[cb(fa?'📜 قوانین':'📜 Terms','terms'),{text:t(lang).supportBtn,url:`https://t.me/${SUPPORT_USERNAME}`}],navRow(lang,'info')]}};
}
export async function favoritesView(uid, lang='fa', back='shop') {
  const fa=lang==='fa';
  const ids=await getFavorites(uid);
  const products=ids.map(id=>shopProduct(id)).filter(Boolean);
  if(!products.length) return {text:fa?'❤️ هنوز علاقه‌مندی نداری. از صفحه هر محصول قلب رو بزن.':'❤️ No favorites yet. Tap the heart on any product page.',
    reply_markup:{inline_keyboard:[navRow(lang,back)]}};
  return shopProductListView(fa?'❤️ علاقه‌مندی‌های من':'❤️ My favorites',products,lang,back);
}
export function ticketPromptView(lang='fa', orderId=null) {
  const fa=lang==='fa';
  return { text:fa?`🎫 مشکلت رو بنویس${orderId?` (سفارش ${orderId})`:''}؛ تیکت ثبت می‌شه و پشتیبانی جواب می‌ده:`:`🎫 Describe your issue${orderId?` (order ${orderId})`:''}; a ticket will be created:`,
    reply_markup:{inline_keyboard:[navRow(lang,'support')]}};
}
export function ticketsView(tickets=[], lang='fa') {
  const fa=lang==='fa';
  const lines=[fa?'🎫 تیکت‌های من':'🎫 My tickets',''];
  if(!tickets.length) lines.push(fa?'هنوز تیکتی ثبت نکردی.':'No tickets yet.');
  for(const x of tickets.slice(0,10)) lines.push(`🎫 ${x.id} · ${x.status==='open'?(fa?'🟢 باز':'🟢 Open'):(fa?'⚪ بسته':'⚪ Closed')}`,x.text.slice(0,120),...((x.replies??[]).slice(-1).map(r=>`💬 ${r.text.slice(0,200)}`)),'');
  return {text:lines.join('\n').trim(),reply_markup:{inline_keyboard:[[cb(fa?'➕ تیکت جدید':'➕ New ticket','ticket:new','success')],[{text:t(lang).supportBtn,url:`https://t.me/${SUPPORT_USERNAME}`}],navRow(lang,'profile')]}};
}
export function renewalsView(orders=[], lang='fa') {
  const fa=lang==='fa';
  const due=renewalReminders(orders,30);
  const lines=[fa?'🔁 یادآوری تمدید اشتراک‌ها':'🔁 Subscription renewals',''];
  if(!due.length) lines.push(fa?'اشتراکی نزدیک انقضا (30 روز آینده) نداری.':'No subscriptions expiring in the next 30 days.');
  const rows=[];
  for(const x of due){ lines.push(`⭐ ${fa?x.order.nameFa:x.order.nameEn}`,`📅 ${fa?'انقضا':'Expires'}: ${new Date(x.expiresAt).toISOString().slice(0,10)} (${x.daysLeft<=0?(fa?'منقضی شده':`expired`):fa?`${x.daysLeft} روز مانده`:`${x.daysLeft} days left`})`,'');
    if(x.order.productId&&!/^crypto-/.test(x.order.productId)) rows.push([cb(fa?`🔁 تمدید ${x.order.nameFa}`:`🔁 Renew ${x.order.nameEn}`,`shop:order:${x.order.productId}`,'success')]); }
  rows.push(navRow(lang,'profile'));
  return {text:lines.join('\n').trim(),reply_markup:{inline_keyboard:rows}};
}
export function reviewPickView(product, lang='fa') {
  const fa=lang==='fa';
  return { text:fa?`⭐ به «${product.nameFa}» چند ستاره می‌دی؟ (فقط خریداران پرداخت‌کرده)`:`⭐ Rate "${product.nameEn}" (verified buyers only)`,
    reply_markup:{inline_keyboard:[[1,2,3,4,5].map(n=>cb(`${n}⭐`,`review:${product.id}:${n}`)),navRow(lang,`shop:product:${product.id}`)]}};
}

export function spinView(status = {}, lang = 'fa') {
  const fa = lang === 'fa';
  const lines = [fa ? '🎡 گردونه شانس روزانه' : '🎡 Daily spin wheel', '',
    status.spunToday
      ? (status.percent > 0
        ? (fa ? `امروز چرخوندی و ${status.percent}٪ تخفیف گرفتی؛ روی خرید بعدی خودکار اعمال می‌شه (با بقیه تخفیف‌ها جمع نمی‌شه، بهترینش حساب می‌شه).` : `You spun today and won ${status.percent}% off; it applies automatically to your next purchase (best discount wins, no stacking).`)
        : (fa ? 'امروز چرخوندی ولی تخفیفی نیومد. فردا دوباره شانس داری.' : 'You spun today with no discount. Try again tomorrow.'))
      : (fa ? 'هر روز یه چرخش رایگان داری؛ تا 15٪ تخفیف روی خرید بعدی.' : 'One free spin every day; up to 15% off your next purchase.')];
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: [
    ...(status.spunToday ? [] : [[cb(fa ? '🎡 بچرخون' : '🎡 Spin', 'spin:go', 'success')]]),
    navRow(lang, 'profile'),
  ] } };
}
export function giftCardView(lang = 'fa', balance = null, mine = []) {
  const fa = lang === 'fa';
  const lines = [fa ? '🎁 کارت هدیه پروبات' : '🎁 ProBot gift card', '',
    fa ? 'اگه کد کارت هدیه داری واردش کن تا مبلغش به کیف پولت اضافه بشه. یا از موجودی کیف پولت برای دوستت کارت هدیه بساز و کدش رو بهش بده؛ هر کد فقط یک‌بار قابل استفاده‌ست.' : 'Enter a gift code to add it to your wallet, or create a gift card from your wallet balance for a friend. Each code works once.'];
  if (balance !== null) lines.push('', `👛 ${fa ? 'موجودی کیف پول' : 'Wallet balance'}: ${balText(balance, lang)}`);
  if (mine.length) {
    lines.push('', fa ? 'کارت‌هایی که ساختی:' : 'Cards you created:');
    for (const c of mine.slice(0, 10))
      lines.push(`🎁 ${money(c.amountToman, 0)} ${fa ? 'تومان' : 'Toman'} · ${c.status === 'redeemed' ? (fa ? 'استفاده شده' : 'Redeemed') : c.status === 'active' ? (fa ? 'فعال' : 'Active') : c.status}`);
  }
  return { text: lines.join('\n'),
    reply_markup: { inline_keyboard: [
      [cb(fa ? '🎁 وارد کردن کد' : '🎁 Enter code', 'gift:redeem', 'success')],
      [cb(fa ? '💝 ساخت کارت هدیه از کیف پول' : '💝 Create gift card from wallet', 'gift:create', 'primary')],
      navRow(lang, 'profile')] } };
}
export function giftCreateView(lang = 'fa', balance = null) {
  const fa = lang === 'fa';
  const presets = [200000, 500000, 1000000, 2000000];
  const rows = [];
  for (let i = 0; i < presets.length; i += 2)
    rows.push(presets.slice(i, i + 2).map((a) => cb(`🎁 ${money(a, 0)} ${fa ? 'تومان' : 'Toman'}`, `gift:create:${a}`, 'success')));
  rows.push([cb(fa ? '✏️ مبلغ دلخواه' : '✏️ Custom amount', 'gift:create:custom', 'primary')]);
  rows.push(navRow(lang, 'gift'));
  return { text: [fa ? '💝 ساخت کارت هدیه' : '💝 Create gift card', '',
    `👛 ${fa ? 'موجودی کیف پول' : 'Wallet balance'}: ${balText(balance, lang)}`, '',
    fa ? 'مبلغ کارت از کیف پولت کم می‌شه و یه کد بهت می‌دیم که بدی به دوستت. حداقل 100,000 تومان. کارت ساخته‌شده رو خودت نمی‌تونی استفاده کنی.' : 'The amount is deducted from your wallet and you get a code to give your friend. Minimum 100,000 Toman. You cannot redeem your own card.'].join('\n'),
    reply_markup: { inline_keyboard: rows } };
}
export function giftCreatePromptView(lang = 'fa') {
  const fa = lang === 'fa';
  return { text: fa ? '✏️ مبلغ کارت هدیه رو به تومان بفرست (حداقل 100,000):' : '✏️ Send the gift card amount in Toman (minimum 100,000):',
    reply_markup: { inline_keyboard: [navRow(lang, 'gift:create')] } };
}
export function giftPromptView(lang = 'fa') {
  const fa = lang === 'fa';
  return { text: fa ? '🎁 کد کارت هدیه رو بفرست:' : '🎁 Send your gift card code:',
    reply_markup: { inline_keyboard: [navRow(lang, 'gift')] } };
}
export function vipView(status = {}, lang = 'fa') {
  const fa = lang === 'fa';
  const lines = [fa ? '💎 VIP پروبات' : '💎 ProBot VIP', '',
    status.vip
      ? (fa ? `VIP تو فعاله${status.expiresAt ? ` تا ${new Date(status.expiresAt).toISOString().slice(0, 10)}` : ''}؛ ${status.discountPercent}٪ تخفیف خودکار و اولویت فعال‌سازی داری.` : `Your VIP is active${status.expiresAt ? ` until ${new Date(status.expiresAt).toISOString().slice(0, 10)}` : ''}; ${status.discountPercent}% automatic discount and priority activation.`)
      : (fa ? 'VIP یعنی تخفیف خودکار روی خریدها و اولویت در فعال‌سازی. با رسیدن به سطح الماس وفاداری (50 میلیون تومان خرید) خودکار فعال می‌شه؛ برای فعال‌سازی دستی با پشتیبانی در تماس باش.' : 'VIP means an automatic discount and priority activation. It activates automatically at Diamond loyalty (50M Toman spent); contact support for manual activation.')];
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: [
    [{ text: t(lang).supportBtn, url: `https://t.me/${SUPPORT_USERNAME}` }],
    navRow(lang, 'profile'),
  ] } };
}
export function systemStatusView(status = {}, lang = 'fa') {
  const fa = lang === 'fa';
  const lines = [fa ? '🟢 وضعیت سیستم پروبات' : '🟢 ProBot system status', ''];
  for (const svc of status.services ?? [])
    lines.push(`${svc.ok ? '🟢' : '🔴'} ${fa ? svc.fa : svc.en}: ${svc.ok ? (fa ? 'فعال' : 'Operational') : (fa ? 'مختل / غیرفعال' : 'Down / disabled')}`);
  lines.push(`${fa ? 'بررسی' : 'Checked'}: ${new Date(status.checkedAt ?? Date.now()).toISOString().slice(0, 16).replace('T', ' ')} UTC`);
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: [[cb(fa ? '🔄 بررسی دوباره' : '🔄 Recheck', 'status')], navRow(lang, 'profile')] } };
}
export function invoiceTextView(text, orderId, lang = 'fa') {
  const fa = lang === 'fa';
  return { text: text ?? (fa ? 'فاکتور پیدا نشد.' : 'Invoice not found.'),
    reply_markup: { inline_keyboard: [navRow(lang, 'purchases')] } };
}
