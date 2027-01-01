// The study streak, counted here on the server from work the server itself handled: past-paper questions it checked,
// answers it had marked by the AI, and quizzes it made. The page only shows the result, so a day can't be added from the
// browser's saved data, and the time is the server's. The owner gives the free days by hand, on the Users page.
import crypto from "node:crypto";
import { localTime } from "./push.mjs";

export const GOAL = 5;        // questions that make a day count
export const OFF = 1;         // days off allowed in any 7 days
export const STEPS = [{ id: "badge", n: 7, label: "a badge" }, { id: "week", n: 30, label: "a free week", days: 7 }, { id: "month", n: 60, label: "a free month", days: 30 }];
const DAY = 86400000, AGAIN = 7 * DAY;   // the same question counts again after a week
const next = (d, n = 1) => new Date(Date.parse(d + "T12:00:00Z") + n * DAY).toISOString().slice(0, 10);
const gap = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
const hash = (s) => crypto.createHash("sha256").update(String(s)).digest("base64url").slice(0, 16);
// A long written question is more work than a short one: every 3 marks count as one question.
export const weight = (max) => Math.max(1, Math.min(10, Math.floor((Number(max) || 1) / 3)));

// days: { "2026-12-30": questions done }. One day off in any 7 keeps the streak; a second one starts it again.
export function streakOf(days, today) {
  const done = (d) => (days[d] || 0) >= GOAL, all = Object.keys(days).filter((d) => done(d) && d <= today).sort();
  let n = 0, best = 0, lastOff = null;
  if (all.length) for (let d = all[0]; d <= today; d = next(d)) {
    if (done(d)) { n++; best = Math.max(best, n); continue; }
    if (d === today || !n) continue;                                  // today isn't over yet
    if (lastOff && gap(lastOff, d) < 7) { n = 0; lastOff = null; } else lastOff = d;
  }
  return { streak: n, best, left: n && lastOff && gap(lastOff, today) < 7 ? 0 : OFF };
}

export function createStreak(store, dataKey, now = Date.now) {
  const keyOf = (id) => dataKey("work", id), blank = () => ({ tz: "UTC", days: {}, seen: {}, quiz: {}, last: 0, got: {}, given: {} });
  const load = (id) => ({ ...blank(), ...(store.get(keyOf(id)) || {}) }), save = (id, L) => store.set(keyOf(id), L);
  const today = (L) => localTime(L.tz, now()).date;
  // A finished piece of work. key stops the same question counting twice; quick stops answers clicked through without reading.
  function add(id, key, w = 1, quick = false) {
    const L = load(id), t = now(), k = hash(key), d = today(L);
    for (const x of Object.keys(L.seen)) if (t - L.seen[x] >= AGAIN) delete L.seen[x];
    if (L.seen[k] || (quick && t - L.last < 3000)) return false;
    L.seen[k] = t; L.last = t; L.days[d] = (L.days[d] || 0) + w;
    const S = streakOf(L.days, d); for (const s of STEPS) if (S.streak >= s.n && !L.got[s.id]) L.got[s.id] = d;
    save(id, L); return true;
  }
  // Marked by the AI: one answer ({awarded, max}) or a whole paper ({questions}). Blank or empty answers don't count.
  function marked(id, prompt, r, work) {
    const a = String(work?.a || "").trim(), real = a.length >= 20 && String(prompt).includes(a);
    if (Array.isArray(r?.questions)) { const w = r.questions.reduce((n, q) => n + (Number(q.awarded) > 0 ? weight(q.max) : 0), 0); return w > 0 && add(id, "m:" + prompt, Math.min(w, 60)); }
    return (Number(r?.awarded) > 0 || real) && add(id, work?.id ? "p:" + work.id : "m:" + prompt, weight(r?.max));
  }
  // A quiz the server made: its questions can be counted once each when they're answered.
  function issue(id, n) { const L = load(id), t = now(), w = crypto.randomBytes(6).toString("hex"); for (const x of Object.keys(L.quiz)) if (t - L.quiz[x].t > AGAIN) delete L.quiz[x]; L.quiz[w] = { t, n: Math.min(20, n) }; save(id, L); return w; }
  function quizAnswer(id, w, i) { const q = load(id).quiz[String(w)]; i = Number(i); return !!q && Number.isInteger(i) && i >= 0 && i < q.n && add(id, `q:${w}:${i}`, 1, true); }
  // rewards: whether this account has an end date, so free days mean something
  function view(id, tz, rewards) {
    const L = load(id); if (tz && tz !== L.tz) { try { localTime(tz, now()); L.tz = String(tz).slice(0, 60); save(id, L); } catch {} }
    const d = today(L), S = streakOf(L.days, d);
    return { ...S, today: L.days[d] || 0, goal: GOAL, week: Array.from({ length: 7 }, (_, i) => next(d, i - 6)).map((x) => ({ d: x, n: L.days[x] || 0 })),
      steps: STEPS.map((s) => ({ id: s.id, n: s.n, label: s.label, free: !!s.days, got: L.got[s.id] || null, given: !!L.given[s.id] })).filter((s) => rewards || !s.free) };
  }
  // For the Users page: free time that was earned and not added yet.
  const owed = (id) => { const L = load(id); return STEPS.filter((s) => s.days && L.got[s.id] && !L.given[s.id]).map((s) => ({ id: s.id, label: s.label, days: s.days, d: L.got[s.id] })); };
  function give(id, step) { const L = load(id); L.given[step] = now(); save(id, L); }
  return { add, marked, issue, quizAnswer, view, owed, give, wipe: (id) => store.del(keyOf(id)) };
}
