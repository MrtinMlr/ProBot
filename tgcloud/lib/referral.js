import { db } from 'sdk';
import { eq } from 'sdk/db';
import { users } from '../schema.js';

// Referral recording. Every function is fail-soft: before the migration is
// applied (or if the DB hiccups) the menu must keep working, so errors
// return null/0 instead of throwing into a handler.

// "/start ref_12345" -> 12345, anything else -> null
export function parseStartParam(text) {
  const param = (text ?? '').trim().split(/\s+/)[1] ?? '';
  const prod = /^prod_([a-z0-9_-]+)$/.exec(param);
  const brand = /^brand_([a-z0-9-]+)$/.exec(param);
  const list = /^list_([a-z0-9-]+)$/.exec(param);
  return { referrerId: parseReferrer(text), productId: prod ? prod[1] : null,
    brandId: brand ? brand[1] : null, listId: list ? list[1] : null };
}
export function parseReferrer(text) {
  const param = (text ?? '').trim().split(/\s+/)[1] ?? '';
  const match = /^ref_(\d+)$/.exec(param);
  const id = match ? Number(match[1]) : null;
  return id && Number.isSafeInteger(id) && id > 0 ? id : null;
}

// Register the user on first sight; attribute the referral only then.
// Returns true when this start newly recorded a referral.
export async function recordStart(user, referrerId) {
  if (!user?.id || user.is_bot) return false;
  try {
    const existing = await db.select().from(users).where(eq(users.tgId, user.id)).get();
    if (existing && Number(existing.tgId) === Number(user.id)) return false;
    // Anti-fraud: self-referral and invented referrer ids never attribute.
    // The referrer must already be a known user of the bot.
    let validReferrer = null;
    if (referrerId && Number.isSafeInteger(referrerId) && referrerId > 0 && referrerId !== user.id) {
      const ref = await db.select().from(users).where(eq(users.tgId, referrerId)).get();
      if (ref && Number(ref.tgId) === Number(referrerId)) validReferrer = referrerId;
    }
    await db.insert(users).values({
      tgId: user.id,
      username: user.username ?? null,
      referredBy: validReferrer,
    }).run();
    return validReferrer !== null;
  } catch {
    return false;
  }
}

export async function referralCount(userId) {
  if (!userId) return 0;
  try {
    return await db.$count(users, eq(users.referredBy, userId));
  } catch {
    return 0;
  }
}

export async function referralStats(userId) {
  const empty = { total: 0, last7: 0, last30: 0, today: 0 };
  if (!userId) return empty;
  try {
    const rows = await db.select().from(users).where(eq(users.referredBy, userId)).all();
    const now = Date.now();
    const at = (r) => { const v = r.createdAt; return v instanceof Date ? v.getTime() : Number(v) > 1e12 ? Number(v) : Number(v) * 1000; };
    return { total: rows.length,
      today: rows.filter((r) => now - at(r) < 86400000).length,
      last7: rows.filter((r) => now - at(r) < 7 * 86400000).length,
      last30: rows.filter((r) => now - at(r) < 30 * 86400000).length };
  } catch { return { ...empty, total: await referralCount(userId) }; }
}
// Full referral list for the invite page: id, username, join date.
export async function listReferrals(userId) {
  if (!userId) return [];
  try {
    const rows = await db.select().from(users).where(eq(users.referredBy, userId)).all();
    const at = (r) => { const v = r.createdAt; return v instanceof Date ? v.getTime() : Number(v) > 1e12 ? Number(v) : Number(v) * 1000; };
    return rows.map((r) => ({ id: Number(r.tgId), username: r.username ?? null, joinedAt: r.createdAt ? at(r) : null }))
      .sort((a, b) => (b.joinedAt ?? 0) - (a.joinedAt ?? 0));
  } catch { return []; }
}
export async function joinDate(userId) {
  try {
    const row = await db.select().from(users).where(eq(users.tgId, userId)).get();
    if (!row?.createdAt) return null;
    const v = row.createdAt;
    return v instanceof Date ? v.getTime() : Number(v) > 1e12 ? Number(v) : Number(v) * 1000;
  } catch { return null; }
}
export async function getReferrer(userId) {
  try {
    const row = await db.select().from(users).where(eq(users.tgId, userId)).get();
    return row && Number(row.tgId) === Number(userId) ? (row.referredBy ?? null) : null;
  } catch { return null; }
}
