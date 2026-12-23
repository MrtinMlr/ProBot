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
