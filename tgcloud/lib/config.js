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
export const FEATURE_FLAGS = { shop: true, cart: true, reviews: true, tickets: true, cashback: true, referralRewards: true, favorites: true, watchlist: true };
// Cashback credited to wallet on activation; referral reward once per
// referred user on their first activated order. Configurable, capped.
export const CASHBACK_PERCENT = 2;
export const REFERRAL_REWARD_PERCENT = 5;
export const REFERRAL_REWARD_CAP_TOMAN = 500000;
