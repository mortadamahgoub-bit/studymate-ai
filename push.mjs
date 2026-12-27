// Study reminders on the student's phone or computer (Web Push), with no extra packages.
// The push itself carries no text: it only wakes the app's service worker, which asks this server (signed in) what to say.
// So nothing about a student ever passes through Google's, Apple's or Mozilla's push services.
import crypto from "node:crypto";

const HOSTS = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/;
const WINDOW = 120;   // minutes: a reminder that couldn't be sent on time is still sent up to 2 hours late
const MAX_SUBS = 6;   // devices per student
const FILE = "reminders.json";

export function okEndpoint(e) {
  try { const u = new URL(String(e)); return String(e).length < 1000 && u.protocol === "https:" && !u.port && !u.username && HOSTS.test(u.hostname) ? u.href : null; } catch { return null; }
}
// The wall clock where the student is: day of the week, minutes since midnight and the date.
export function localTime(tz, t = Date.now()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return { wd: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday), min: +p.hour * 60 + +p.minute, date: `${p.year}-${p.month}-${p.day}` };
}
// The date of the reminder that is due now ("" if none): today's, or yesterday's late-evening one just after midnight.
export function dueOn(r, t = Date.now()) {
  const [h, m] = r.time.split(":").map(Number), at = h * 60 + m;
  for (const back of [0, 1]) {
    const now = localTime(r.tz, t), day = back ? localTime(r.tz, t - 86400000) : now, late = now.min - at + back * 1440;
    if (late >= 0 && late < WINDOW && r.days.includes(day.wd) && r.last !== day.date) return day.date;
  }
  return "";
}

export function createPush({ store, online, studied, active, send = fetch }) {
  const all = () => store.get(FILE) || {}, save = (a) => store.set(FILE, a);
  function keys() {
    let v = store.get("vapid.json");
    if (!v?.jwk) {
      const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" }), j = publicKey.export({ format: "jwk" });
      v = { pub: Buffer.concat([Buffer.from([4]), Buffer.from(j.x, "base64url"), Buffer.from(j.y, "base64url")]).toString("base64url"), jwk: privateKey.export({ format: "jwk" }) };
      store.set("vapid.json", v);
    }
    return v;
  }
  function auth(endpoint) {
    const v = keys(), part = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const site = /^https:\/\//.test(process.env.RENDER_EXTERNAL_URL || "") ? process.env.RENDER_EXTERNAL_URL : "https://localhost";   // who is sending: the site itself, never a person's address
    const body = part({ typ: "JWT", alg: "ES256" }) + "." + part({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: site });
    const sig = crypto.sign("sha256", Buffer.from(body), { key: crypto.createPrivateKey({ key: v.jwk, format: "jwk" }), dsaEncoding: "ieee-p1363" }).toString("base64url");
    return `vapid t=${body}.${sig}, k=${v.pub}`;
  }
  // Sends one wake-up. "gone" means the browser dropped the subscription, so it should be forgotten.
  async function push(endpoint) {
    try {
      const r = await send(endpoint, { method: "POST", redirect: "manual", signal: AbortSignal.timeout(10000), headers: { TTL: "7200", Urgency: "high", Topic: "study", Authorization: auth(endpoint) } });
      return r.status === 404 || r.status === 410 ? "gone" : r.status >= 200 && r.status < 300 ? "sent" : "failed";
    } catch { return "failed"; }
  }
  async function deliver(id, endpoints) {
    const res = await Promise.all(endpoints.map(async (e) => [e, await push(e)])), gone = res.filter((x) => x[1] === "gone").map((x) => x[0]);
    if (gone.length) { const a = all(); if (a[id]) { a[id].subs = a[id].subs.filter((s) => !gone.includes(s)); save(a); } }
    return res.map((x) => x[1]);
  }

  const view = (r) => ({ key: keys().pub, on: !!r?.on, time: r?.time || "18:00", days: r?.days || [0, 1, 2, 3, 4, 5, 6], devices: r?.subs?.length || 0, online });
  function set(id, b) {
    const a = all(), r = a[id] || { on: false, time: "18:00", days: [0, 1, 2, 3, 4, 5, 6], tz: "UTC", subs: [], last: "" };
    if ("time" in b) { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(b.time))) return { error: "Pick a time." }; if (r.time !== b.time) r.last = ""; r.time = String(b.time); }
    if ("days" in b) { const d = [...new Set((Array.isArray(b.days) ? b.days : []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort(); if (!d.length) return { error: "Pick at least one day." }; r.days = d; }
    if (b.tz) { try { localTime(String(b.tz)); r.tz = String(b.tz).slice(0, 60); } catch { return { error: "Your phone's time zone wasn't recognised." }; } }
    if (b.endpoint) { const e = okEndpoint(b.endpoint); if (!e) return { error: "This browser's reminder service isn't supported." };
      for (const [o, x] of Object.entries(a)) if (o !== id && x.subs?.includes(e)) x.subs = x.subs.filter((s) => s !== e);   // a shared phone reminds whoever turned it on last
      r.subs = [...r.subs.filter((s) => s !== e), e].slice(-MAX_SUBS); }
    if (b.drop) r.subs = r.subs.filter((s) => s !== b.drop);
    if ("on" in b) r.on = !!b.on;
    a[id] = r; save(a); return { ok: true, ...view(r) };
  }
  const get = (id) => view(all()[id]);
  async function test(id, endpoint) {
    const r = all()[id]; if (!r?.subs?.length) return { error: "Turn reminders on for this device first." };
    const to = r.subs.includes(endpoint) ? [endpoint] : r.subs, res = await deliver(id, to);
    return res.includes("sent") ? { ok: true } : { error: res.includes("gone") ? "This device stopped accepting reminders. Turn them off and on again." : "The reminder couldn't be sent. Try again in a minute." };
  }
  function wipe(id) { const a = all(); if (a[id]) { delete a[id]; save(a); } }

  let running = false, lastRun = 0;
  async function tick(t = Date.now()) {
    if (running || t - lastRun < 20000) return 0; running = true; lastRun = t; let n = 0;
    try {
      const a = all(), due = [];
      for (const [id, r] of Object.entries(a)) {
        if (!r.on || !r.subs?.length) continue;
        let day = ""; try { day = dueOn(r, t); } catch {} if (!day) continue;
        r.last = day;   // marked first, so two checks at once can't remind twice
        if (active(id) && !studied(id, day, r.tz)) due.push([id, r.subs.slice()]);
        n++;
      }
      if (n) save(a);
      for (const [id, subs] of due) await deliver(id, subs);
      return due.length;
    } finally { running = false; }
  }
  return { get, set, test, tick, wipe, keys };
}
