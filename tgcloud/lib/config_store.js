// Config store backend (Phase 2): data model, storage, pricing,
// validation, orders, services, idempotency, expiry. Backend only —
// no bot handlers, no Mini App, no admin panel in this phase.
//
// Design rules (from the config spec, sections 4/5/7/8/18/19/11):
// - Config is a second store, not a shop product: plans, prices and
//   servers live in KV under cfg:* (never in shop.js, never hardcoded).
// - Every duration/volume/location combination needs its own active
//   admin PricingRule. No rule = not purchasable, never price zero.
// - The price is always re-derived server-side from the rule at order
//   time; nothing the client sends is trusted for pricing.
// - Capacity is real: an order reserves one server slot at creation,
//   the slot converts to active on delivery, and it is released on
//   cancel / expiry / refund. No fake availability.
// - Delivery is manual only in this phase: an admin registers the real
//   config link. Without a pronet-server connection, no claim is made
//   about real disconnection or real usage (usageAvailable: false).
// - The config secret lives ONLY on the UserService record and is
//   returned ONLY by getPrivateConfig, to the owner of an active
//   service. It never appears in catalogs, order lists, admin indexes,
//   notifications, logs or errors.
// - Money moves only through the existing rails: wallet (debitWallet /
//   refundWallet, idempotent by ref), Stars (claimChargeId), manual
//   payment confirmed by admin (/paid), CardGozar only when its key is
//   configured (it is empty, so card stays off). No second wallet, no
//   fake gateway.
// - KV has no transactions: validate everything first, move money
//   exactly once, compensate on later failure, and make every money /
//   delivery / renewal step idempotent by key or by ref.
import { kv } from 'sdk';
import { ADMIN_CHAT_ID } from './config.js';
import { cardGozarConfigured } from './cardgozar.js';
import { randomId, PENDING_TTL_MS, debitWallet, refundWallet, claimChargeId, getWallet } from './wallet.js';
import { withLock, journal, enqueueNotification } from './reliability.js';
import { auditLog } from './features.js';

// ---- Storage keys (cfg:* namespace; the vpn:* draft is separate) ----
const CFG_SERVERS_KEY = 'cfg:servers:v1';
const CFG_PLANS_KEY = 'cfg:plans:v1';
const CFG_DURATIONS_KEY = 'cfg:durations:v1';
const CFG_VOLUMES_KEY = 'cfg:volumes:v1';
const CFG_PRICING_KEY = 'cfg:pricing:v1';
const CFG_ORDERS_KEY = 'cfg:orders:v1'; // admin index (summaries, no secret)
const CFG_SERVICES_KEY = 'cfg:services:v1'; // admin index (summaries, no secret)
const CFG_FLAGS_KEY = 'cfg:flags:v1';
const userOrdersKey = (uid) => `cfg:user:${uid}:orders:v1`;
const userServicesKey = (uid) => `cfg:user:${uid}:services:v1`;

const MAX_SERVERS = 100;
const MAX_PLANS = 100;
const MAX_CFG_ORDERS = 200;
const MAX_CFG_SERVICES = 50;
const MAX_ADMIN_CFG = 2000;

export const ALLOWED_DURATIONS_DAYS = [30, 60, 90, 120];
export const ALLOWED_VOLUMES_GB = [10, 15, 20, 30, 40, 50, 70, 100, 350, 1024];
export const VOLUME_TIERS = ['eco', 'std', 'pro', 'heavy', 'vip'];
export const ALLOWED_PROTOCOLS = ['vless', 'vmess', 'trojan', 'shadowsocks', 'wireguard', 'hysteria2'];
const ALLOWED_CONFIG_SCHEMES = ['vless://', 'vmess://', 'trojan://', 'ss://', 'wireguard://', 'hysteria2://', 'hy2://'];
export const tierForVolumeGb = (gb) => (gb <= 20 ? 'eco' : gb <= 50 ? 'std' : gb <= 100 ? 'pro' : gb === 350 ? 'heavy' : 'vip');
// Effective location ids of a plan: 'all' = every server, 'none' = no
// location, otherwise the plan's own locationIds (default when unset).
export function configPlanLocationIds(plan, servers = null) {
  if (!plan) return [];
  if (plan.locationMode === 'all') return (servers ?? []).map((s) => s.id);
  if (plan.locationMode === 'none') return [];
  return Array.isArray(plan.locationIds) ? [...plan.locationIds] : [];
}

export const CONFIG_ORDER_STATUSES = ['pending_payment', 'pending_fulfillment', 'active', 'rejected', 'refunded', 'cancelled', 'expired'];
export const CONFIG_ORDER_TRANSITIONS = {
  pending_payment: ['pending_payment', 'pending_fulfillment', 'cancelled', 'expired'],
  pending_fulfillment: ['pending_fulfillment', 'active', 'rejected', 'refunded'],
  active: ['active', 'refunded', 'expired'],
  rejected: ['rejected'], refunded: ['refunded'], cancelled: ['cancelled'], expired: ['expired'],
};
export const CONFIG_SERVICE_STATUSES = ['active', 'pending_activation', 'expired', 'revoked', 'suspended'];
const CONFIG_PAYMENT_METHODS = ['wallet', 'stars', 'card', 'manual'];

// ---- Small KV helpers ----
async function loadArr(key) {
  try { const v = await kv.get(key); return Array.isArray(v) ? v : []; }
  catch { return []; }
}
async function loadArrStrict(key) {
  const v = await kv.get(key);
  if (v == null) return [];
  if (!Array.isArray(v)) throw new Error('config store corrupt: ' + key);
  return v;
}
async function saveArr(key, arr, cap) {
  await kv.set(key, arr.slice(0, cap));
}
const isSlug = (v) => typeof v === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(v);
const isInt = (v) => Number.isInteger(v);
const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
const nowMs = () => Date.now();
const isAdmin = (actorId) => actorId === ADMIN_CHAT_ID;

// ---- Validators (pure; return an error code string or null) ----
export function validateConfigServer(s) {
  if (!s || typeof s !== 'object') return 'INVALID_SERVER';
  if (!isSlug(s.id)) return 'INVALID_ID';
  if (typeof s.name !== 'string' || !s.name.trim()) return 'INVALID_NAME';
  if (typeof s.country !== 'string' || !s.country.trim()) return 'INVALID_COUNTRY';
  if (typeof s.countryFa !== 'string' || !s.countryFa.trim()) return 'INVALID_COUNTRY';
  if (!Array.isArray(s.protocols) || !s.protocols.length || s.protocols.some((p) => !ALLOWED_PROTOCOLS.includes(p))) return 'INVALID_PROTOCOLS';
  if (s.city != null && (typeof s.city !== 'string' || s.city.length > 100)) return 'INVALID_CITY';
  if (s.note != null && (typeof s.note !== 'string' || s.note.length > 500)) return 'INVALID_NOTE';
  if (!['online', 'offline', 'maintenance'].includes(s.status)) return 'INVALID_STATUS';
  if (!isInt(s.capacity) || s.capacity < 0) return 'INVALID_CAPACITY';
  if (typeof s.published !== 'boolean') return 'INVALID_PUBLISHED';
  return null;
}
export function validateConfigPlan(p) {
  if (!p || typeof p !== 'object') return 'INVALID_PLAN';
  if (!isSlug(p.id)) return 'INVALID_ID';
  if (typeof p.nameFa !== 'string' || !p.nameFa.trim()) return 'INVALID_NAME';
  if (typeof p.nameEn !== 'string' || !p.nameEn.trim()) return 'INVALID_NAME';
  if (typeof p.icon !== 'string' || !p.icon.trim()) return 'INVALID_ICON';
  if (p.serviceType !== 'vpn') return 'INVALID_SERVICE_TYPE';
  if (!Array.isArray(p.locationIds)) return 'INVALID_LOCATIONS';
  if (typeof p.available !== 'boolean' || typeof p.published !== 'boolean') return 'INVALID_PUBLISHED';
  if (p.locationMode != null && !['all', 'selected', 'none'].includes(p.locationMode)) return 'INVALID_LOCATION_MODE';
  if (!isInt(p.maxDevices) || p.maxDevices < 1) return 'INVALID_MAX_DEVICES';
  return null;
}
export function validateDurationOption(d) {
  if (!d || typeof d !== 'object') return 'INVALID_DURATION';
  if (!isSlug(d.id)) return 'INVALID_ID';
  if (!isSlug(d.planId)) return 'INVALID_PLAN';
  if (!ALLOWED_DURATIONS_DAYS.includes(d.durationDays)) return 'INVALID_DURATION_DAYS';
  if (typeof d.popular !== 'boolean' || typeof d.active !== 'boolean') return 'INVALID_FLAGS';
  return null;
}
export function validateVolumeOption(v) {
  if (!v || typeof v !== 'object') return 'INVALID_VOLUME';
  if (!isSlug(v.id)) return 'INVALID_ID';
  if (!isSlug(v.planId)) return 'INVALID_PLAN';
  if (!ALLOWED_VOLUMES_GB.includes(v.volumeGb)) return 'INVALID_VOLUME_GB';
  if (!VOLUME_TIERS.includes(v.tier)) return 'INVALID_TIER';
  if (typeof v.active !== 'boolean') return 'INVALID_FLAGS';
  return null;
}
export function validatePricingRule(r) {
  if (!r || typeof r !== 'object') return 'INVALID_RULE';
  if (!isSlug(r.id)) return 'INVALID_ID';
  if (!isSlug(r.planId)) return 'INVALID_PLAN';
  if (!ALLOWED_VOLUMES_GB.includes(r.volumeGb)) return 'INVALID_VOLUME_GB';
  if (!ALLOWED_DURATIONS_DAYS.includes(r.durationDays)) return 'INVALID_DURATION_DAYS';
  if (r.location !== null && !isSlug(r.location)) return 'INVALID_LOCATION';
  if (!isInt(r.priceToman) || r.priceToman <= 0) return 'INVALID_PRICE';
  if (r.originalPriceToman != null && (!isInt(r.originalPriceToman) || r.originalPriceToman < r.priceToman)) return 'INVALID_ORIGINAL_PRICE';
  if (typeof r.active !== 'boolean') return 'INVALID_FLAGS';
  if (r.validFrom != null && !isInt(r.validFrom)) return 'INVALID_VALIDITY';
  if (r.validUntil != null && (!isInt(r.validUntil) || (r.validFrom != null && r.validUntil <= r.validFrom))) return 'INVALID_VALIDITY';
  return null;
}
// Config link validation: only a known protocol URI, capped length.
// Never trust a link an admin pastes without this check.
export function validateConfigLink(link) {
  if (typeof link !== 'string' || !link.trim()) return { ok: false, code: 'INVALID_CONFIG_LINK' };
  const l = link.trim();
  if (l.length > 4000) return { ok: false, code: 'INVALID_CONFIG_LINK' };
  const scheme = ALLOWED_CONFIG_SCHEMES.find((s) => l.startsWith(s));
  if (!scheme) return { ok: false, code: 'INVALID_CONFIG_LINK' };
  const protocol = scheme === 'ss://' ? 'shadowsocks' : scheme === 'hy2://' ? 'hysteria2' : scheme.slice(0, -3);
  return { ok: true, protocol };
}

// ---- Catalog reads (display paths; fail-soft, never throw) ----
export const getConfigServers = () => loadArr(CFG_SERVERS_KEY);
export const getConfigPlans = () => loadArr(CFG_PLANS_KEY);
export const getConfigDurations = () => loadArr(CFG_DURATIONS_KEY);
export const getConfigVolumes = () => loadArr(CFG_VOLUMES_KEY);
export const getPricingRules = () => loadArr(CFG_PRICING_KEY);
export async function getConfigServer(id) {
  return (await getConfigServers()).find((s) => s.id === id) ?? null;
}
export async function getConfigPlan(id) {
  return (await getConfigPlans()).find((p) => p.id === id) ?? null;
}
export async function getConfigFlags() {
  try {
    const v = await kv.get(CFG_FLAGS_KEY);
    if (v && typeof v === 'object') return { configSales: v.configSales === true, messageFa: v.messageFa ?? '', messageEn: v.messageEn ?? '' };
  } catch { /* fall through to default */ }
  return { configSales: false, messageFa: '', messageEn: '' };
}
export const ruleIsLive = (r, now) =>
  r.active === true && (r.validFrom == null || r.validFrom <= now) && (r.validUntil == null || r.validUntil > now);
// Active pricing rule for one combination. A location-specific rule beats
// a generic (location null) rule; ties break by latest update.
export function findPricingRule(rules, planId, volumeGb, durationDays, location, now = nowMs()) {
  const live = (rules ?? []).filter((r) => ruleIsLive(r, now) && r.planId === planId
    && r.volumeGb === volumeGb && r.durationDays === durationDays
    && (r.location === null || r.location === location));
  live.sort((a, b) => ((b.location ? 1 : 0) - (a.location ? 1 : 0)) || ((b.updatedAt ?? 0) - (a.updatedAt ?? 0)));
  return live[0] ?? null;
}
export function freeCapacity(server) {
  return Math.max(0, (server.capacity ?? 0) - (server.reservedCount ?? 0) - (server.activeCount ?? 0));
}
// Customer-facing catalog: published plans, active options, live rules,
// online servers with a free slot. No secrets live in any of these records.
export async function getConfigCatalog(now = nowMs()) {
  const [flags, plans, durations, volumes, rules, servers] = await Promise.all([
    getConfigFlags(), getConfigPlans(), getConfigDurations(), getConfigVolumes(), getPricingRules(), getConfigServers(),
  ]);
  const livePlans = plans.filter((p) => p.published === true && p.available === true);
  const planIds = new Set(livePlans.map((p) => p.id));
  return {
    salesEnabled: flags.configSales === true,
    messageFa: flags.messageFa ?? '', messageEn: flags.messageEn ?? '',
    plans: livePlans,
    durations: durations.filter((d) => d.active === true && planIds.has(d.planId)),
    volumes: volumes.filter((v) => v.active === true && planIds.has(v.planId)),
    pricingRules: rules.filter((r) => ruleIsLive(r, now) && planIds.has(r.planId)),
    servers: servers.filter((s) => s.published === true && s.status === 'online' && freeCapacity(s) > 0),
  };
}
export async function pricedCombinations(planId, now = nowMs()) {
  const rules = (await getPricingRules()).filter((r) => ruleIsLive(r, now) && r.planId === planId);
  return rules.map((r) => ({ volumeGb: r.volumeGb, durationDays: r.durationDays, location: r.location, priceToman: r.priceToman, originalPriceToman: r.originalPriceToman ?? null }));
}

// ---- Server-side selection validation (the single source of truth) ----
// Input shape: { planId, volumeGb, durationDays, location } where location
// is a server id. Any price/discount the caller sends is ignored.
export async function validateConfigSelection(selection, now = nowMs()) {
  const flags = await getConfigFlags();
  if (flags.configSales !== true) return { ok: false, code: 'SALES_DISABLED' };
  const sel = selection ?? {};
  const plan = await getConfigPlan(sel.planId);
  if (!plan) return { ok: false, code: 'PLAN_NOT_FOUND' };
  if (plan.published !== true || plan.available !== true) return { ok: false, code: 'PLAN_UNAVAILABLE' };
  const durations = await getConfigDurations();
  const duration = durations.find((d) => d.planId === plan.id && d.durationDays === sel.durationDays && d.active === true);
  if (!duration) return { ok: false, code: 'DURATION_INVALID' };
  const volumes = await getConfigVolumes();
  const volume = volumes.find((v) => v.planId === plan.id && v.volumeGb === sel.volumeGb && v.active === true);
  if (!volume) return { ok: false, code: 'VOLUME_INVALID' };
  const server = await getConfigServer(sel.location);
  if (!server) return { ok: false, code: 'LOCATION_INVALID' };
  if (!configPlanLocationIds(plan, await getConfigServers()).includes(server.id)) return { ok: false, code: 'LOCATION_INVALID' };
  if (server.published !== true || server.status !== 'online') return { ok: false, code: 'SERVER_OFFLINE' };
  const rule = findPricingRule(await getPricingRules(), plan.id, sel.volumeGb, sel.durationDays, server.id, now);
  if (!rule) return { ok: false, code: 'NOT_PRICED' };
  if (freeCapacity(server) <= 0) return { ok: false, code: 'NO_CAPACITY' };
  return { ok: true, plan, duration, volume, server, rule, priceToman: rule.priceToman, originalPriceToman: rule.originalPriceToman ?? null, discountToman: 0 };
}
export function validateConfigPaymentMethod(method) {
  if (!CONFIG_PAYMENT_METHODS.includes(method)) return { ok: false, code: 'INVALID_PAYMENT_METHOD' };
  if (method === 'card' && !cardGozarConfigured()) return { ok: false, code: 'CARD_NOT_CONFIGURED' };
  return { ok: true };
}

// ---- Admin catalog writes (admin only; every write is audit-logged) ----
async function upsertInto(key, record, cap, adminId, action) {
  if (!isAdmin(adminId)) return { ok: false, code: 'FORBIDDEN' };
  const list = await loadArr(key);
  const i = list.findIndex((x) => x.id === record.id);
  const now = nowMs();
  const saved = { ...record, updatedAt: now, ...(i < 0 ? { createdAt: now } : { createdAt: list[i].createdAt ?? now }) };
  if (i >= 0) list[i] = saved; else list.unshift(saved);
  try { await saveArr(key, list, cap); } catch { return { ok: false, code: 'STORE_ERROR' }; }
  await auditLog(action, adminId, { id: record.id }).catch(() => {});
  return { ok: true, record: saved };
}
export async function upsertConfigServer(adminId, server) {
  const err = validateConfigServer(server);
  if (err) return { ok: false, code: err };
  const prev = await getConfigServer(server.id);
  // Counts are server-managed: an admin upsert must never rewrite them.
  const rec = { ...server, reservedCount: prev?.reservedCount ?? 0, activeCount: prev?.activeCount ?? 0 };
  return upsertInto(CFG_SERVERS_KEY, rec, MAX_SERVERS, adminId, 'config.server.upsert');
}
export async function upsertConfigPlan(adminId, plan) {
  const err = validateConfigPlan(plan);
  if (err) return { ok: false, code: err };
  return upsertInto(CFG_PLANS_KEY, plan, MAX_PLANS, adminId, 'config.plan.upsert');
}
export async function upsertDurationOption(adminId, opt) {
  const err = validateDurationOption(opt);
  if (err) return { ok: false, code: err };
  return upsertInto(CFG_DURATIONS_KEY, opt, MAX_PLANS * 4, adminId, 'config.duration.upsert');
}
export async function upsertVolumeOption(adminId, opt) {
  const err = validateVolumeOption(opt);
  if (err) return { ok: false, code: err };
  return upsertInto(CFG_VOLUMES_KEY, opt, MAX_PLANS * 10, adminId, 'config.volume.upsert');
}
export async function upsertPricingRule(adminId, rule) {
  const err = validatePricingRule(rule);
  if (err) return { ok: false, code: err };
  return upsertInto(CFG_PRICING_KEY, rule, MAX_PLANS * 40, adminId, 'config.pricing.upsert');
}
export async function setConfigFlags(adminId, patch) {
  if (!isAdmin(adminId)) return { ok: false, code: 'FORBIDDEN' };
  const cur = await getConfigFlags();
  const next = {
    configSales: patch.configSales === undefined ? cur.configSales : patch.configSales === true,
    messageFa: typeof patch.messageFa === 'string' ? patch.messageFa.slice(0, 500) : cur.messageFa,
    messageEn: typeof patch.messageEn === 'string' ? patch.messageEn.slice(0, 500) : cur.messageEn,
  };
  try { await kv.set(CFG_FLAGS_KEY, next); } catch { return { ok: false, code: 'STORE_ERROR' }; }
  await auditLog('config.flags.set', adminId, { configSales: next.configSales }).catch(() => {});
  return { ok: true, flags: next };
}

// ---- Orders ----
// Orders carry no secret: the config link lives only on UserService.
export function configOrderSummary(o) {
  if (!o) return null;
  return {
    id: o.id, userId: o.userId, username: o.username ?? null, planId: o.selection?.planId ?? null,
    planNameFa: o.selection?.planNameFa ?? null, volumeGb: o.selection?.volumeGb ?? null,
    durationDays: o.selection?.durationDays ?? null, location: o.selection?.location ?? null,
    priceToman: o.selection?.priceToman ?? null, status: o.status, paymentMethod: o.paymentMethod ?? null,
    serviceId: o.serviceId ?? null, renewalOfServiceId: o.renewalOfServiceId ?? null,
    createdAt: o.createdAt, paidAt: o.paidAt ?? null, deliveredAt: o.deliveredAt ?? null,
  };
}
export async function getConfigOrder(userId, orderId) {
  return (await loadArr(userOrdersKey(userId))).find((o) => o.id === orderId) ?? null;
}
export async function listConfigOrders(userId) {
  return loadArr(userOrdersKey(userId));
}
export async function listAllConfigOrders(limit = 50) {
  return (await loadArr(CFG_ORDERS_KEY)).slice(0, limit);
}
export async function findConfigOrder(orderId) {
  return (await loadArr(CFG_ORDERS_KEY)).find((o) => o.id === orderId) ?? null;
}
async function indexConfigOrder(order) {
  try {
    const list = await loadArr(CFG_ORDERS_KEY);
    const s = configOrderSummary(order);
    const i = list.findIndex((o) => o.id === order.id);
    if (i >= 0) list[i] = s; else list.unshift(s);
    await saveArr(CFG_ORDERS_KEY, list, MAX_ADMIN_CFG);
    return true;
  } catch { return false; /* index is best-effort; per-user record is source of truth */ }
}
async function saveConfigOrder(order) {
  const list = await loadArrStrict(userOrdersKey(order.userId));
  const i = list.findIndex((o) => o.id === order.id);
  if (i >= 0) list[i] = order; else list.unshift(order);
  await saveArr(userOrdersKey(order.userId), list, MAX_CFG_ORDERS);
  await indexConfigOrder(order);
  return order;
}
const appendTimeline = (o, event, status) => {
  o.timeline = [...(o.timeline ?? []), { at: nowMs(), event, status: status ?? o.status }].slice(-50);
  o.updatedAt = nowMs();
};
// Reserve one server slot. Caller must hold the server lock.
async function reserveSlot(serverId) {
  const list = await loadArrStrict(CFG_SERVERS_KEY);
  const i = list.findIndex((s) => s.id === serverId);
  if (i < 0) return { ok: false, code: 'LOCATION_INVALID' };
  if (freeCapacity(list[i]) <= 0) return { ok: false, code: 'NO_CAPACITY' };
  list[i] = { ...list[i], reservedCount: (list[i].reservedCount ?? 0) + 1, updatedAt: nowMs() };
  await saveArr(CFG_SERVERS_KEY, list, MAX_SERVERS);
  return { ok: true, server: list[i] };
}
// Release one reserved slot (cancel / expiry / refund before delivery).
async function releaseReservedSlot(serverId) {
  try {
    const list = await loadArrStrict(CFG_SERVERS_KEY);
    const i = list.findIndex((s) => s.id === serverId);
    if (i < 0) return false;
    list[i] = { ...list[i], reservedCount: Math.max(0, (list[i].reservedCount ?? 0) - 1), updatedAt: nowMs() };
    await saveArr(CFG_SERVERS_KEY, list, MAX_SERVERS);
    return true;
  } catch { return false; }
}
// Convert a reserved slot into an active one (delivery).
async function convertReservedToActive(serverId) {
  try {
    const list = await loadArrStrict(CFG_SERVERS_KEY);
    const i = list.findIndex((s) => s.id === serverId);
    if (i < 0) return false;
    list[i] = {
      ...list[i],
      reservedCount: Math.max(0, (list[i].reservedCount ?? 0) - 1),
      activeCount: (list[i].activeCount ?? 0) + 1,
      updatedAt: nowMs(),
    };
    await saveArr(CFG_SERVERS_KEY, list, MAX_SERVERS);
    return true;
  } catch { return false; }
}
// Take one active slot (restore). Fails closed when the server is full.
async function takeActiveSlot(serverId) {
  try {
    const list = await loadArrStrict(CFG_SERVERS_KEY);
    const i = list.findIndex((s) => s.id === serverId);
    if (i < 0) return { ok: false, code: 'LOCATION_INVALID' };
    if (freeCapacity(list[i]) <= 0) return { ok: false, code: 'NO_CAPACITY' };
    list[i] = { ...list[i], activeCount: (list[i].activeCount ?? 0) + 1, updatedAt: nowMs() };
    await saveArr(CFG_SERVERS_KEY, list, MAX_SERVERS);
    return { ok: true, server: list[i] };
  } catch { return { ok: false, code: 'STORE_ERROR' }; }
}
// Release one active slot (revoke / refund after delivery / expiry).
async function releaseActiveSlot(serverId) {
  try {
    const list = await loadArrStrict(CFG_SERVERS_KEY);
    const i = list.findIndex((s) => s.id === serverId);
    if (i < 0) return false;
    list[i] = { ...list[i], activeCount: Math.max(0, (list[i].activeCount ?? 0) - 1), updatedAt: nowMs() };
    await saveArr(CFG_SERVERS_KEY, list, MAX_SERVERS);
    return true;
  } catch { return false; }
}

// Create a config order: validate everything first, then reserve the
// slot, then persist. The price comes from the admin rule only — a
// price/discount sent by the caller is ignored.
export async function createConfigOrder(user, selection, opts = {}) {
  const l = await withLock(`cfg:user:${user.id}:orders`, () => createConfigOrderInner(user, selection, opts), { retries: 25 });
  return l.ok ? l.value : { ok: false, code: 'LOCKED' };
}
async function createConfigOrderInner(user, selection, opts = {}) {
  const now = nowMs();
  const method = opts.paymentMethod ?? null;
  if (method !== null) {
    const pm = validateConfigPaymentMethod(method);
    if (!pm.ok) return { ok: false, code: pm.code };
  }
  const key = typeof opts.idempotencyKey === 'string' && opts.idempotencyKey ? opts.idempotencyKey.slice(0, 128) : null;
  let orders;
  try { orders = await loadArrStrict(userOrdersKey(user.id)); } catch { return { ok: false, code: 'STORE_ERROR' }; }
  // Idempotency: the same key returns the same live order, never a second
  // order and never a second reservation.
  if (key) {
    const dup = orders.find((o) => o.idempotencyKey === key && !['cancelled', 'expired', 'rejected', 'refunded'].includes(o.status));
    if (dup) return { ok: true, order: dup, duplicate: true };
  }
  const v = await validateConfigSelection(selection, now);
  if (!v.ok) return { ok: false, code: v.code };
  // Reserve the slot under the server lock (lock order: user, then server).
  // reserveSlot writes to KV and can throw on a write failure: never let
  // that escape as an unhandled exception — fail closed as STORE_ERROR.
  let reserved;
  try {
    reserved = await withLock(`cfg:server:${v.server.id}`, () => reserveSlot(v.server.id), { retries: 25 });
  } catch { return { ok: false, code: 'STORE_ERROR' }; }
  if (!reserved.ok || !reserved.value?.ok) return { ok: false, code: reserved.ok ? reserved.value.code : 'LOCKED' };
  const order = {
    id: randomId('CG'),
    userId: user.id,
    username: user.username ?? null,
    // Immutable purchase snapshot: later catalog/price changes never
    // rewrite what this customer selected or the price they agreed to.
    selection: {
      planId: v.plan.id, planNameFa: v.plan.nameFa, planNameEn: v.plan.nameEn,
      volumeGb: v.volume.volumeGb, tier: v.volume.tier, durationDays: v.duration.durationDays,
      location: v.server.id, country: v.server.country, countryFa: v.server.countryFa,
      priceToman: v.priceToman, originalPriceToman: v.originalPriceToman, discountToman: 0,
      pricingRuleId: v.rule.id, priceLockedAt: now,
    },
    paymentMethod: method,
    stars: null, telegramPaymentChargeId: null,
    status: 'pending_payment',
    serviceId: null, renewalOfServiceId: opts.renewalOfServiceId ?? null,
    idempotencyKey: key,
    adminNote: null,
    timeline: [{ at: now, event: 'created', status: 'pending_payment' }],
    createdAt: now, expiresAt: now + PENDING_TTL_MS, updatedAt: now,
  };
  try {
    await saveConfigOrder(order);
  } catch {
    await releaseReservedSlot(v.server.id); // never hold a slot for a failed order
    return { ok: false, code: 'STORE_ERROR' };
  }
  await journal({ id: order.id, type: 'config_order', status: 'started', userId: user.id, totalToman: v.priceToman, steps: [{ at: now, step: 'created' }] }).catch(() => {});
  return { ok: true, order };
}

// ---- Payment (existing rails only) ----
// Wallet payment: the amount is the order snapshot's priceToman. The
// debit is idempotent by ref (order id), so a retry never charges twice.
export async function payConfigOrderWithWallet(userId, orderId) {
  const l = await withLock(`cfg:order:${orderId}`, () => payConfigOrderWithWalletInner(userId, orderId));
  return l.ok ? l.value : { ok: false, code: 'LOCKED' };
}
async function payConfigOrderWithWalletInner(userId, orderId) {
  let order;
  try { order = await getConfigOrder(userId, orderId); } catch { return { ok: false, code: 'STORE_ERROR' }; }
  if (!order) return { ok: false, code: 'NOT_FOUND' };
  if (order.status === 'pending_fulfillment' || order.status === 'active') return { ok: true, order, already: true };
  if (order.status !== 'pending_payment') return { ok: false, code: 'NOT_PAYABLE' };
  const price = order.selection?.priceToman;
  if (!isInt(price) || price <= 0) return { ok: false, code: 'NOT_PRICED' };
  const wallet = await getWallet(userId);
  if (wallet.error) return { ok: false, code: 'WALLET_ERROR' };
  if (wallet.locked) return { ok: false, code: 'WALLET_LOCKED' };
  if (wallet.balance < price) return { ok: false, code: 'INSUFFICIENT', totalToman: price, balance: wallet.balance };
  const balance = await debitWallet(userId, price, order.id);
  if (balance == null) return { ok: false, code: 'INSUFFICIENT', totalToman: price };
  order.status = 'pending_fulfillment';
  order.paymentMethod = 'wallet';
  order.paidAt = nowMs();
  appendTimeline(order, 'paid:wallet', 'pending_fulfillment');
  try { await saveConfigOrder(order); }
  catch {
    // Money moved but the order did not: compensate once (idempotent by ref).
    const refunded = await refundWallet(userId, price, `${order.id}:refund`);
    return { ok: false, code: 'PAYMENT_FAILED', compensationFailed: refunded == null };
  }
  await journal({ id: order.id, type: 'config_order', status: 'done', userId, steps: [{ at: nowMs(), step: 'paid', method: 'wallet' }] }).catch(() => {});
  return { ok: true, order, balance };
}
// Confirm payment from the other rails. Manual confirmation is admin-only
// (this is what /paid will call). Stars needs a real charge id claimed
// exactly once. Card is refused while CardGozar is unconfigured.
export async function markConfigOrderPaid(userId, orderId, { method, telegramPaymentChargeId = null, actorId = null } = {}) {
  const l = await withLock(`cfg:order:${orderId}`, () => markConfigOrderPaidInner(userId, orderId, { method, telegramPaymentChargeId, actorId }));
  return l.ok ? l.value : { ok: false, code: 'LOCKED' };
}
async function markConfigOrderPaidInner(userId, orderId, { method, telegramPaymentChargeId, actorId }) {
  if (method === 'wallet') return { ok: false, code: 'USE_WALLET_CHECKOUT' };
  const pm = validateConfigPaymentMethod(method);
  if (!pm.ok) return { ok: false, code: pm.code };
  if (method === 'manual' && !isAdmin(actorId)) return { ok: false, code: 'FORBIDDEN' };
  let order;
  try { order = await getConfigOrder(userId, orderId); } catch { return { ok: false, code: 'STORE_ERROR' }; }
  if (!order) return { ok: false, code: 'NOT_FOUND' };
  if (order.status === 'pending_fulfillment' || order.status === 'active') return { ok: true, order, already: true };
  if (order.status !== 'pending_payment') return { ok: false, code: 'NOT_PAYABLE' };
  if (method === 'stars') {
    if (!telegramPaymentChargeId || typeof telegramPaymentChargeId !== 'string') return { ok: false, code: 'CHARGE_MISSING' };
    if (!await claimChargeId(telegramPaymentChargeId, order.id)) return { ok: false, code: 'DUPLICATE_CHARGE' };
    order.telegramPaymentChargeId = telegramPaymentChargeId;
  }
  order.status = 'pending_fulfillment';
  order.paymentMethod = method;
  order.paidAt = nowMs();
  appendTimeline(order, `paid:${method}`, 'pending_fulfillment');
  try { await saveConfigOrder(order); }
  catch { return { ok: false, code: 'STORE_ERROR' }; }
  await journal({ id: order.id, type: 'config_order', status: 'done', userId, steps: [{ at: nowMs(), step: 'paid', method }] }).catch(() => {});
  return { ok: true, order };
}

// ---- Services ----
export function configServiceSummary(s) {
  if (!s) return null;
  // The config link is NEVER part of a summary.
  const { configLink, ...rest } = s;
  void configLink;
  return {
    id: rest.id, userId: rest.userId, orderId: rest.orderId, planId: rest.planId,
    serverId: rest.serverId, location: rest.location ?? null,
    activatedAt: rest.activatedAt, expiresAt: rest.expiresAt,
    volumeGbInitial: rest.volumeGbInitial, volumeGbUsed: rest.volumeGbUsed, volumeGbRemaining: rest.volumeGbRemaining,
    status: rest.status, usageAvailable: rest.usageAvailable === true,
    renewalCount: rest.renewalCount ?? 0, createdAt: rest.createdAt,
  };
}
export async function getConfigService(userId, serviceId) {
  return (await loadArr(userServicesKey(userId))).find((s) => s.id === serviceId) ?? null;
}
export async function listConfigServices(userId) {
  return (await loadArr(userServicesKey(userId))).map(configServiceSummary);
}
export async function listAllConfigServices(limit = 50) {
  return (await loadArr(CFG_SERVICES_KEY)).slice(0, limit);
}
async function indexConfigService(service) {
  try {
    const list = await loadArr(CFG_SERVICES_KEY);
    const s = configServiceSummary(service);
    const i = list.findIndex((x) => x.id === service.id);
    if (i >= 0) list[i] = s; else list.unshift(s);
    await saveArr(CFG_SERVICES_KEY, list, MAX_ADMIN_CFG);
    return true;
  } catch { return false; /* index is best-effort */ }
}
async function saveConfigService(service) {
  const list = await loadArrStrict(userServicesKey(service.userId));
  const i = list.findIndex((s) => s.id === service.id);
  if (i >= 0) list[i] = service; else list.unshift(service);
  await saveArr(userServicesKey(service.userId), list, MAX_CFG_SERVICES);
  await indexConfigService(service);
  return service;
}
// The ONLY function that returns the config secret: owner + active only.
export async function getPrivateConfig(userId, serviceId) {
  let service;
  try { service = await getConfigService(userId, serviceId); } catch { return { ok: false, code: 'STORE_ERROR' }; }
  if (!service) return { ok: false, code: 'NOT_FOUND' };
  if (service.userId !== userId) return { ok: false, code: 'NOT_FOUND' };
  if (service.status !== 'active') return { ok: false, code: 'NOT_ACTIVE' };
  if (typeof service.configLink !== 'string' || !service.configLink) return { ok: false, code: 'NO_CONFIG' };
  return { ok: true, configLink: service.configLink, protocol: service.protocol ?? null, expiresAt: service.expiresAt, volumeGbRemaining: service.volumeGbRemaining };
}

// ---- Manual delivery (admin only; the only delivery path in Phase 2) ----
export async function deliverConfigOrder(adminId, userId, orderId, configLink = null) {
  const l = await withLock(`cfg:order:${orderId}`, () => deliverConfigOrderInner(adminId, userId, orderId, configLink));
  return l.ok ? l.value : { ok: false, code: 'LOCKED' };
}
async function deliverConfigOrderInner(adminId, userId, orderId, configLink) {
  if (!isAdmin(adminId)) return { ok: false, code: 'FORBIDDEN' };
  let order;
  try { order = await getConfigOrder(userId, orderId); } catch { return { ok: false, code: 'STORE_ERROR' }; }
  if (!order) return { ok: false, code: 'NOT_FOUND' };
  // Idempotent delivery: an already-delivered order returns its service.
  if (order.status === 'active' && order.serviceId) {
    const existing = await getConfigService(userId, order.serviceId).catch(() => null);
    if (existing) return { ok: true, order, service: configServiceSummary(existing), already: true };
  }
  if (order.status !== 'pending_fulfillment') return { ok: false, code: 'NOT_DELIVERABLE' };
  const now = nowMs();
  const sel = order.selection ?? {};
  // Renewal: extend the same service; no new link is needed (the existing
  // link keeps working). A valid link, if given, rotates the stored one.
  if (order.renewalOfServiceId) {
    let service;
    try { service = await getConfigService(userId, order.renewalOfServiceId); } catch { return { ok: false, code: 'STORE_ERROR' }; }
    if (!service) return { ok: false, code: 'SERVICE_NOT_FOUND' };
    if (service.status !== 'active' && service.status !== 'expired') return { ok: false, code: 'SERVICE_NOT_RENEWABLE' };
    let linkCheck = null;
    if (configLink != null) {
      linkCheck = validateConfigLink(configLink);
      if (!linkCheck.ok) return { ok: false, code: linkCheck.code };
    }
    const wasExpired = service.status === 'expired';
    service.expiresAt = Math.max(service.expiresAt ?? now, now) + (sel.durationDays ?? 30) * 86400000;
    service.volumeGbInitial = (service.volumeGbInitial ?? 0) + (sel.volumeGb ?? 0);
    service.volumeGbRemaining = (service.volumeGbRemaining ?? 0) + (sel.volumeGb ?? 0);
    service.renewalCount = (service.renewalCount ?? 0) + 1;
    service.status = 'active';
    if (linkCheck) { service.configLink = configLink.trim(); service.protocol = linkCheck.protocol; }
    service.timeline = [...(service.timeline ?? []), { at: now, event: 'renewed', orderId: order.id }].slice(-50);
    service.updatedAt = now;
    order.status = 'active';
    order.serviceId = service.id;
    order.deliveredAt = now;
    appendTimeline(order, 'delivered:renewal', 'active');
    try {
      await saveConfigService(service);
      await saveConfigOrder(order);
    } catch { return { ok: false, code: 'STORE_ERROR' }; }
    // Slot accounting: an active service already holds a slot, so the
    // reservation this order made is released; an expired service holds
    // none, so the reservation converts to active.
    if (wasExpired) await withLock(`cfg:server:${sel.location}`, () => convertReservedToActive(sel.location), { retries: 25 }).catch(() => {});
    else await releaseReservedSlot(sel.location);
    await auditLog('config.deliver.renewal', adminId, { orderId: order.id, serviceId: service.id }).catch(() => {});
    await enqueueNotification(userId, `✅ کانفیگت تمدید شد!\n🧾 ${order.id}\n📅 انقضای جدید: ${new Date(service.expiresAt).toISOString().slice(0, 10)}`, `cfg:deliver:${order.id}`).catch(() => {});
    return { ok: true, order, service: configServiceSummary(service), renewed: true };
  }
  // New service: a real config link is required — never fake delivery.
  if (configLink == null) return { ok: false, code: 'CONFIG_LINK_REQUIRED' };
  const linkCheck = validateConfigLink(configLink);
  if (!linkCheck.ok) return { ok: false, code: linkCheck.code };
  const service = {
    id: randomId('CS'),
    userId, orderId: order.id, planId: sel.planId, serverId: sel.location,
    location: sel.location,
    activatedAt: now, expiresAt: now + (sel.durationDays ?? 30) * 86400000,
    volumeGbInitial: sel.volumeGb ?? 0, volumeGbUsed: 0, volumeGbRemaining: sel.volumeGb ?? 0,
    status: 'active', providerId: null,
    configLink: configLink.trim(), protocol: linkCheck.protocol,
    usageAvailable: false, // no pronet-server connection: no real usage data
    renewalCount: 0,
    timeline: [{ at: now, event: 'delivered', orderId: order.id }],
    createdAt: now, updatedAt: now,
  };
  order.status = 'active';
  order.serviceId = service.id;
  order.deliveredAt = now;
  appendTimeline(order, 'delivered', 'active');
  try {
    await saveConfigService(service);
    await saveConfigOrder(order);
  } catch { return { ok: false, code: 'STORE_ERROR' }; }
  // Reservation becomes an active slot. A failure here only desyncs the
  // counter (reconcileConfigServerCapacity repairs it); delivery itself
  // already succeeded and is never rolled back over a counter.
  await withLock(`cfg:server:${sel.location}`, () => convertReservedToActive(sel.location), { retries: 25 }).catch(() => {});
  await auditLog('config.deliver', adminId, { orderId: order.id, serviceId: service.id }).catch(() => {});
  // Notification never contains the link: the user opens My Services.
  await enqueueNotification(userId, `✅ کانفیگت آماده‌ست!\n🧾 ${order.id}\n🛍 ${sel.planNameFa ?? sel.planId}\nبرای دیدن لینک کانفیگ، بخش «سرویس‌های من» رو باز کن.`, `cfg:deliver:${order.id}`).catch(() => {});
  return { ok: true, order, service: configServiceSummary(service) };
}

// Revoke a service (admin only). There is no pronet-server connection, so
// the server-side kill is NOT done here: serverActionRequired tells the
// admin the panel still needs the removal.
export async function revokeConfigService(adminId, userId, serviceId, reason = null) {
  if (!isAdmin(adminId)) return { ok: false, code: 'FORBIDDEN' };
  let service;
  try { service = await getConfigService(userId, serviceId); } catch { return { ok: false, code: 'STORE_ERROR' }; }
  if (!service) return { ok: false, code: 'NOT_FOUND' };
  if (service.status === 'revoked') return { ok: true, service: configServiceSummary(service), already: true, serverActionRequired: true };
  if (service.status !== 'active' && service.status !== 'suspended') return { ok: false, code: 'NOT_REVOKABLE' };
  service.status = 'revoked';
  service.revokedAt = nowMs();
  service.revokeReason = reason ? String(reason).slice(0, 500) : null;
  service.timeline = [...(service.timeline ?? []), { at: nowMs(), event: 'revoked' }].slice(-50);
  service.updatedAt = nowMs();
  try { await saveConfigService(service); } catch { return { ok: false, code: 'STORE_ERROR' }; }
  await releaseActiveSlot(service.serverId);
  await auditLog('config.service.revoke', adminId, { serviceId: service.id, reason: service.revokeReason }).catch(() => {});
  return { ok: true, service: configServiceSummary(service), serverActionRequired: true };
}

// ---- Renewal (a new order for the same plan/volume/location) ----
export async function createConfigRenewalOrder(user, serviceId, durationDays, opts = {}) {
  let service;
  try { service = await getConfigService(user.id, serviceId); } catch { return { ok: false, code: 'STORE_ERROR' }; }
  if (!service) return { ok: false, code: 'NOT_FOUND' };
  if (service.status !== 'active' && service.status !== 'expired') return { ok: false, code: 'SERVICE_NOT_RENEWABLE' };
  const selection = { planId: service.planId, volumeGb: service.volumeGbInitial, durationDays, location: service.serverId };
  return createConfigOrder(user, selection, { ...opts, renewalOfServiceId: service.id });
}

// ---- Refund (admin only; same rules as shop refundOrder) ----
export async function refundConfigOrder(api, adminId, userId, orderId) {
  const l = await withLock(`cfg:order:${orderId}`, () => refundConfigOrderInner(api, adminId, userId, orderId));
  return l.ok ? l.value : { ok: false, code: 'LOCKED' };
}
async function refundConfigOrderInner(api, adminId, userId, orderId) {
  if (!isAdmin(adminId)) return { ok: false, code: 'FORBIDDEN' };
  let order;
  try { order = await getConfigOrder(userId, orderId); } catch { return { ok: false, code: 'STORE_ERROR' }; }
  if (!order) return { ok: false, code: 'NOT_FOUND' };
  if (order.status === 'refunded' || order.refundStatus === 'succeeded') return { ok: true, order, already: true };
  if (order.status !== 'pending_fulfillment' && order.status !== 'active') return { ok: false, code: 'NOT_REFUNDABLE' };
  const attempts = order.refundAttempts ?? [];
  if (attempts.some((a) => a.status === 'started' || a.status === 'unknown')) return { ok: false, code: 'REFUND_OUTCOME_UNKNOWN', order };
  const attempt = { id: randomId('RF'), at: nowMs(), method: order.paymentMethod ?? null, status: 'started' };
  const wasActive = order.status === 'active';
  const serviceId = order.serviceId;
  order.refundStatus = 'processing';
  order.refundAttemptAt = attempt.at;
  order.refundAttempts = [...attempts, attempt].slice(-20);
  try { await saveConfigOrder(order); } catch { return { ok: false, code: 'STORE_ERROR' }; }
  const finishAttempt = async (status, patch = {}) => {
    const fresh = (await getConfigOrder(userId, orderId)) ?? order;
    const list = (fresh.refundAttempts ?? []).map((a) => (a.id === attempt.id ? { ...a, status, finishedAt: nowMs() } : a));
    const updated = { ...fresh, ...patch, refundAttempts: list, updatedAt: nowMs() };
    try { await saveConfigOrder(updated); return updated; } catch { return fresh; }
  };
  const price = order.selection?.priceToman;
  let method = null;
  if (order.paymentMethod === 'stars' && !order.telegramPaymentChargeId) {
    // Stars without a charge id: explicit error, never silently convert
    // the refund into wallet credit.
    const failed = await finishAttempt('failed', { refundStatus: 'failed', refundFailedAt: nowMs() });
    return { ok: false, code: 'STARS_CHARGE_MISSING', order: failed ?? order };
  }
  if (order.paymentMethod === 'stars' && order.telegramPaymentChargeId) {
    if (!api || typeof api.refundStarPayment !== 'function') {
      const failed = await finishAttempt('failed', { refundStatus: 'failed', refundFailedAt: nowMs() });
      return { ok: false, code: 'API_UNAVAILABLE', order: failed ?? order };
    }
    try {
      await api.refundStarPayment({ user_id: userId, telegram_payment_charge_id: order.telegramPaymentChargeId });
      method = 'stars';
    } catch (e) {
      const code = Number(e?.error_code ?? e?.status ?? 0);
      if (code === 429 || (code >= 400 && code < 500)) {
        const failed = await finishAttempt('failed', { refundStatus: 'failed', refundFailedAt: nowMs() });
        return { ok: false, code: 'STARS_REFUND_FAILED', order: failed ?? order };
      }
      const unknown = await finishAttempt('unknown', { refundStatus: 'unknown', refundUnknownAt: nowMs() });
      return { ok: false, code: 'REFUND_OUTCOME_UNKNOWN', order: unknown ?? order };
    }
  } else if (isInt(price) && price > 0) {
    const balance = await refundWallet(userId, price, order.id);
    if (balance == null) {
      const failed = await finishAttempt('failed', { refundStatus: 'failed', refundFailedAt: nowMs() });
      return { ok: false, code: 'WALLET_REFUND_FAILED', order: failed ?? order };
    }
    method = 'wallet';
  } else {
    const failed = await finishAttempt('failed', { refundStatus: 'failed', refundFailedAt: nowMs() });
    return { ok: false, code: 'NO_REFUND_PATH', order: failed ?? order };
  }
  const updated = await finishAttempt('succeeded', {
    status: 'refunded', refundStatus: 'succeeded', refundMethod: method, refundedAt: nowMs(),
  });
  // Capacity + service follow the money: release the slot, revoke the
  // delivered service (a refunded service must stop working).
  if (wasActive && serviceId) {
    try {
      const svc = await getConfigService(userId, serviceId);
      if (svc && svc.status === 'active') {
        svc.status = 'revoked'; svc.revokedAt = nowMs(); svc.revokeReason = 'refunded';
        svc.timeline = [...(svc.timeline ?? []), { at: nowMs(), event: 'revoked:refund' }].slice(-50);
        svc.updatedAt = nowMs();
        await saveConfigService(svc);
      }
    } catch { /* service revoke failure is recorded below; refund already moved */ }
    await releaseActiveSlot(order.selection?.location);
  } else {
    await releaseReservedSlot(order.selection?.location);
  }
  await auditLog('config.order.refund', adminId, { orderId: order.id, method }).catch(() => {});
  return { ok: true, order: updated ?? order, method };
}

// ---- Expiry ----
export async function expireConfigOrdersForUser(userId, now = nowMs()) {
  let orders;
  try { orders = await loadArrStrict(userOrdersKey(userId)); } catch { return { ok: false, code: 'STORE_ERROR', expired: 0, released: 0 }; }
  let expired = 0, released = 0;
  for (const o of orders) {
    if (o.status === 'pending_payment' && now - (o.createdAt ?? 0) > PENDING_TTL_MS) {
      o.status = 'expired'; o.expiredAt = now;
      appendTimeline(o, 'expired', 'expired');
      expired += 1;
      if (await releaseReservedSlot(o.selection?.location)) released += 1;
    }
  }
  if (expired) {
    try { await saveArr(userOrdersKey(userId), orders, MAX_CFG_ORDERS); for (const o of orders.filter((x) => x.status === 'expired')) await indexConfigOrder(o); }
    catch { return { ok: false, code: 'STORE_ERROR', expired: 0, released: 0 }; }
  }
  return { ok: true, expired, released };
}
export async function expireConfigServicesForUser(userId, now = nowMs()) {
  let services;
  try { services = await loadArrStrict(userServicesKey(userId)); } catch { return { ok: false, code: 'STORE_ERROR', expired: 0 }; }
  let expired = 0;
  const newlyExpired = [];
  for (const s of services) {
    if (s.status === 'active' && (s.expiresAt ?? 0) <= now) {
      s.status = 'expired'; s.expiredAt = now;
      s.timeline = [...(s.timeline ?? []), { at: now, event: 'expired' }].slice(-50);
      s.updatedAt = now;
      expired += 1;
      newlyExpired.push(s);
      await releaseActiveSlot(s.serverId);
    }
  }
  if (expired) {
    try {
      await saveArr(userServicesKey(userId), services, MAX_CFG_SERVICES);
      for (const s of services.filter((x) => x.status === 'expired')) await indexConfigService(s);
    } catch { return { ok: false, code: 'STORE_ERROR', expired: 0 }; }
    // Expiration notification (spec §14): once per service, deduped by
    // key, and never carrying the config link.
    for (const s of newlyExpired) {
      await enqueueNotification(userId, `⏳ سرویس کانفیگت منقضی شد.\n🧾 ${s.id}\nبرای تمدید، بخش «سرویس‌های من» رو باز کن.`, `cfg:expired:${s.id}`).catch(() => {});
    }
  }
  return { ok: true, expired };
}
// Sweep for a list of user ids (the caller supplies the ids, e.g. from
// the known-user list; there is no global user scan in this phase).
export async function configExpirySweep(userIds, now = nowMs()) {
  const ids = [...new Set((userIds ?? []).map((u) => u?.id ?? u).filter((x) => x != null))];
  let ordersExpired = 0, servicesExpired = 0, errors = 0;
  for (const uid of ids) {
    const o = await expireConfigOrdersForUser(uid, now);
    const s = await expireConfigServicesForUser(uid, now);
    if (!o.ok || !s.ok) errors += 1;
    ordersExpired += o.expired ?? 0;
    servicesExpired += s.expired ?? 0;
  }
  return { ok: errors === 0, users: ids.length, ordersExpired, servicesExpired, errors, checkedAt: now };
}

// ---- Capacity repair (admin) ----
// Recompute a server's counters from the admin indexes (orders in
// pending_payment/pending_fulfillment reserve a slot; active services
// hold one). Use after any counter desync; never as a hot path.
export async function reconcileConfigServerCapacity(adminId, serverId) {
  if (!isAdmin(adminId)) return { ok: false, code: 'FORBIDDEN' };
  const server = await getConfigServer(serverId);
  if (!server) return { ok: false, code: 'NOT_FOUND' };
  const orders = await loadArr(CFG_ORDERS_KEY);
  const services = await loadArr(CFG_SERVICES_KEY);
  const reserved = orders.filter((o) => o.location === serverId && (o.status === 'pending_payment' || o.status === 'pending_fulfillment')).length;
  const active = services.filter((s) => s.serverId === serverId && s.status === 'active').length;
  const list = await loadArrStrict(CFG_SERVERS_KEY);
  const i = list.findIndex((s) => s.id === serverId);
  if (i < 0) return { ok: false, code: 'NOT_FOUND' };
  list[i] = { ...list[i], reservedCount: reserved, activeCount: active, updatedAt: nowMs() };
  try { await saveArr(CFG_SERVERS_KEY, list, MAX_SERVERS); } catch { return { ok: false, code: 'STORE_ERROR' }; }
  await auditLog('config.server.reconcile', adminId, { serverId, reserved, active }).catch(() => {});
  return { ok: true, server: list[i], reserved, active };
}

// ---- Admin panel (Phase 4): reject / cancel / restore / pricing / order / stats ----
// Reject a manual payment claim: pending_fulfillment -> rejected. The
// reserved slot is released. Reject is NOT a refund: money that already
// moved (wallet / Stars) comes back only through refundConfigOrder.
export async function rejectConfigOrder(adminId, userId, orderId, reason = null) {
  if (!isAdmin(adminId)) return { ok: false, code: 'FORBIDDEN' };
  let order;
  try { order = await getConfigOrder(userId, orderId); } catch { return { ok: false, code: 'STORE_ERROR' }; }
  if (!order) return { ok: false, code: 'NOT_FOUND' };
  if (order.status === 'rejected') return { ok: true, order, already: true };
  if (order.status !== 'pending_fulfillment') return { ok: false, code: 'NOT_REJECTABLE' };
  order.status = 'rejected';
  order.rejectedAt = nowMs();
  order.adminNote = reason ? String(reason).slice(0, 500) : null;
  appendTimeline(order, 'rejected', 'rejected');
  try { await saveConfigOrder(order); } catch { return { ok: false, code: 'STORE_ERROR' }; }
  await releaseReservedSlot(order.selection?.location);
  await auditLog('config.order.reject', adminId, { orderId: order.id }).catch(() => {});
  return { ok: true, order };
}
// Cancel an unpaid order: pending_payment -> cancelled. The reserved
// slot is released; nothing was charged yet.
export async function cancelConfigOrder(adminId, userId, orderId, reason = null) {
  if (!isAdmin(adminId)) return { ok: false, code: 'FORBIDDEN' };
  let order;
  try { order = await getConfigOrder(userId, orderId); } catch { return { ok: false, code: 'STORE_ERROR' }; }
  if (!order) return { ok: false, code: 'NOT_FOUND' };
  if (order.status === 'cancelled') return { ok: true, order, already: true };
  if (order.status !== 'pending_payment') return { ok: false, code: 'NOT_CANCELLABLE' };
  order.status = 'cancelled';
  order.cancelledAt = nowMs();
  order.adminNote = reason ? String(reason).slice(0, 500) : null;
  appendTimeline(order, 'cancelled', 'cancelled');
  try { await saveConfigOrder(order); } catch { return { ok: false, code: 'STORE_ERROR' }; }
  await releaseReservedSlot(order.selection?.location);
  await auditLog('config.order.cancel', adminId, { orderId: order.id }).catch(() => {});
  return { ok: true, order };
}
// Restore a revoked service: revoked -> active, only while it has not
// expired and its server is online with a free slot. The restored service
// takes a real active slot; an expired service is never revived.
export async function restoreConfigService(adminId, userId, serviceId) {
  if (!isAdmin(adminId)) return { ok: false, code: 'FORBIDDEN' };
  let service;
  try { service = await getConfigService(userId, serviceId); } catch { return { ok: false, code: 'STORE_ERROR' }; }
  if (!service) return { ok: false, code: 'NOT_FOUND' };
  if (service.status === 'active') return { ok: true, service: configServiceSummary(service), already: true };
  if (service.status !== 'revoked') return { ok: false, code: 'NOT_REVOKABLE' };
  if ((service.expiresAt ?? 0) <= nowMs()) return { ok: false, code: 'SERVICE_EXPIRED' };
  const server = await getConfigServer(service.serverId);
  if (!server || server.published !== true || server.status !== 'online') return { ok: false, code: 'SERVER_OFFLINE' };
  if (freeCapacity(server) <= 0) return { ok: false, code: 'NO_CAPACITY' };
  const taken = await withLock(`cfg:server:${server.id}`, () => takeActiveSlot(server.id), { retries: 25 });
  if (!taken.ok || !taken.value?.ok) return { ok: false, code: taken.ok ? taken.value.code : 'LOCKED' };
  service.status = 'active';
  service.restoredAt = nowMs();
  service.revokeReason = null;
  service.timeline = [...(service.timeline ?? []), { at: nowMs(), event: 'restored' }].slice(-50);
  service.updatedAt = nowMs();
  try { await saveConfigService(service); }
  catch { await releaseActiveSlot(service.serverId); return { ok: false, code: 'STORE_ERROR' }; }
  await auditLog('config.service.restore', adminId, { serviceId: service.id }).catch(() => {});
  return { ok: true, service: configServiceSummary(service) };
}
// Delete one pricing rule (admin only). Removing the last rule for a
// combination makes it unbuyable (NOT_PRICED), never zero-priced.
export async function removePricingRule(adminId, ruleId) {
  if (!isAdmin(adminId)) return { ok: false, code: 'FORBIDDEN' };
  const list = await loadArr(CFG_PRICING_KEY);
  const i = list.findIndex((r) => r.id === ruleId);
  if (i < 0) return { ok: false, code: 'NOT_FOUND' };
  const [removed] = list.splice(i, 1);
  try { await saveArr(CFG_PRICING_KEY, list, MAX_PLANS * 40); } catch { return { ok: false, code: 'STORE_ERROR' }; }
  await auditLog('config.pricing.remove', adminId, { id: ruleId }).catch(() => {});
  return { ok: true, rule: removed };
}
// Move a plan up/down in display order (the stored array order is the
// catalog order). Editing a plan never reorders it.
export async function moveConfigPlan(adminId, planId, direction) {
  if (!isAdmin(adminId)) return { ok: false, code: 'FORBIDDEN' };
  if (direction !== 'up' && direction !== 'down') return { ok: false, code: 'INVALID_DIRECTION' };
  const list = await loadArr(CFG_PLANS_KEY);
  const i = list.findIndex((p) => p.id === planId);
  if (i < 0) return { ok: false, code: 'NOT_FOUND' };
  const j = direction === 'up' ? i - 1 : i + 1;
  if (j < 0 || j >= list.length) return { ok: false, code: 'AT_EDGE', plan: list[i] };
  [list[i], list[j]] = [list[j], list[i]];
  try { await saveArr(CFG_PLANS_KEY, list, MAX_PLANS); } catch { return { ok: false, code: 'STORE_ERROR' }; }
  await auditLog('config.plan.move', adminId, { id: planId, direction }).catch(() => {});
  return { ok: true, plan: list[j] };
}
// Admin service detail: summary + timeline, never the config link.
export async function getConfigServiceAdmin(adminId, userId, serviceId) {
  if (!isAdmin(adminId)) return { ok: false, code: 'FORBIDDEN' };
  let service;
  try { service = await getConfigService(userId, serviceId); } catch { return { ok: false, code: 'STORE_ERROR' }; }
  if (!service) return { ok: false, code: 'NOT_FOUND' };
  const { configLink, ...rest } = service;
  void configLink;
  return { ok: true, service: { ...configServiceSummary(service), timeline: rest.timeline ?? [], revokeReason: rest.revokeReason ?? null, revokedAt: rest.revokedAt ?? null, restoredAt: rest.restoredAt ?? null, expiredAt: rest.expiredAt ?? null } };
}
// Admin order detail: the full order record (orders carry no secret).
export async function getConfigOrderAdmin(adminId, orderId) {
  if (!isAdmin(adminId)) return { ok: false, code: 'FORBIDDEN' };
  const summary = await findConfigOrder(orderId);
  if (!summary) return { ok: false, code: 'NOT_FOUND' };
  let order;
  try { order = await getConfigOrder(summary.userId, orderId); } catch { return { ok: false, code: 'STORE_ERROR' }; }
  if (!order) return { ok: false, code: 'NOT_FOUND' };
  return { ok: true, order };
}
// Dashboard aggregates (Tehran day/month). Revenue counts paid orders
// only (pending_fulfillment / active); refunded and rejected orders are
// excluded because the money went back or never moved.
const TEHRAN_OFFSET_MS = 3.5 * 3600000;
const tehranDayKey = (ms) => {
  const d = new Date((ms ?? 0) + TEHRAN_OFFSET_MS);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
};
export async function getConfigAdminStats(now = nowMs()) {
  const [flags, plans, servers, durations, volumes, rules, orders, services] = await Promise.all([
    getConfigFlags(), getConfigPlans(), getConfigServers(), getConfigDurations(), getConfigVolumes(), getPricingRules(), listAllConfigOrders(2000), listAllConfigServices(2000),
  ]);
  const paid = orders.filter((o) => o.paidAt != null && (o.status === 'pending_fulfillment' || o.status === 'active'));
  const revenueOf = (list) => list.reduce((a, o) => a + (o.priceToman ?? 0), 0);
  const monthKey = tehranDayKey(now).slice(0, 7);
  const dayKey = tehranDayKey(now);
  // Active buyable combinations without any live price rule.
  let unpriced = 0;
  for (const p of plans.filter((x) => x.published === true && x.available === true)) {
    const ds = durations.filter((d) => d.planId === p.id && d.active === true);
    const vs = volumes.filter((v) => v.planId === p.id && v.active === true);
    for (const d of ds) for (const v of vs) {
      if (!rules.some((r) => ruleIsLive(r, now) && r.planId === p.id && r.volumeGb === v.volumeGb && r.durationDays === d.durationDays)) unpriced += 1;
    }
  }
  return {
    salesEnabled: flags.configSales === true,
    plansActive: plans.filter((p) => p.published === true && p.available === true).length,
    plansInactive: plans.filter((p) => p.published === true && p.available !== true).length,
    plansArchived: plans.filter((p) => p.published !== true).length,
    plansTotal: plans.length,
    serversOnline: servers.filter((s) => s.published === true && s.status === 'online').length,
    serversMaintenance: servers.filter((s) => s.published === true && s.status === 'maintenance').length,
    serversOffline: servers.filter((s) => s.published === true && s.status === 'offline').length,
    serversArchived: servers.filter((s) => s.published !== true).length,
    ordersPendingPayment: orders.filter((o) => o.status === 'pending_payment').length,
    ordersPendingDelivery: orders.filter((o) => o.status === 'pending_fulfillment').length,
    ordersToday: orders.filter((o) => tehranDayKey(o.createdAt) === dayKey).length,
    ordersTotal: orders.length,
    servicesActive: services.filter((s) => s.status === 'active').length,
    servicesNearExpiry: services.filter((s) => s.status === 'active' && (s.expiresAt ?? 0) > now && (s.expiresAt - now) <= 7 * 86400000).length,
    servicesExpired: services.filter((s) => s.status === 'expired').length,
    servicesRevoked: services.filter((s) => s.status === 'revoked').length,
    revenueTotalToman: revenueOf(paid),
    revenueMonthToman: revenueOf(paid.filter((o) => tehranDayKey(o.paidAt).slice(0, 7) === monthKey)),
    unpricedCombinations: unpriced,
  };
}
