import { api, kv } from 'sdk';

// Per-user language, persisted in the Serverless kv store. Default is
// always Persian (Martin, 2026-12-24) whatever the Telegram language is;
// English stays available from Settings and is then persisted.
export async function getLang(user) {
  try {
    const saved = await kv.get(`lang:${user?.id}`);
    if (saved === 'fa' || saved === 'en') return saved;
  } catch { /* kv unavailable (local stub) */ }
  return 'fa';
}

export async function setLang(userId, lang) {
  try { await kv.set(`lang:${userId}`, lang); } catch { /* ignore */ }
  return lang;
}

let botUsernameCache = null;
export async function getBotUsername() {
  if (botUsernameCache) return botUsernameCache;
  try {
    const me = await api.getMe();
    botUsernameCache = me?.username ?? 'ProBot';
  } catch { botUsernameCache = 'ProBot'; }
  return botUsernameCache;
}
