import { kv } from 'sdk';

// Wallet: balance (toman) + top-up records, one kv entry per user.
const key = (uid) => `wallet:${uid}`;
const MAX_TOPUPS = 50;
export const TOPUP_PRESETS = [500000, 1000000, 2000000, 5000000];
export const TOPUP_MIN = 100000;
export const TOPUP_MAX = 100000000;

export async function getWallet(uid) {
  try {
    const v = await kv.get(key(uid));
    if (v && typeof v === 'object') return { balance: Number(v.balance) || 0, topups: Array.isArray(v.topups) ? v.topups : [] };
  } catch { /* fall through */ }
  return { balance: 0, topups: [] };
}
async function saveWallet(uid, w) {
  w.topups = w.topups.slice(0, MAX_TOPUPS);
  await kv.set(key(uid), w);
  return w;
}
export const getBalance = async (uid) => (await getWallet(uid)).balance;

// Parse a user-typed amount: Persian/Arabic digits, separators, تومان suffix.
export function parseAmount(text) {
  const norm = String(text ?? '')
    .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
    .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
    .replace(/[,٬\s]/g, '')
    .replace(/تومان|toman/gi, '');
  if (!/^\d+$/.test(norm)) return null;
  const n = Number(norm);
  return n >= TOPUP_MIN && n <= TOPUP_MAX ? n : null;
}

export async function createTopup(user, amountToman, usdTomanRate, stars) {
  const w = await getWallet(user.id);
  const now = Date.now();
  const dup = w.topups.find((x) => x.amountToman === amountToman && x.status === 'pending_payment' && now - x.createdAt < 60000);
  if (dup) return dup;
  const topup = {
    id: `TU-${now.toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    userId: user.id, username: user.username ?? null,
    amountToman,
    amountUsd: usdTomanRate ? Math.round((amountToman / usdTomanRate) * 100) / 100 : null,
    stars: stars ?? null,
    paymentMethod: null, status: 'pending_payment', createdAt: now,
  };
  w.topups.unshift(topup);
  await saveWallet(user.id, w);
  return topup;
}
export async function getTopup(uid, id) {
  return (await getWallet(uid)).topups.find((x) => x.id === id) ?? null;
}
export async function updateTopup(uid, id, patch) {
  const w = await getWallet(uid);
  const i = w.topups.findIndex((x) => x.id === id);
  if (i < 0) return null;
  w.topups[i] = { ...w.topups[i], ...patch };
  await saveWallet(uid, w);
  return w.topups[i];
}
// Credit a paid top-up exactly once. Returns {topup, balance, credited}.
export async function creditTopup(uid, id, patch = {}) {
  const w = await getWallet(uid);
  const i = w.topups.findIndex((x) => x.id === id);
  if (i < 0) return { topup: null, balance: w.balance, credited: false };
  if (w.topups[i].status === 'paid') return { topup: w.topups[i], balance: w.balance, credited: false };
  w.topups[i] = { ...w.topups[i], ...patch, status: 'paid', paidAt: Date.now() };
  w.balance += w.topups[i].amountToman;
  await saveWallet(uid, w);
  return { topup: w.topups[i], balance: w.balance, credited: true };
}
// Deduct for a wallet purchase. Returns new balance or null if insufficient.
export async function debitWallet(uid, amountToman) {
  const w = await getWallet(uid);
  if (w.balance < amountToman) return null;
  w.balance -= amountToman;
  await saveWallet(uid, w);
  return w.balance;
}

// Custom-amount entry state (next message is the amount).
const waitKey = (uid) => `topup-wait:${uid}`;
export async function setTopupWaiting(uid) { try { await kv.set(waitKey(uid), 1, { ttl: 600 }); } catch { try { await kv.set(waitKey(uid), 1); } catch {} } }
export async function getTopupWaiting(uid) { try { return await kv.get(waitKey(uid)); } catch { return null; } }
export async function clearTopupWaiting(uid) { try { await kv.set(waitKey(uid), null); } catch {} }
