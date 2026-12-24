import { kv } from 'sdk';
import { withLock } from './reliability.js';

const KEYS = { plans: 'vpn:plans:v1', servers: 'vpn:servers:v1', orders: 'vpn:orders:v1', services: 'vpn:services:v1' };
const userOrders = (id) => `vpn:user:${id}:orders:v1`;
const userServices = (id) => `vpn:user:${id}:services:v1`;
const now = () => Date.now();
const makeId = (prefix) => `${prefix}_${now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
const read = async (key, fallback = []) => { const value = await kv.get(key); return Array.isArray(value) ? value : fallback; };
const write = (key, value) => kv.set(key, value);
const secretPattern = /^(vless|vmess|trojan|ss):\/\/.+|^https:\/\/.+/i;
const DAY = 86400000;

function durationParts(input = {}) {
  const value = Number(input.durationValue ?? input.durationDays ?? 30);
  const unit = String(input.durationUnit ?? '').toLowerCase();
  if (!Number.isFinite(value) || value <= 0) return null;
  if (unit === 'year' || unit === 'years' || unit === 'سال') return { durationValue: value, durationUnit: 'year', durationDays: Math.round(value * 365) };
  if (unit === 'month' || unit === 'months' || unit === 'ماه') return { durationValue: value, durationUnit: 'month', durationDays: Math.round(value * 30) };
  return { durationValue: value, durationUnit: 'day', durationDays: Math.round(value) };
}
function legacyDuration(input = {}) {
  if (input.durationValue != null || input.durationDays != null) return durationParts(input);
  const text = String(input.duration ?? '').trim();
  const match = /([0-9]+(?:\.[0-9]+)?)\s*(روز|day|days|ماه|month|months|سال|year|years)?/i.exec(text);
  if (!match) return durationParts({ durationDays: 30 });
  const unit = /ماه|month/i.test(match[2] ?? '') ? 'month' : /سال|year/i.test(match[2] ?? '') ? 'year' : 'day';
  return durationParts({ durationValue: Number(match[1]), durationUnit: unit });
}
function normalizeVariants(input = {}, base) {
  const source = Array.isArray(input.variants) ? input.variants : [];
  const variants = source.map((item, index) => {
    const duration = durationParts(item); const itemPrice = Number(item.price);
    if (!duration || !Number.isFinite(itemPrice) || itemPrice < 0) return null;
    return { id: String(item.id || `VAR_${index + 1}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40), durationValue: duration.durationValue, durationUnit: duration.durationUnit, durationDays: duration.durationDays, volume: String(item.volume ?? '').slice(0, 80), price: itemPrice };
  }).filter(Boolean);
  return variants.length ? variants.slice(0, 100) : [{ id: 'default', durationValue: base.durationValue, durationUnit: base.durationUnit, durationDays: base.durationDays, volume: String(input.volume ?? '').slice(0, 80), price: Number(input.price) }];
}
function publicPlan(plan) {
  if (!plan) return null;
  const { configSecret, reservedCapacity, ...safe } = plan;
  const available = safe.capacity == null ? null : Math.max(0, safe.capacity - (safe.soldCount ?? 0) - (reservedCapacity ?? 0));
  return { ...safe, availableCapacity: available };
}
function publicService(service) {
  if (!service) return null;
  const { configSecret, ...safe } = service;
  return safe;
}
function publicOrder(order) {
  if (!order) return null;
  const { configSecret, ...safe } = order;
  return safe;
}
function appendHistory(order, previousStatus, newStatus, actorId = null, reason = null, metadata = null) {
  return [...(order.history ?? []), { at: now(), previousStatus, newStatus, actorId, ...(reason ? { reason } : {}), ...(metadata ? { metadata } : {}) }].slice(-50);
}

export async function listConfigPlans({ includeInactive = false } = {}) {
  const plans = await read(KEYS.plans); const servers = await read(KEYS.servers);
  const serverById = new Map(servers.map((server) => [server.id, server]));
  return plans.filter((p) => includeInactive || (p.status === 'active' && (p.capacity == null || (p.capacity - (p.soldCount ?? 0) - (p.reservedCapacity ?? 0)) > 0)))
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)).map((plan) => {
      const server = serverById.get(plan.serverId);
      return publicPlan({ ...plan, server: server ? { id: server.id, name: server.name, country: server.country, countryCode: server.countryCode, city: server.city, flag: server.flag } : null });
    });
}
export async function saveConfigPlan(input = {}, by = null) {
  const name = String(input.name ?? '').trim().slice(0, 120);
  const price = Number(input.price);
  if (!name || !Number.isFinite(price) || price < 0) return null;
  const duration = legacyDuration(input);
  if (!duration) return null;
  const variants = normalizeVariants(input, duration);
  const serverId = String(input.serverId ?? '').trim().slice(0, 80);
  if (serverId && !(await read(KEYS.servers)).some((s) => s.id === serverId)) return null;
  const plans = await read(KEYS.plans);
  const existing = input.id ? plans.find((p) => p.id === input.id) : null;
  const rawCapacity = input.capacity == null || input.capacity === '' ? null : Number(input.capacity);
  if (rawCapacity != null && (!Number.isFinite(rawCapacity) || rawCapacity < 0)) return null;
  const record = { id: existing?.id ?? makeId('PLN'), name, description: String(input.description ?? '').slice(0, 1000), price,
    duration: `${duration.durationValue} ${duration.durationUnit}`, ...duration, volume: String(input.volume ?? '').slice(0, 80), serverId,
    protocol: String(input.protocol ?? '').slice(0, 40), variants, status: input.status === 'inactive' ? 'inactive' : 'active', capacity: rawCapacity == null ? null : Math.floor(rawCapacity),
    reservedCapacity: existing?.reservedCapacity ?? 0, soldCount: existing?.soldCount ?? 0, sortOrder: Number.isFinite(Number(input.sortOrder)) ? Number(input.sortOrder) : 0,
    createdAt: existing?.createdAt ?? now(), updatedAt: now(), createdBy: existing?.createdBy ?? by };
  const next = existing ? plans.map((p) => p.id === record.id ? record : p) : [record, ...plans];
  await write(KEYS.plans, next.slice(0, 500));
  const server = serverId ? (await read(KEYS.servers)).find((item) => item.id === serverId) : null;
  return publicPlan({ ...record, server: server ? { id: server.id, name: server.name, country: server.country, countryCode: server.countryCode, city: server.city, flag: server.flag } : null });
}
export async function disableConfigPlan(planId) {
  const plans = await read(KEYS.plans); const plan = plans.find((x) => x.id === planId); if (!plan) return null;
  plan.status = 'inactive'; plan.updatedAt = now(); await write(KEYS.plans, plans); return publicPlan(plan);
}
export async function saveConfigServer(input = {}) {
  const servers = await read(KEYS.servers); const existing = input.id && servers.find((s) => s.id === input.id);
  const capacity = input.capacity == null || input.capacity === '' ? null : Number(input.capacity);
  if (capacity != null && (!Number.isFinite(capacity) || capacity < 0)) return null;
  const server = { id: existing?.id ?? makeId('SRV'), name: String(input.name ?? '').trim().slice(0, 100), country: String(input.country ?? '').slice(0, 80), countryCode: String(input.countryCode ?? '').slice(0, 8), city: String(input.city ?? '').slice(0, 80), flag: String(input.flag ?? '').slice(0, 8), protocols: Array.isArray(input.protocols) ? input.protocols.slice(0, 10) : [], description: String(input.description ?? '').slice(0, 500), status: input.status === 'inactive' ? 'inactive' : 'active', capacity: capacity == null ? null : Math.floor(capacity), notes: String(input.notes ?? '').slice(0, 500), createdAt: existing?.createdAt ?? now(), updatedAt: now() };
  if (!server.name) return null;
  await write(KEYS.servers, existing ? servers.map((x) => x.id === server.id ? server : x) : [server, ...servers]); return server;
}
export async function listConfigServers({ includeInactive = false } = {}) { const servers = await read(KEYS.servers); return servers.filter((x) => includeInactive || x.status === 'active'); }

export async function createConfigOrder(user, planId, idempotencyKey = null, options = {}) {
  const locked = await withLock('vpn-config-state', async () => {
    const existingOrders = await read(userOrders(user.id));
    if (idempotencyKey) { const duplicate = existingOrders.find((o) => o.idempotencyKey === idempotencyKey); if (duplicate) return publicOrder(duplicate); }
    const plans = await read(KEYS.plans); const plan = plans.find((p) => p.id === planId && p.status === 'active');
    if (!plan || (plan.capacity != null && plan.capacity - (plan.soldCount ?? 0) - (plan.reservedCapacity ?? 0) <= 0)) return null;
    if (plan.serverId && !(await read(KEYS.servers)).some((s) => s.id === plan.serverId && s.status === 'active')) return null;
    const legacyVariant = { id: 'default', durationValue: plan.durationValue ?? 30, durationUnit: plan.durationUnit ?? 'day', durationDays: plan.durationDays ?? 30, volume: plan.volume ?? '', price: plan.price };
    const selectedVariant = (plan.variants ?? []).find((variant) => variant.id === options.variantId) ?? (plan.variants ?? [])[0] ?? legacyVariant;
    if (!selectedVariant) return null;
    const timestamp = now(); const snapshot = { ...plan, ...selectedVariant, variantId: selectedVariant.id };
    if (plan.capacity != null) plan.reservedCapacity = (plan.reservedCapacity ?? 0) + 1;
    const order = { id: makeId('VPN'), userId: user.id, username: user.username ?? null, planId: plan.id, planSnapshot: snapshot, amount: selectedVariant.price, status: 'pending_payment', paymentStatus: 'pending', fulfillmentStatus: 'not_started', kind: options.kind === 'renewal' ? 'renewal' : 'new', linkedServiceId: options.linkedServiceId ?? null, idempotencyKey: idempotencyKey ?? null, history: [{ at: timestamp, previousStatus: null, newStatus: 'pending_payment', actorId: user.id }], createdAt: timestamp, updatedAt: timestamp };
    await write(KEYS.plans, plans.map((p) => p.id === plan.id ? plan : p));
    await write(userOrders(user.id), [order, ...existingOrders].slice(0, 200));
    const all = await read(KEYS.orders); await write(KEYS.orders, [order, ...all.filter((x) => x.id !== order.id)].slice(0, 5000)); return publicOrder(order);
  }, { retries: 3 });
  return locked.ok ? locked.value : null;
}
export async function listConfigOrders({ userId = null } = {}) { return (userId ? await read(userOrders(userId)) : await read(KEYS.orders)).map(publicOrder); }
async function rawOrder(orderId) { return (await read(KEYS.orders)).find((o) => o.id === orderId) ?? null; }
export async function getConfigOrder(orderId, userId = null) { const order = userId ? (await read(userOrders(userId))).find((o) => o.id === orderId) : await rawOrder(orderId); return publicOrder(order); }
async function replaceOrder(order) { const us = await read(userOrders(order.userId)); await write(userOrders(order.userId), us.map((x) => x.id === order.id ? order : x)); const all = await read(KEYS.orders); await write(KEYS.orders, all.map((x) => x.id === order.id ? order : x)); return order; }
async function adjustPlan(planId, fn) { const plans = await read(KEYS.plans); const plan = plans.find((p) => p.id === planId); if (!plan) return null; fn(plan); plan.updatedAt = now(); await write(KEYS.plans, plans); return plan; }

export async function confirmConfigPayment(orderId, actorId = null) {
  const locked = await withLock('vpn-config-state', async () => { const order = await rawOrder(orderId); if (!order || order.status !== 'pending_payment') return null; const previous = order.status; order.status = 'paid'; order.paymentStatus = 'confirmed'; order.updatedAt = now(); order.history = appendHistory(order, previous, 'paid', actorId, 'payment_confirmed'); await replaceOrder(order); return publicOrder(order); }, { retries: 3 });
  return locked.ok ? locked.value : null;
}
export async function rejectConfigOrder(orderId, actorId = null) {
  const locked = await withLock('vpn-config-state', async () => { const order = await rawOrder(orderId); if (!order || ['active', 'rejected', 'cancelled', 'refunded'].includes(order.status)) return null; const previous = order.status; order.status = 'rejected'; order.paymentStatus = order.paymentStatus === 'confirmed' ? 'confirmed' : 'rejected'; order.updatedAt = now(); order.history = appendHistory(order, previous, 'rejected', actorId, 'admin_rejected'); await adjustPlan(order.planId, (p) => { p.reservedCapacity = Math.max(0, (p.reservedCapacity ?? 0) - 1); }); await replaceOrder(order); return publicOrder(order); }, { retries: 3 });
  return locked.ok ? locked.value : null;
}
export async function fulfillConfigOrder(orderId, secret, actorId = null) {
  const value = String(secret ?? '').trim(); if (!secretPattern.test(value)) return { error: 'INVALID_CONFIG' };
  const locked = await withLock('vpn-config-state', async () => {
    const order = await rawOrder(orderId); if (!order) return { error: 'NOT_FOUND' };
    const existing = (await read(KEYS.services)).find((s) => s.orderId === order.id);
    if (existing) return { error: 'ALREADY_FULFILLED', service: publicService(existing), order: publicOrder(order) };
    if (!['paid', 'pending_fulfillment'].includes(order.status) || order.paymentStatus !== 'confirmed') return { error: 'INVALID_STATUS' };
    const activatedAt = now(); const days = Math.max(1, Number(order.planSnapshot.durationDays) || 30);
    const service = { id: makeId('SVC'), userId: order.userId, orderId: order.id, planId: order.planId, serverId: order.planSnapshot.serverId ?? null, configSecret: value, activatedAt, expiresAt: activatedAt + days * DAY, volume: order.planSnapshot.volume ?? '', status: 'active', planSnapshot: { ...order.planSnapshot }, createdAt: activatedAt, updatedAt: activatedAt };
    const previous = order.status; order.status = 'active'; order.fulfillmentStatus = 'active'; order.updatedAt = activatedAt; order.history = appendHistory(order, previous, 'active', actorId, 'manual_fulfillment');
    await adjustPlan(order.planId, (p) => { p.reservedCapacity = Math.max(0, (p.reservedCapacity ?? 0) - 1); p.soldCount = (p.soldCount ?? 0) + 1; });
    await replaceOrder(order); const services = await read(userServices(order.userId)); await write(userServices(order.userId), [service, ...services].slice(0, 200)); const all = await read(KEYS.services); await write(KEYS.services, [service, ...all].slice(0, 5000)); return { service: publicService(service), order: publicOrder(order) };
  }, { retries: 3 });
  return locked.ok ? locked.value : { error: locked.code === 'LOCKED' ? 'BUSY' : 'STORE_ERROR' };
}
export async function listConfigServices(userId) {
  const services = await read(userServices(userId)); const timestamp = now();
  return services.map((service) => service.status === 'active' && service.expiresAt <= timestamp ? publicService({ ...service, status: 'expired' }) : publicService(service));
}
export async function getConfigSecret(serviceId, userId) {
  const service = (await read(userServices(userId))).find((s) => s.id === serviceId);
  if (!service || service.userId !== userId || service.status !== 'active' || !service.expiresAt || service.expiresAt <= now()) return null;
  return service.configSecret;
}
export async function renewConfigService(user, serviceId, planId = null, idempotencyKey = null) {
  const services = await read(userServices(user.id)); const service = services.find((item) => item.id === serviceId);
  if (!service || service.userId !== user.id || service.status !== 'active' || service.expiresAt <= now()) return null;
  const selectedPlan = planId || service.planId;
  return createConfigOrder(user, selectedPlan, idempotencyKey, { kind: 'renewal', linkedServiceId: service.id });
}
export async function revokeConfigService(serviceId, actorId = null) {
  const locked = await withLock('vpn-config-state', async () => { const services = await read(KEYS.services); const service = services.find((s) => s.id === serviceId); if (!service || service.status !== 'active') return null; service.status = 'revoked'; service.revokedAt = now(); service.revokedBy = actorId; service.updatedAt = now(); await write(KEYS.services, services.map((x) => x.id === service.id ? service : x)); const userList = await read(userServices(service.userId)); await write(userServices(service.userId), userList.map((x) => x.id === service.id ? service : x)); return publicService(service); }, { retries: 3 });
  return locked.ok ? locked.value : null;
}
export async function restoreConfigService(serviceId) { const services = await read(KEYS.services); const service = services.find((s) => s.id === serviceId); if (!service || service.status !== 'revoked' || service.expiresAt <= now()) return null; service.status = 'active'; service.updatedAt = now(); await write(KEYS.services, services.map((x) => x.id === service.id ? service : x)); const userList = await read(userServices(service.userId)); await write(userServices(service.userId), userList.map((x) => x.id === service.id ? service : x)); return publicService(service); }
export const configKeys = KEYS;
export const configPublic = { plan: publicPlan, service: publicService, order: publicOrder };
