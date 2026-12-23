// In-memory Telegram Serverless SDK stub for local tests only.
export const __test = {
  store: new Map(),
  failKvGet: false,
  failKvSet: false,
  fetchHandler: null,
  fetchCalls: [],
  apiCalls: [],
  reset() {
    this.store.clear();
    this.failKvGet = false;
    this.failKvSet = false;
    this.fetchHandler = null;
    this.fetchCalls = [];
    this.apiCalls = [];
  },
};
const clone = (v) => v == null ? v : JSON.parse(JSON.stringify(v));
export const kv = {
  async get(key) {
    if (__test.failKvGet) throw new Error('kv get failed');
    return clone(__test.store.get(key) ?? null);
  },
  async set(key, value) {
    if (__test.failKvSet) throw new Error('kv set failed');
    __test.store.set(key, clone(value));
    return true;
  },
};
export async function fetch(url, options) {
  __test.fetchCalls.push(String(url));
  if (!__test.fetchHandler) throw new Error('no fetch handler in test');
  return __test.fetchHandler(String(url), options);
}
const record = (name) => async (payload) => {
  __test.apiCalls.push({ name, payload });
  if (name === 'createInvoiceLink') return 'https://t.me/invoice/test';
  if (name === 'getMe') return { username: 'ProBotTest' };
  return { ok: true };
};
export const api = new Proxy({}, { get: (_, name) => record(String(name)) });
export const db = {
  prepare() { throw new Error('db not stubbed'); },
};
export class EndpointError extends Error {
  constructor(message, options = {}) {
    super(message);
    this.code = options.code ?? null;
  }
}
