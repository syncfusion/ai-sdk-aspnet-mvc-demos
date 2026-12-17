import { visitorHeaders } from '../../sdk/model-mode.js';

const API = '/api/run/ai-workflow/bank';

/** One JSON call to the bank endpoints. A refused change comes back as `{ ok: false, message }`, not as an exception. */
async function call(method, path, body) {
  let res;
  try {
    res = await fetch(API + path, {
      method,
      headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(await visitorHeaders()) },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  } catch {
    return { ok: false, message: 'The bank could not be reached.' };
  }
  const data = await res.json().catch(() => ({}));
  return res.ok ? { ...data, ok: true } : { ok: false, message: data.error ?? 'The request was not allowed.' };
}

const newKey = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

/**
 * The banking app's view of the bank on the server. It keeps the last answer so the pages can draw without waiting;
 * `load` reads it again and tells the pages. Every rule (limits, cooling-off, duplicates) is the server's: this only asks.
 */
export function createBankClient() {
  const listeners = new Set();
  const bank = {
    loaded: false,
    failed: false,
    account: { holderName: '', accountNumber: '', bankName: '', routingNumber: '', ifsc: '', accountType: '', balance: 0 },
    contacts: [],
    transactions: [],
    limit: { limit: 0, usedToday: 0, remaining: 0 },
    dailyLimit: () => bank.limit,
    findContact: (id) => bank.contacts.find((c) => c.id === id),
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async load() {
      let state;
      try {
        const res = await fetch(API, { headers: await visitorHeaders() });
        state = res.ok ? await res.json() : undefined;
      } catch {
        state = undefined;
      }
      bank.failed = !state;
      if (state) {
        bank.account = state.account;
        bank.contacts = state.contacts;
        bank.transactions = state.transactions.map((t) => ({ ...t, timestamp: new Date(t.timestamp) }));
        bank.limit = state.dailyLimit;
        bank.loaded = true;
      }
      listeners.forEach((l) => l());
    },
    async checkTransfer(contactId, amount) {
      const r = await call('POST', '/check', { contactId, amount });
      return { allowed: r.ok, message: r.message };
    },
    async transfer({ contactId, amount, note }) {
      const r = await call('POST', '/transfer', { contactId, amount, note, idempotencyKey: newKey() });
      await bank.load();
      return { ok: r.ok, message: r.message };
    },
    async addContact(name, accountNumber) {
      const r = await call('POST', '/contacts', { name, accountNumber });
      if (r.ok) await bank.load();
      return { ok: r.ok, message: r.message, contact: r.contact };
    },
    async deleteContact(id) {
      const r = await call('DELETE', `/contacts/${encodeURIComponent(id)}`);
      if (r.ok) await bank.load();
      return { ok: r.ok, message: r.message };
    }
  };
  return bank;
}
