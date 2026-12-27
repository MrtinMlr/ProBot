// In-memory Telegram Serverless SDK stub for local tests only.
export const __test = {
  store: new Map(),
  failKvGet: false,
  failDb: false,
  failKvSet: false,
  failKvSetKeys: new Set(),
  failEditMessageText: false,
  kvMaxBytes: 0,
  fetchHandler: null,
  fetchCalls: [],
  apiCalls: [],
  reset() {
    this.store.clear();
    this.failKvGet = false;
    this.failDb = false;
    this.failKvSet = false;
    this.failKvSetKeys = new Set();
    this.failEditMessageText = false;
    this.kvMaxBytes = 0;
    this.fetchHandler = null;
    this.fetchCalls = [];
    this.apiCalls = [];
    this.dbRows = [];
  },
};
const clone = (v) => v == null ? v : JSON.parse(JSON.stringify(v));
export const kv = {
  async add(key, value, opts) { if (__test.store.has(key)) return false; return this.set(key, value, opts); },
  async delete(key) { return __test.store.delete(key); },
  async incr(key, delta = 1, opts = {}) {
    const cur = __test.store.get(key);
    if (cur == null && opts.create === false) return null;
    if (cur != null && !Number.isInteger(cur)) throw new Error('NOT_A_NUMBER');
    const next = (cur ?? 0) + delta; __test.store.set(key, next); return next;
  },
  async decr(key, delta = 1) { return this.incr(key, -delta, { create: false }); },
  async compareAndSwap(key, expected, value) {
    const cur = clone(__test.store.get(key) ?? null);
    if (JSON.stringify(cur) !== JSON.stringify(expected ?? null)) return { ok: false, value: cur };
    __test.store.set(key, clone(value)); return { ok: true, value: clone(value) };
  },
  async getMany(keys) { return Promise.all(keys.map((k) => this.get(k))); },
  async get(key) {
    if (__test.failKvGet) throw new Error('kv get failed');
    return clone(__test.store.get(key) ?? null);
  },
  async set(key, value) {
    if (__test.failKvSet || __test.failKvSetKeys?.has(key)) throw new Error('kv set failed');
    // Real KV caps values at 64KB; opt-in per test via kvMaxBytes.
    if (__test.kvMaxBytes && Buffer.byteLength(JSON.stringify(value)) > __test.kvMaxBytes)
      throw new Error('kv value too large');
    __test.store.set(key, clone(value));
    return true;
  },
};
export async function fetch(url, options) {
  __test.fetchCalls.push(String(url));
  if (!__test.fetchHandler) throw new Error('no fetch handler in test');
  return __test.fetchHandler(String(url), options);
}
// Mirror the runtime body helpers: JSON posts must go through fetch.body.json.
fetch.body = {
  json: (value) => ({ __sdkJsonBody: value }),
  form: (value) => ({ __sdkFormBody: value }),
  text: (value) => ({ __sdkTextBody: value }),
};
const record = (name) => async (payload) => {
  __test.apiCalls.push({ name, payload });
  if (name === 'editMessageText' && __test.failEditMessageText) throw new Error('message is not modified');
  if (name === 'createInvoiceLink') return 'https://t.me/invoice/test';
  if (name === 'getMe') return { username: 'ProBotTest' };
  return { ok: true };
};
export const api = new Proxy({}, { get: (_, name) => record(String(name)) });
// Minimal chainable DB stub: referral lookups return no row in tests
// unless a test seeds __test.dbRows (array of user rows).
__test.dbRows = [];
const chain = () => { const c = { from: () => c, where: () => c, values: () => c, set: () => c,
  onConflictDoNothing: () => c, onConflictDoUpdate: () => c, returning: () => c,
  orderBy: () => c, limit: () => c, offset: () => c, groupBy: () => c, having: () => c, distinct: () => c,
  get: async () => { if(__test.failDb) throw new Error('db down'); return __test.dbRows[0] ?? null; }, all: async () => { if(__test.failDb) throw new Error('db down'); return __test.dbRows; }, run: async () => { if(__test.failDb) throw new Error('db down'); return ({ rowsAffected: 1 }); } }; return c; };
export const tasks = { enqueue: async (name, payload, opts) => { (__test.enqueuedTasks ??= []).push({ name, payload, opts }); return { id: 'task-1' }; } };
export const db = { select: chain, insert: chain, update: chain, delete: chain, prepare() { throw new Error('db not stubbed'); },
  $count: async () => { if(__test.failDb) throw new Error('db down'); return __test.dbRows.length; } };
export const eq = (a, b) => ({ a, b });
export const desc = (a) => ({ desc: a });
export const asc = (a) => ({ asc: a });
export const index = (name) => ({ on: (...cols) => ({ name, cols }) });
export const table = (name, cols, extra) => { const t = { name, ...cols }; if (extra) t.__indexes = extra(t); return t; };
const col = () => { const c = { primaryKey: () => c, notNull: () => c, unique: () => c, default: () => c }; return c; };
export const integer = col; export const text = col; export const sql = () => ({});
export class InputFile { constructor(bytes, filename, opts={}) { this.bytes=bytes; this.filename=filename; this.type=opts.type; } }
export class EndpointError extends Error {
  constructor(message, options = {}) {
    super(message);
    this.code = options.code ?? null;
  }
}
