import { db } from 'sdk';
import { eq, desc } from 'sdk/db';
import { probotOrders, probotTickets, probotAudit, probotWalletOps, probotKnownUsers } from '../schema.js';

// Staged SQLite migration (audit 2026-12-28): KV remains source of truth
// in this stage. Every write is mirrored best-effort to SQLite tables;
// if the migration has not been applied yet (deploy reports pending DB
// changes, `npx tgcloud migrate` applies them) or the DB hiccups, the
// mirror silently no-ops and KV behaviour is unchanged. No KV data is
// deleted. Next stage (after reconcile counts match in production) can
// switch reads module by module with rollback to KV.
const json = (v) => { try { return JSON.stringify(v ?? null); } catch { return 'null'; } };
async function upsert(table, target, values) {
  try {
    await db.insert(table).values(values).onConflictDoUpdate({ target, set: values }).run();
    return true;
  } catch { return false; }
}
export const mirrorOrder = (o) => o?.id ? upsert(probotOrders, probotOrders.orderId, {
  orderId: o.id, userId: o.userId ?? 0, displayNo: o.displayNo ?? null,
  status: o.status ?? '', activationStatus: o.activationStatus ?? null,
  priceToman: o.priceToman ?? null, productId: o.productId ?? null,
  payload: json(o), createdAt: o.createdAt ?? null, updatedAt: Date.now(),
}) : Promise.resolve(false);
export const mirrorTicket = (t) => t?.id ? upsert(probotTickets, probotTickets.ticketId, {
  ticketId: t.id, userId: t.userId ?? 0, status: t.status ?? '',
  payload: json(t), createdAt: t.createdAt ?? null, updatedAt: Date.now(),
}) : Promise.resolve(false);
export const mirrorAudit = (row) => row?.id ? upsert(probotAudit, probotAudit.auditId, {
  auditId: row.id, action: row.action ?? '', actor: row.actor ?? null,
  payload: json(row), createdAt: row.at ?? Date.now(),
}) : Promise.resolve(false);
export const mirrorWalletOp = (uid, type, ref, amountToman, balanceAfter) => ref ? upsert(probotWalletOps, probotWalletOps.opKey, {
  opKey: `${uid}:${type}:${ref}`.slice(0, 200), userId: uid, type, ref: String(ref).slice(0, 120),
  amountToman, balanceAfter: balanceAfter ?? null, createdAt: Date.now(),
}) : Promise.resolve(false);
export const mirrorKnownUser = (u) => u?.id ? upsert(probotKnownUsers, probotKnownUsers.tgId, {
  tgId: u.id, username: u.username ?? null, firstSeen: u.firstSeen ?? null, lastSeen: u.lastSeen ?? Date.now(),
}) : Promise.resolve(false);

// Read-back for reconcile/admin: paginated, error distinguishable.
export async function listMirroredOrders(limit = 50, offset = 0) {
  try {
    const rows = await db.select().from(probotOrders).orderBy(desc(probotOrders.createdAt)).limit(limit).offset(offset).all();
    return { items: rows, error: false };
  } catch { return { items: [], error: true }; }
}
export async function sqliteMigrationStatus() {
  const counts = {};
  let error = false;
  for (const [name, table] of [['orders', probotOrders], ['tickets', probotTickets], ['audit', probotAudit], ['walletOps', probotWalletOps], ['knownUsers', probotKnownUsers]]) {
    try { counts[name] = await db.$count(table); } catch { counts[name] = null; error = true; }
  }
  return { stage: 'dual-write-mirror', sourceOfTruth: 'kv', counts, error,
    note: error ? 'migration not applied yet or DB unavailable; KV fallback active' : 'mirror tables readable' };
}
