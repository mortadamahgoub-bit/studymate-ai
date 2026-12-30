// A student's own chats, notes, formula sheets and exam-night plans, saved to their account so they follow them to a new
// phone or browser. Nothing is saved until the student says yes (meta.choice), because older versions promised that chats
// stay on the device. No page of the app, including the owner's, shows these to anyone but the student.
const KINDS = { chats: 50, notes: 50, sheet: 1, night: 1 };   // how many are kept per subject (the newest)
const MAX_ITEM = 200_000, MAX_TOTAL = 3_000_000, MAX_DEAD = 300;
const str = (v, n) => String(v ?? "").slice(0, n);
const okId = (v) => typeof v === "string" && /^[a-z0-9]{1,24}$/i.test(v);

// Keep only the fields the app uses, so nothing odd can be stored and sent back to the page.
function clean(kind, x) {
  if (!x || !okId(x.id)) return null;
  const d = Math.min(Date.now(), Math.max(1, Math.round(Number(x.d)) || 1));
  if (kind === "notes") return { id: x.id, d, title: str(x.title, 200), text: str(x.text, MAX_ITEM) };
  if (kind === "sheet" || kind === "night") return { id: kind, d, text: str(x.text, MAX_ITEM) };
  const msgs = (Array.isArray(x.msgs) ? x.msgs : []).slice(-40).map((m) => {
    const o = { role: m?.role === "user" ? "user" : "assistant", text: str(m?.text, 40000), imgs: Math.max(0, Math.min(50, Math.round(Number(m?.imgs)) || 0)) };
    if (Array.isArray(m?.src) && m.src.length) o.src = m.src.slice(0, 20).map((s) => ({ rel: str(s?.rel, 300), name: str(s?.name, 200), page: Math.round(Number(s?.page)) || 0, type: str(s?.type, 40) }));
    if (m?.model) o.model = str(m.model, 80);
    if (Array.isArray(m?.docs) && m.docs.length) o.docs = m.docs.slice(0, 20).map((n) => str(n, 200));
    return o;
  });
  // A very long chat keeps its newest messages on the account (the device it was written on still has all of it).
  while (msgs.length > 2 && JSON.stringify(msgs).length > MAX_ITEM) msgs.shift();
  return msgs.length ? { id: x.id, d, msgs } : null;
}

export function createSync(store, dataKey) {
  const metaKey = (id) => dataKey("sync-meta", id);
  const meta = (id) => { const m = store.get(metaKey(id)); return m && typeof m === "object" ? { choice: m.choice || null, epoch: m.epoch || 0, sizes: m.sizes || {} } : { choice: null, epoch: 0, sizes: {} }; };
  const used = (m) => Object.values(m.sizes).reduce((a, n) => a + n, 0);
  const info = (id) => { const m = meta(id); return { choice: m.choice, epoch: m.epoch, used: used(m), max: MAX_TOTAL }; };

  function wipe(id) { const m = meta(id); for (const k of Object.keys(m.sizes)) store.del(k); store.del(metaKey(id)); }
  // "account" turns saving on. "device" turns it off and removes the copies on the account; each device keeps its own.
  function choose(id, choice) {
    if (choice !== "account" && choice !== "device") return { error: "Pick where to keep your chats." };
    if (choice === "device") wipe(id);
    const m = meta(id); store.set(metaKey(id), { ...m, choice, epoch: m.choice === choice && m.epoch ? m.epoch : Date.now() });   // a new epoch tells other devices the account started again
    return { ok: true, ...info(id) };
  }

  // One round trip per subject. The page sends what it has (id -> time), new or changed items, and deletions;
  // it gets back the full list of ids plus only the items it doesn't have yet. The newest copy of an item wins.
  function sync(id, b) {
    const m = meta(id); if (m.choice !== "account") return { error: "Saving to your account is off.", off: true };
    const subj = str(b.k, 80).trim(); if (!subj) return { error: "Pick a subject." };
    const out = { ok: true, epoch: m.epoch, ids: {}, items: {}, gone: {} }; let changedMeta = false;
    for (const [kind, max] of Object.entries(KINDS)) {
      const key = dataKey(`sync-${kind}-${subj}`, id), doc = store.get(key) || { items: [], dead: {} };
      const items = new Map(doc.items.map((x) => [x.id, x])), dead = doc.dead || {}; let changed = false, size = m.sizes[key] || 0;
      for (const d of (Array.isArray(b.del?.[kind]) ? b.del[kind] : []).slice(0, 200)) if (okId(d)) { items.delete(d); dead[d] = Date.now(); changed = true; }
      if (changed) size = JSON.stringify([...items.values()]).length;
      for (const raw of (Array.isArray(b.put?.[kind]) ? b.put[kind] : []).slice(0, 100)) {
        const x = clean(kind, raw); if (!x) continue;
        const old = items.get(x.id); if (dead[x.id] && dead[x.id] >= x.d) { (out.gone[kind] ||= []).push(x.id); continue; } if (old && old.d >= x.d) continue;
        const len = JSON.stringify(x).length, before = old ? JSON.stringify(old).length : 0;
        if (len > MAX_ITEM + 1000 || used({ sizes: { ...m.sizes, [key]: size } }) + len - before > MAX_TOTAL) { out.full = true; continue; }
        items.set(x.id, x); delete dead[x.id]; size += len - before; changed = true;
      }
      const list = [...items.values()].sort((a, c) => c.d - a.d).slice(0, max);
      if (changed) {
        const keep = Object.fromEntries(Object.entries(dead).sort((a, c) => c[1] - a[1]).slice(0, MAX_DEAD));
        store.set(key, { items: list, dead: keep }); m.sizes[key] = JSON.stringify(list).length; changedMeta = true;
      }
      const have = b.have?.[kind] || {};
      out.ids[kind] = Object.fromEntries(list.map((x) => [x.id, x.d]));
      out.items[kind] = list.filter((x) => have[x.id] !== x.d);
    }
    if (changedMeta) store.set(metaKey(id), m);
    return { ...out, used: used(m), max: MAX_TOTAL };
  }
  return { info, choose, sync, wipe };
}
