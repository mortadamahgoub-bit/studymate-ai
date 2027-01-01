// The paid backup AI: a fast model that answers when the usual models are slow or busy, and the limits on what it may spend.
// Nothing is spent unless all of these are true: the owner has it switched on, today's limit has room for the dearest this answer
// could be, and OpenRouter says there's credit. If OpenRouter can't be asked, nothing is spent and the app uses its usual models.
import { OR_URL } from "./openrouter.mjs";

export const PAID_MODEL = "anthropic/claude-haiku-5.5", PAID_NAME = "Claude Haiku 5.5";
export const MAX_OUT = 32000;
// Dollars per million tokens (OpenRouter, 1 January 2027). Long requests cost five times as much. Only used to hold money back
// before an answer, and for answers that were stopped halfway: otherwise the cost is the one OpenRouter reports.
const PRICE = { in: 0.1, out: 0.5, longFrom: 100000, longTimes: 5 };
export const KEEP = 0.5;          // credit that's never used: below $0, OpenRouter stops the free models too
const DEF_CAP = 0.5, MAX_CAP = 20, FRESH = 2 * 60000;

// The size of a request in tokens, guessed on the high side.
export function tokensIn(messages) {
  let n = 0;
  for (const m of messages) for (const c of typeof m.content === "string" ? [{ text: m.content }] : m.content || []) n += c.type === "image_url" ? 5000 : String(c.text || "").length / 2.5;
  return Math.ceil(n) + 200;
}
export const priceOf = (tin, tout) => ((tin * PRICE.in + tout * PRICE.out) / 1e6) * (tin >= PRICE.longFrom ? PRICE.longTimes : 1);

export function createPaid(store, getKey) {
  const today = () => new Date().toISOString().slice(0, 10);
  const settings = () => { const s = store.get("limits.json")?.paid || {}; return { on: s.on !== false, cap: Number.isFinite(s.cap) ? s.cap : DEF_CAP }; };
  const day = () => { const d = store.get("paid.json"); return d?.day === today() ? d : { day: today(), spent: 0, n: 0 }; };
  let held = 0, acct = null, asking = null;   // acct: what OpenRouter last said, and what has been spent since

  async function ask(key) {
    const get = async (p) => { const r = await fetch(OR_URL + p, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(6000) }); if (!r.ok) throw new Error(`OpenRouter answered ${r.status} for ${p}`); return (await r.json()).data; };
    const a = { key, at: Date.now(), day: today(), since: 0 }; acct = a;   // answers that finish while this is being asked are counted in "since"
    try {
      const [c, k] = await Promise.all([get("/credits"), get("/key")]);
      if (![c?.total_credits, c?.total_usage, k?.usage_daily].every(Number.isFinite)) throw new Error("OpenRouter didn't say how much credit is left");
      a.credit = c.total_credits - c.total_usage; a.used = k.usage_daily;
      if (Number.isFinite(k.limit_remaining)) a.credit = Math.min(a.credit, k.limit_remaining + KEEP);   // a spending limit set on the key itself
    } catch (e) { a.error = e.message; console.error("  Paid AI, credit check:", e.message); }
  }
  // Asked again after 2 minutes, or after 30 seconds if it failed or there was no credit (so a top-up is noticed soon).
  async function check(force) {
    const key = getKey(); if (!key) return null;
    const old = !acct || acct.key !== key || acct.day !== today() || Date.now() - acct.at > (acct.error || acct.credit <= KEEP ? 30000 : FRESH);
    if (!asking && (force || old)) asking = ask(key).finally(() => { asking = null; });
    await asking; return acct;
  }
  // OpenRouter's own count for the key covers the app on a PC with the same key too, so the higher of the two numbers is used.
  const spent = () => Math.max(day().spent, acct && !acct.error && acct.day === today() && Number.isFinite(acct.used) ? acct.used + acct.since : 0);
  const credit = () => (acct && !acct.error && Number.isFinite(acct.credit) ? acct.credit - acct.since : null);

  return {
    settings,
    warm() { if (settings().on) check().catch(() => {}); },   // asked early, so a switch doesn't have to wait for it
    // Holds the most this answer could cost. Returns what to call with the real cost, or null if it may not be used now.
    async take(most) {
      if (!settings().on || !getKey()) return null;
      await check();
      const s = settings(), c = credit();
      if (!s.on || c == null || spent() + held + most > s.cap || c - held - most < KEEP) return null;
      held += most; let open = true;
      return (cost) => {
        if (!open) return; open = false; held = Math.max(0, held - most);
        const d = day(); d.spent += cost; d.n++; store.set("paid.json", d); if (acct) acct.since += cost;
      };
    },
    // For the owner's page only.
    async view() {
      const a = await check(true), s = settings(), c = credit();
      return { ...s, model: PAID_NAME, keep: KEEP, maxCap: MAX_CAP, spent: spent(), n: day().n, credit: c,
        state: !a ? "nokey" : !s.on ? "off" : c == null ? "unknown" : c <= KEEP + 0.02 ? "nocredit" : spent() + 0.02 > s.cap ? "limit" : "ready" };
    },
    save({ on, cap }) {
      const c = cap === "" || cap == null ? NaN : Number(cap);
      if (!Number.isFinite(c) || c < 0 || c > MAX_CAP) return { error: `Type a daily limit from $0 to $${MAX_CAP}.` };
      const l = store.get("limits.json") || {}; l.paid = { on: !!on, cap: Math.round(c * 100) / 100 }; store.set("limits.json", l); return { ok: true };
    },
  };
}
