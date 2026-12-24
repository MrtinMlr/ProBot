import { kv } from 'sdk';
import { withLock } from './reliability.js';

const KEYS = { plans: 'vpn:plans:v1', servers: 'vpn:servers:v1', orders: 'vpn:orders:v1', services: 'vpn:services:v1' };
const userOrders = (id) => `vpn:user:${id}:orders:v1`;
const userServices = (id) => `vpn:user:${id}:services:v1`;
const now = () => Date.now();
const id = (prefix) => `${prefix}_${now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
const read = async (key, fallback = []) => { const v = await kv.get(key); return Array.isArray(v) ? v : fallback; };
const write = (key, value) => kv.set(key, value);
const publicPlan = (p) => ({ ...p, capacity: p.capacity == null ? null : p.capacity });
const secretPattern = /^(vless|vmess|trojan|ss):\/\/.+|^https?:\/\/.+/i;

export async function listConfigPlans({ includeInactive = false } = {}) {
  const plans = await read(KEYS.plans);
  return plans.filter(p => includeInactive || (p.status === 'active' && (p.capacity == null || p.capacity > 0)))
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)).map(publicPlan);
}
export async function saveConfigPlan(input = {}, by = null) {
  const name = String(input.name ?? '').trim().slice(0, 120);
  const price = Number(input.price);
  if (!name || !Number.isFinite(price) || price < 0) return null;
  const plans = await read(KEYS.plans);
  const existing = input.id ? plans.find(p => p.id === input.id) : null;
  const record = { id: existing?.id ?? id('PLN'), name, description: String(input.description ?? '').slice(0, 1000), price,
    duration: String(input.duration ?? '30 روز').slice(0, 80), volume: String(input.volume ?? '').slice(0, 80), serverId: String(input.serverId ?? '').slice(0, 80),
    protocol: String(input.protocol ?? '').slice(0, 40), status: input.status === 'inactive' ? 'inactive' : 'active', capacity: input.capacity == null || input.capacity === '' ? null : Math.max(0, Math.floor(Number(input.capacity))),
    sortOrder: Number.isFinite(Number(input.sortOrder)) ? Number(input.sortOrder) : 0, createdAt: existing?.createdAt ?? now(), updatedAt: now(), createdBy: existing?.createdBy ?? by };
  const next = existing ? plans.map(p => p.id === record.id ? record : p) : [record, ...plans];
  await write(KEYS.plans, next.slice(0, 500));
  return publicPlan(record);
}
export async function disableConfigPlan(planId) { const plans = await read(KEYS.plans); const p = plans.find(x => x.id === planId); if (!p) return null; p.status = 'inactive'; p.updatedAt = now(); await write(KEYS.plans, plans); return publicPlan(p); }
export async function saveConfigServer(input = {}) { const servers = await read(KEYS.servers); const existing = input.id && servers.find(s => s.id === input.id); const s = { id: existing?.id ?? id('SRV'), name: String(input.name ?? '').slice(0,100), country: String(input.country ?? '').slice(0,80), city: String(input.city ?? '').slice(0,80), flag: String(input.flag ?? '').slice(0,8), protocols: Array.isArray(input.protocols) ? input.protocols.slice(0,10) : [], description: String(input.description ?? '').slice(0,500), status: input.status === 'inactive' ? 'inactive' : 'active', capacity: input.capacity == null || input.capacity === '' ? null : Math.max(0, Math.floor(Number(input.capacity))), notes: String(input.notes ?? '').slice(0,500), createdAt: existing?.createdAt ?? now(), updatedAt: now() }; await write(KEYS.servers, existing ? servers.map(x => x.id === s.id ? s : x) : [s, ...servers]); return s; }
export async function listConfigServers({ includeInactive = false } = {}) { const xs = await read(KEYS.servers); return xs.filter(x => includeInactive || x.status === 'active'); }

export async function createConfigOrder(user, planId, idempotencyKey = null) {
  return (await withLock(`vpn:user:${user.id}:orders`, async () => {
    const plans = await listConfigPlans(); const plan = plans.find(p => p.id === planId); if (!plan) return null;
    const existingOrders = await read(userOrders(user.id));
    if (idempotencyKey) { const duplicate = existingOrders.find(o => o.idempotencyKey === idempotencyKey); if (duplicate) return duplicate; }
    const timestamp = now(); const order = { id: id('VPN'), userId: user.id, username: user.username ?? null, planId: plan.id, planSnapshot: { ...plan }, amount: plan.price, status: 'pending_payment', paymentStatus: 'pending', idempotencyKey: idempotencyKey ?? null, history: [{ at: timestamp, status: 'pending_payment' }], createdAt: timestamp, updatedAt: timestamp };
    await write(userOrders(user.id), [order, ...existingOrders].slice(0, 200));
    const all = await read(KEYS.orders); await write(KEYS.orders, [order, ...all.filter(x => x.id !== order.id)].slice(0, 5000)); return order;
  }, { retries: 20 })).value;
}
export async function listConfigOrders({ userId = null } = {}) { return userId ? read(userOrders(userId)) : read(KEYS.orders); }
export async function getConfigOrder(orderId, userId = null) { return (await listConfigOrders({ userId })).find(o => o.id === orderId) ?? null; }
async function replaceOrder(order) { const us = await read(userOrders(order.userId)); await write(userOrders(order.userId), us.map(x => x.id === order.id ? order : x)); const all = await read(KEYS.orders); await write(KEYS.orders, all.map(x => x.id === order.id ? order : x)); return order; }
export async function confirmConfigPayment(orderId) { const order = await getConfigOrder(orderId); if (!order || order.status !== 'pending_payment') return null; order.status = 'pending_fulfillment'; order.paymentStatus = 'confirmed'; order.updatedAt = now(); order.history = [...(order.history ?? []), { at: order.updatedAt, status: order.status }].slice(-50); return replaceOrder(order); }
export async function rejectConfigOrder(orderId) { const order = await getConfigOrder(orderId); if (!order || ['active','rejected','cancelled'].includes(order.status)) return null; order.status = 'rejected'; order.paymentStatus = 'rejected'; order.updatedAt = now(); order.history = [...(order.history ?? []), { at: order.updatedAt, status: order.status }].slice(-50); return replaceOrder(order); }
export async function fulfillConfigOrder(orderId, secret) {
  const value = String(secret ?? '').trim(); if (!secretPattern.test(value)) return { error: 'INVALID_CONFIG' };
  const order = await getConfigOrder(orderId); if (!order || order.status !== 'pending_fulfillment') return { error: 'INVALID_STATUS' };
  const activatedAt = now(); const durationDays = Math.max(1, Number.parseInt(order.planSnapshot.duration, 10) || 30); const service = { id: id('SVC'), userId: order.userId, orderId: order.id, planId: order.planId, serverId: order.planSnapshot.serverId ?? null, configSecret: value, activatedAt, expiresAt: activatedAt + durationDays * 86400000, volume: order.planSnapshot.volume ?? '', status: 'active', planSnapshot: { ...order.planSnapshot }, createdAt: activatedAt };
  order.status = 'active'; order.updatedAt = activatedAt; order.history = [...(order.history ?? []), { at: activatedAt, status: order.status }].slice(-50); await replaceOrder(order);
  const services = await read(userServices(order.userId)); await write(userServices(order.userId), [service, ...services].slice(0, 200)); const all = await read(KEYS.services); await write(KEYS.services, [service, ...all].slice(0, 5000)); return { service, order };
}
export async function listConfigServices(userId) { const services = await read(userServices(userId)); const timestamp = now(); return services.map(s => s.status === 'active' && s.expiresAt <= timestamp ? { ...s, status: 'expired' } : s); }
export async function getConfigSecret(serviceId, userId) { const service = (await listConfigServices(userId)).find(s => s.id === serviceId); return service && service.userId === userId ? service.configSecret : null; }
export const configKeys = KEYS;
