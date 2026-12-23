// ProBot configuration. Fill MINI_APP_URL after the Mini App is deployed
// (https://app<app_id>.tgcloud.ai/) and the Mini App button appears automatically.
export const MINI_APP_URL = 'https://app8979554001.tgcloud.ai/';
export const SUPPORT_USERNAME = 'prmpli';
// Martin's Telegram chat — gets a notification on successful Stars payments only.
export const ADMIN_CHAT_ID = 7404680630;
export const CHANNELS = [
  { nameFa: 'پرولند — اخبار فناوری', nameEn: 'Proland — Tech news', username: 'prlnd' },
  { nameFa: 'پرامپلی — پرامپت‌های هوش مصنوعی', nameEn: 'Promply — AI prompts', username: 'Prmply' },
];
// Maintenance toggle: set true here, or admin sends /maintenance on|off (kv override).
export const MAINTENANCE_MODE = false;
export const MAINTENANCE_MESSAGE_FA = '🛠️ پروبات موقتاً در حال تعمیر و به‌روزرسانیه. کمی بعد برگرد.';
export const MAINTENANCE_MESSAGE_EN = '🛠️ ProBot is temporarily under maintenance. Please come back shortly.';
// Round-5 feature flags (admin can override via /flag or Mini App panel).
export const FEATURE_FLAGS = { shop: true, cart: true, reviews: true, tickets: true, cashback: true, referralRewards: true, favorites: true, watchlist: true, giftCards: true, spinWheel: true, vip: true };
// Cashback credited to wallet on activation; referral reward once per
// referred user on their first activated order. Configurable, capped.
export const CASHBACK_PERCENT = 2;
export const REFERRAL_REWARD_PERCENT = 5;
export const REFERRAL_REWARD_CAP_TOMAN = 500000;
// Referral anti-fraud: reward only for a real paid order above this floor,
// from an account that is not brand-new, with a daily cap per referrer.
export const REFERRAL_MIN_ORDER_TOMAN = 500000;
export const REFERRAL_MIN_ACCOUNT_AGE_MS = 24 * 60 * 60 * 1000;
export const REFERRAL_DAILY_REWARD_CAP = 5;
// Gift cards are admin-issued wallet credit codes (not cash-withdrawable).
export const GIFT_CARD_MIN_TOMAN = 100000;
export const GIFT_CARD_MAX_TOMAN = 20000000;
// Daily spin: one free spin per Tehran day, discount valid until end of
// the next Tehran day and never stacks with promo/loyalty/VIP (best wins).
export const SPIN_PRIZES = [
  { percent: 0, weight: 35 }, { percent: 2, weight: 30 }, { percent: 5, weight: 20 },
  { percent: 10, weight: 10 }, { percent: 15, weight: 5 },
];
// VIP is admin-granted (or earned at the diamond loyalty level): extra
// discount percent (best-of, no stacking) + priority activation note.
export const VIP_DISCOUNT_PERCENT = 5;
