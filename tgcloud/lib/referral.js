import { db } from 'sdk';
import { eq } from 'sdk/db';
import { users } from '../schema.js';

// Referral recording. Every function is fail-soft: before the migration is
// applied (or if the DB hiccups) the menu must keep working, so errors
// return null/0 instead of throwing into a handler.

// "/start ref_12345" -> 12345, anything else -> null
export function parseReferrer(text) {
  const param = (text ?? '').trim().split(/\s+/)[1] ?? '';
  const match = /^ref_(\d+)$/.exec(param);
  const id = match ? Number(match[1]) : null;
  return id && Number.isSafeInteger(id) && id > 0 ? id : null;
}

// Register the user on first sight; attribute the referral only then.
// Returns true when this start newly recorded a referral.
export async function recordStart(user, referrerId) {
  if (!user?.id) return false;
  try {
    const existing = await db.select().from(users).where(eq(users.tgId, user.id)).get();
    if (existing) return false;
    const validReferrer = referrerId && referrerId !== user.id ? referrerId : null;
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
