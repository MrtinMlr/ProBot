import { table, integer, text, sql } from 'sdk/db';

// One row per ProBot user. referredBy is set once, on the first /start that
// carries a ref_<id> deep link, and never overwritten.
export const users = table('users', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  tgId: integer('tg_id').unique().notNull(),
  username: text('username'),
  referredBy: integer('referred_by'),
  createdAt: integer('created_at', { mode: 'timestamp' }).default(sql`(unixepoch())`),
});

// ---- Staged SQLite migration (2026-12-28) ----
// Mirror tables for query-heavy records that outgrow single KV values.
// Stage 1 is dual-write from KV (source of truth) with full fallback if
// the migration is not applied yet; reads switch module by module only
// after production reconcile counts match. Payload keeps the full record
// so no field is lost before the read switch. No foreign keys (platform
// does not enforce them); integrity stays in app code.
import { index } from 'sdk/db';
export const probotOrders = table('probot_orders', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  orderId: text('order_id').unique().notNull(),
  userId: integer('user_id').notNull(),
  displayNo: integer('display_no'),
  status: text('status').notNull(),
  activationStatus: text('activation_status'),
  priceToman: integer('price_toman'),
  productId: text('product_id'),
  payload: text('payload'),
  createdAt: integer('created_at'),
  updatedAt: integer('updated_at'),
}, (t) => ({
  userIdx: index('idx_probot_orders_user').on(t.userId),
  statusIdx: index('idx_probot_orders_status').on(t.status),
  createdIdx: index('idx_probot_orders_created').on(t.createdAt),
}));
export const probotTickets = table('probot_tickets', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ticketId: text('ticket_id').unique().notNull(),
  userId: integer('user_id').notNull(),
  status: text('status').notNull(),
  payload: text('payload'),
  createdAt: integer('created_at'),
  updatedAt: integer('updated_at'),
}, (t) => ({
  userIdx: index('idx_probot_tickets_user').on(t.userId),
  statusIdx: index('idx_probot_tickets_status').on(t.status),
}));
export const probotAudit = table('probot_audit', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  auditId: text('audit_id').unique().notNull(),
  action: text('action').notNull(),
  actor: integer('actor'),
  payload: text('payload'),
  createdAt: integer('created_at'),
}, (t) => ({
  createdIdx: index('idx_probot_audit_created').on(t.createdAt),
}));
export const probotWalletOps = table('probot_wallet_ops', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  opKey: text('op_key').unique().notNull(),
  userId: integer('user_id').notNull(),
  type: text('type').notNull(),
  ref: text('ref'),
  amountToman: integer('amount_toman'),
  balanceAfter: integer('balance_after'),
  createdAt: integer('created_at'),
}, (t) => ({
  userIdx: index('idx_probot_wallet_ops_user').on(t.userId),
}));
export const probotKnownUsers = table('probot_known_users', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  tgId: integer('tg_id').unique().notNull(),
  username: text('username'),
  firstSeen: integer('first_seen'),
  lastSeen: integer('last_seen'),
});
