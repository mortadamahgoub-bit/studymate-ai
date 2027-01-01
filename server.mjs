// Study mate AI: local server. Serves the app and talks to Claude so your key never sits in the browser.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import os from "node:os";
import { exec } from "node:child_process";
import Anthropic from "@anthropic-ai/sdk";
import { Library, matches } from "./library.mjs";
import * as X from "./extras.mjs";
import { createAccounts } from "./accounts.mjs";
import { openStore } from "./store.mjs";
import { pickPapers, ppContext, listOfficial, loadOfficial, loadStatus, buildMix, marksReady, practice, officialAnswer, ensureMs, paperList, loadPair, officialUrl, initPaperChecks, splitQuestions, topicQuestions, onlineUrl } from "./pastpapers.mjs";
import { Downloader, CATALOG } from "./downloader.mjs";
import * as OR from "./openrouter.mjs";
import { createPaid } from "./paid.mjs";
import { createSync } from "./sync.mjs";
import { createPush, localTime } from "./push.mjs";
import { createStreak } from "./streak.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 5173;
const CONFIG = path.join(here, "config.json");
const MODELS = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"];
const EFFORTS = ["low", "medium", "high"];

function readConfig() { try { return JSON.parse(fs.readFileSync(CONFIG, "utf8")) || {}; } catch { return {}; } }
const savedKey = () => readConfig().apiKey || "";
const orKey = () => readConfig().openrouterKey || process.env.OPENROUTER_API_KEY || "";
function makeClient() {
  const key = savedKey();
  // With no saved key, the SDK uses ANTHROPIC_API_KEY or an `ant auth login` profile.
  try { return key ? new Anthropic({ apiKey: key }) : new Anthropic(); } catch { return null; }
}
let client = makeClient();
const hasAnthropic = () => !!client && !!(savedKey() || process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || fs.existsSync(path.join(os.homedir(), ".config", "anthropic")));
const hasCredentials = () => hasAnthropic() || !!orKey();
// Which service answers: OpenRouter model ids have a "/" in them; Claude ids go to Anthropic when there's a Claude key.
function route(model) {
  if (orKey() && (String(model || "").includes("/") || !hasAnthropic())) return "openrouter";
  return "anthropic";
}
function statusInfo() {
  const models = [];
  if (hasAnthropic()) models.push(
    { id: "claude-opus-5-5", label: "Claude Opus 5.5 (smartest)", vision: true },
    { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5 (cheaper)", vision: true },
    { id: "claude-haiku-5-5", label: "Claude Haiku 5.5 (cheapest)", vision: true });
  if (orKey()) models.push(...OR.OR_MODELS.map((m) => ({ ...m, label: "OpenRouter: " + m.label })));
  return { online: ONLINE, ready: hasCredentials(), anthropic: hasAnthropic(), openrouter: !!orKey(), savedKey: !!savedKey(), models, default: models[0]?.id || "" };
}
const LIB_DIR = path.join(here, "Library");
const library = new Library(LIB_DIR, path.join(here, ".library-cache"));
library.scan();
const rescanSoon = () => { clearTimeout(library.t); library.t = setTimeout(() => library.scan(), 3000); };
try { fs.watch(LIB_DIR, { recursive: true }, rescanSoon); } catch {}
const downloader = new Downloader(LIB_DIR, rescanSoon);

// Small key-value store for progress, flashcard decks and exam dates (kept in the app's data folder).
const DATA_DIR = path.join(here, "data");
fs.mkdirSync(DATA_DIR, { recursive: true });
const store = await openStore(DATA_DIR);
const ONLINE = store.online;   // running on an online host (Render + Neon) instead of the student's PC
const PAID = createPaid(store, orKey); OR.usePaid(PAID);   // the fast paid AI that steps in when the usual ones are slow or busy
const getInviteCode = () => process.env.INVITE_CODE || store.get("settings.json")?.invite || "";
const ACC = createAccounts(store, getInviteCode, ONLINE);
// The official paper list (public/papers.js) on the server too, so plans with chosen units can be enforced.
const PAPERS = (() => { try { const w = {}; new Function("window", fs.readFileSync(path.join(here, "public", "papers.js"), "utf8"))(w); return w.PAPERS || {}; } catch { return {}; } })();
const unitId = (p) => (String(p.p).match(/\(([A-Z]{2,4}\d{2})\)/) || [])[1] || String(p.p).split(":")[0].replace(/\s*\(.*\)/, "").trim();   // e.g. WPH11, Paper 1F, Paper 4
function unitPattern(code, units) {
  if (!Array.isArray(units) || !units.length) return "";
  const list = Object.entries(PAPERS).filter(([k]) => k.endsWith("-" + code)).flatMap(([, l]) => l).filter((p) => p.m && units.includes(unitId(p)));
  return list.length ? "(?:" + list.map((p) => `(?:${p.m})`).join("|") + ")" : "";
}
// The same limit for any file of a subject by its name: question papers, mark schemes and examiner reports of units outside
// the plan are left out. Files that belong to no single unit (grade boundaries, a student's own notes) are kept.
function unitFile(code, units) {
  const allow = unitPattern(code, units); if (!allow) return null;
  const re = new RegExp(allow, "i"), known = new RegExp(unitPattern(code, Object.entries(PAPERS).filter(([k]) => k.endsWith("-" + code)).flatMap(([, l]) => l).map(unitId)), "i");
  return (file) => {
    const n = path.basename(String(file)).toLowerCase();
    const q = n.replace(/^(\d{4}_[msw]\d\d)_(?:ms|in|ci|sf|ir)_/, "$1_qp_").replace(/^([a-z0-9]+[-_][a-z0-9]+[-_])(?:msc|rms|ms|pef|er)(?=[-_])/, "$1que");
    return re.test(q) || !(known.test(q) || /^w[a-z]{2}\d\d[-_]/.test(q));
  };
}
const planFiles = (req, me, code) => (me?.plan?.units && !isAdmin(req, me) ? unitFile(String(code || ""), me.plan.units[code]) : null);
initPaperChecks(store);   // hide papers the boards keep locked
if (ONLINE) { library.walk = () => []; library.scan(); }   // online there is no Library folder of one's own, only the note that ships in it for the PC version
// The owner: whoever sits at the PC, or online the account named in ADMIN_USER. They can reset passwords and set the invite code.
const isAdmin = (req, me) => X.isLocal(req) || (!!process.env.ADMIN_USER && me?.user === process.env.ADMIN_USER.trim().toLowerCase());   // the owner
const isOwnerAcct = (p) => !!process.env.ADMIN_USER && p?.user === process.env.ADMIN_USER.trim().toLowerCase();
// Who may use the Users page: the owner after entering the page password, or an admin (no page password).
function staff(req, me) {
  if (!me) return null;
  if (isAdmin(req, me)) return ACC.isUnlocked(req) ? "owner" : "locked";
  return me.role === "admin" ? "admin" : null;
}
function audit(me, action, target) { const l = store.get("auditlog.json") || []; l.unshift({ d: Date.now(), by: me?.user || "?", action, target: target || "" }); store.set("auditlog.json", l.slice(0, 300)); }
// Online, everyone shares one OpenRouter key, so each student gets a daily number of AI requests.
// The owner sets a default and per-student limits in Settings (saved in limits.json). That setting wins over DAILY_LIMIT
// in the host's settings, which is only used until the owner saves one. Counts are saved too, so a restart or sleep doesn't reset them.
const todayUTC = () => new Date().toISOString().slice(0, 10);
const LIM = () => store.get("limits.json") || {};
const defaultLimit = () => { const l = LIM(); return Number.isFinite(l.def) ? l.def : Number(process.env.DAILY_LIMIT) || 30; };
const limitFor = (id) => { const v = LIM().per?.[id]; return Number.isFinite(v) ? v : defaultLimit(); };
function usage() { let u = store.get("usage.json"); if (!u || u.day !== todayUTC()) u = { day: todayUTC(), n: {} }; return u; }
function overLimit(me) {
  if (!ONLINE || !me) return false;
  const u = usage(), n = (u.n[me.id] || 0) + 1;
  if (n > limitFor(me.id)) return true;            // a refused request isn't counted
  u.n[me.id] = n; store.set("usage.json", u);
  const h = store.get("usagehist.json") || {}, day = todayUTC(), mine = (h[me.id] ||= {}); mine[day] = (mine[day] || 0) + 1;
  for (const d of Object.keys(mine)) if (d < new Date(Date.now() - 31 * 86400000).toISOString().slice(0, 10)) delete mine[d];
  store.set("usagehist.json", h); return false;
}
// The general chat isn't about studying, and it shares the same AI requests as the study tools. So the owner chooses whether
// students can use it, and it stops for everyone once it has used its own share of the day.
const GEN = () => { const g = LIM().gen || {}; return { all: !!g.all, cap: Number.isFinite(g.cap) ? g.cap : 20, each: Number.isFinite(g.each) ? g.each : 10 }; };
const genAllowed = (req, me) => isAdmin(req, me) || GEN().all;
const genAllLeft = () => (ONLINE ? Math.max(0, GEN().cap - (usage().gen || 0)) : null);   // the whole app's share: only the owner sees this number, on the Users page
// How many messages this person has left today. The owner has no number of their own, so theirs is what's left of the whole share.
function genLeft(req, me) {
  if (!ONLINE) return null;
  const u = usage(), day = Math.max(0, limitFor(me.id) - (u.n[me.id] || 0)), all = genAllLeft();
  return isAdmin(req, me) ? Math.min(all, day) : all === 0 ? 0 : Math.min(day, Math.max(0, GEN().each - (u.genBy?.[me.id] || 0)));
}
const GEN_SYSTEM = () => `You are a friendly, capable general assistant in an app. You can help with anything: everyday questions, writing, ideas, advice, languages, coding, plans, or just a chat. This is not a study tool, so don't steer the conversation towards schoolwork or exams unless the person asks.
Answer in the language the person writes in. Match the length of the answer to the question: short for simple ones. Use Markdown where it helps, and put code in fenced code blocks. Write any maths in LaTeX between \\( and \\) inline, or \\[ and \\] for display.
Today is ${new Date().toISOString().slice(0, 10)}. You can't search the web, so say when something may have changed since you were trained. If you don't know, say so instead of guessing.
Many people here are school students, some under 18. Keep everything suitable for that age: nothing sexual, no help with self-harm, violence, drugs or breaking the law. If someone seems to be in danger or thinking about hurting themselves, respond kindly and encourage them to talk to an adult they trust or their local emergency number now.
If asked which AI you are, say you are the AI model named under your answer, running in this app.`;
// The student's exam session plan, as numbers only: how many tasks, how many done, what's due.
function planSummary(v) {
  const sp = Array.isArray(v) ? v[0] : null; if (!sp || !Array.isArray(sp.tasks)) return null;
  const today = new Date().toISOString().slice(0, 10), t = sp.tasks;
  return { series: String(sp.cfg?.series || ""), made: +sp.made || 0, total: t.length, done: t.filter((x) => x.done).length, due: t.filter((x) => String(x.d) <= today).length,
    dueDone: t.filter((x) => String(x.d) <= today && x.done).length, mocks: t.filter((x) => x.type === "mock").length, mocksDone: t.filter((x) => x.type === "mock" && x.done).length,
    exams: (Array.isArray(sp.exams) ? sp.exams : []).slice(0, 30).map((x) => ({ k: String(x.k), paper: String(x.paper).slice(0, 80), date: String(x.date).slice(0, 10) })) };
}
// What the owner sees about one student: account facts and study numbers, never chats, answers or photos.
function studentSummary(id) {
  const prog = store.get(dataKey("progress", id)) || [], mis = store.get(dataKey("mistakes", id)) || [], DAYMS = 86400000;
  const graded = prog.filter((r) => r.k && r.src !== "cards" && !/^MOCK:/.test(r.t)), mocks = prog.filter((r) => /^MOCK:/.test(r.t)).sort((a, b) => b.d - a.d);
  const subj = {}; for (const r of graded) { const x = (subj[r.k] ||= { s: 0, m: 0, n: 0, last: 0 }); x.s += r.s; x.m += r.m; x.n++; x.last = Math.max(x.last, r.d || 0); }
  const topics = {}; for (const r of graded) { const x = (topics[r.k + "|" + r.t] ||= { k: r.k, t: r.t, s: 0, m: 0, n: 0 }); x.s += r.s; x.m += r.m; x.n++; }
  const days = {}; for (const r of prog) { const d = new Date(r.d || 0).toISOString().slice(0, 10); days[d] = (days[d] || 0) + 1; }
  const since = (n) => graded.filter((r) => r.d > Date.now() - n * DAYMS);
  return {
    answers: graded.length, accuracy: graded.reduce((a, r) => a + r.m, 0) ? Math.round((graded.reduce((a, r) => a + r.s, 0) / graded.reduce((a, r) => a + r.m, 0)) * 100) : null,
    week: since(7).length, subjects: Object.entries(subj).map(([k, v]) => ({ k, n: v.n, pct: v.m ? Math.round((v.s / v.m) * 100) : null, last: v.last })).sort((a, b) => b.n - a.n),
    weak: Object.values(topics).filter((t) => t.m && t.n >= 2).map((t) => ({ k: t.k, t: t.t, n: t.n, pct: Math.round((t.s / t.m) * 100) })).sort((a, b) => a.pct - b.pct).slice(0, 8),
    mocks: mocks.slice(0, 10).map((m) => ({ k: m.k, t: m.t.replace(/^MOCK:\s*/, ""), s: m.s, m: m.m, g: m.g || "", d: m.d })),
    mistakesOpen: mis.filter((m) => !m.fixed).length, mistakesFixed: mis.filter((m) => m.fixed).length,
    activity: days, usage: (store.get("usagehist.json") || {})[id] || {}, examPlan: planSummary(store.get(dataKey("splan", id))),
  };
}
const dataKey = (k, p) => (p === "main" ? "" : `profiles/${String(p).replace(/[^a-z0-9_-]/gi, "")}/`) + String(k).replace(/[^a-z0-9_-]/gi, "_") + ".json";

const STREAK = createStreak(store, dataKey);   // days of real work, and the rewards for them
const hasEnd = (p) => p.role !== "admin" && !isOwnerAcct(p) && !!(p.ends || p.lenDays);   // free days only mean something for an account that ends
const lastText = (b) => { const c = b.messages?.at(-1)?.content; return typeof c === "string" ? c : (Array.isArray(c) ? c : []).map((x) => x.text || "").join("\n"); };
const SYNC = createSync(store, dataKey);   // chats and notes saved to the account
const PUSH = createPush({ store, online: ONLINE,
  active: (id) => ACC.admin().some((p) => p.id === id && !p.paused && !p.ended),
  studied: (id, day, tz) => (store.get(dataKey("progress", id)) || []).slice(-200).some((r) => r.d && localTime(tz, r.d).date === day) });
setInterval(() => PUSH.tick().catch((e) => console.error("Reminders:", e.message)), 60000).unref();
const forget = (id) => { SYNC.wipe(id); PUSH.wipe(id); STREAK.wipe(id); };   // when an account is deleted
// What a reminder says: the student's own next steps, made without AI.
function reminderText(id) {
  const today = new Date().toISOString().slice(0, 10), get = (k) => { const v = store.get(dataKey(k, id)); return Array.isArray(v) ? v : []; };
  const tasks = (get("splan")[0]?.tasks || []).filter((t) => String(t.d) <= today && !t.done).length, mist = get("mistakes").filter((m) => !m.fixed).length, cards = get("deck").filter((c) => c.due <= Date.now()).length;
  const n = (c, w) => `${c} ${w}${c === 1 ? "" : "s"}`;
  if (tasks) return { body: `You have ${n(tasks, "task")} on your exam plan. Start with one.`, go: "plan" };
  if (mist) return { body: `${n(mist, "mistake")} to put right. Ten minutes is enough to fix a few.`, go: "mist" };
  if (cards) return { body: `${n(cards, "flashcard")} ready to review.`, go: "cards" };
  return { body: "Ten minutes of practice keeps your streak going.", go: "pp" };
}

// Turn Library search results into a block the tutor reads before answering.
function libraryContext(lib, only = null) {
  if (!lib || !lib.query) return { text: "", sources: [] };
  let hits = library.search(lib.query, { code: lib.code, subject: lib.subject, types: lib.types, k: lib.k || 8, only });
  if (lib.tips) {
    const tips = library.search(lib.query, { code: lib.code, subject: lib.subject, types: ["Examiner report"], k: 3, only });
    hits = hits.concat(tips.filter((t) => !hits.some((h) => h.rel === t.rel && h.page === t.page)));
  }
  if (!hits.length) return { text: "", sources: [] };
  const label = (h) => `${h.name}, p.${h.page}`;
  const text = `\n\nExcerpts from the student's own Library (past papers, mark schemes, examiner reports, books and notes). Use them when they are relevant, quote mark-scheme wording where it helps, and cite them as [${"file, p.N"}]. Never say something comes from them when it doesn't. Ignore excerpts that are not about this question.${lib.tips ? " When an examiner report excerpt is relevant, end with a short line starting \"Examiner tip:\" that passes on what examiners said students get wrong, citing it." : ""}\n` +
    hits.map((h) => `<excerpt source="${label(h)}"${h.type ? ` type="${h.type}"` : ""}>\n${h.text}\n</excerpt>`).join("\n");
  return { text, sources: hits.map((h) => ({ rel: h.rel, name: h.name, page: h.page, type: h.type })) };
}
// A whole paper (plus its mark scheme, if present) for "quiz me from this paper".
// The part of a mark scheme for one question: the page where that question number starts, and the next one.
// Paper patterns come from papers.js; refuse anything that isn't a plain, short pattern.
function safePattern(m) { const v = String(m || "^$").slice(0, 800); try { new RegExp(v); return v; } catch { return "^$"; } }
function msPart(msRel, num) {
  const pages = library.files[msRel]?.pages || [], re = new RegExp(`(^|\\n)\\s*(Question\\s*)?${num}\\s*(\\(|[a-z]\\b|\\s|$)`, "i");
  // Skip the general marking principles at the front: start at the first page of the answer table if there is one.
  const from = Math.max(1, pages.findIndex((t) => /Question\s+Answer\s+Marks/i.test(t)));
  let i = pages.findIndex((t, k) => k >= from && re.test(t)); if (i < 0) i = pages.findIndex((t) => re.test(t));
  if (i < 0) return library.text(msRel, 12000);
  return pages.slice(i, i + 2).map((t, k) => `[Page ${i + k + 1}]\n${t}`).join("\n").slice(0, 9000);
}
// Before marking: the papers and mark schemes being used must be loaded (the online app drops old ones to save memory).
async function needMs(b) {
  const rels = [...new Set([...(Array.isArray(b.msq) ? b.msq.map((q) => String(q?.rel || "")) : []), ...(b.msOnly && Array.isArray(b.files) ? b.files.map(String) : [])])].filter((r) => /^Online\/[^/]+\/[^/]+$/.test(r)).slice(0, 40);
  await Promise.all(rels.map(async (r) => { const code = r.split("/")[1]; try { if (!library.files[r]) await loadPair(library, code, path.basename(r)); else await ensureMs(library, code, r); } catch {} }));
}
function papersContext(rels, msOnly, msq) {
  if (Array.isArray(msq) && msq.length) {   // marking a mix: the official mark scheme part for each question
    return "\n\nOfficial mark scheme extracts for the questions being marked:\n" + msq.slice(0, 40).map((q) => { const ms = library.files[q.rel] && library.markSchemeFor(q.rel);
      return ms ? `<mark_scheme paper="${path.basename(q.rel)}" question="${String(q.num).replace(/[^0-9a-z()]/gi, "")}" file="${path.basename(ms)}">${msPart(ms, String(q.num).replace(/\D/g, ""))}</mark_scheme>` : `<mark_scheme paper="${path.basename(q.rel)}" question="${q.num}">(not available)</mark_scheme>`; }).join("\n");
  }
  if (msOnly) {   // marking a mix: only the official mark schemes are needed
    const ms = [...new Set((rels || []).filter((r) => library.files[r]).map((r) => library.markSchemeFor(r)).filter(Boolean))].slice(0, 10);
    return ms.length ? "\n\nOfficial mark schemes for the questions being marked:\n" + ms.map((m) => `<mark_scheme name="${path.basename(m)}">${library.text(m, Math.floor(120000 / ms.length))}</mark_scheme>`).join("\n") : "";
  }
  const remote = (rels || []).filter((r) => String(r).startsWith("pp:")).slice(0, 6);
  if (remote.length) return "\n\nReal past papers from the board's public website, with their official mark schemes. Build questions from these.\n" + ppContext(remote, Math.floor(90000 / remote.length));
  const list = (rels || []).filter((r) => library.files[r]).slice(0, 6);
  if (!list.length) return "";
  const per = Math.floor(90000 / list.length);
  return "\n\nReal past papers from the student's Library, with mark schemes where available. Build questions from these.\n" + list.map((r) => {
    const ms = library.markSchemeFor(r);
    return `<paper name="${path.basename(r)}">${library.text(r, per * 0.6)}</paper>` + (ms ? `\n<mark_scheme name="${path.basename(ms)}">${library.text(ms, per * 0.4)}</mark_scheme>` : "");
  }).join("\n");
}
function paperContext(rel) {
  if (!rel || !library.files[rel]) return "";
  const ms = library.markSchemeFor(rel);
  return `\n\nThe student picked this paper from their Library. Base the questions closely on it.\n<paper name="${path.basename(rel)}">${library.text(rel, 60000)}</paper>` +
    (ms ? `\n<mark_scheme name="${path.basename(ms)}">${library.text(ms, 40000)}</mark_scheme>` : "");
}

const send = (res, code, obj) => {
  res.writeHead(code, { "Content-Type": "application/json" });
  res.end(JSON.stringify(obj));
};
const readBody = (req) => req._body ||= new Promise((ok, bad) => {
  let s = "";
  req.on("data", (c) => { s += c; if (s.length > 25e6) { bad(new Error("Request too large")); req.destroy(); } });
  req.on("end", () => { try { ok(s ? JSON.parse(s) : {}); } catch (e) { bad(e); } });
});
const pick = (v, list, d) => (list.includes(v) ? v : d);

function errText(e) {
  if (/resolve authentication|apiKey/i.test(e?.message || "")) return "No API key yet. Open Settings and paste your key.";
  if (e instanceof Anthropic.AuthenticationError) return "Your API key was not accepted. Open Settings and paste a valid key.";
  if (e instanceof Anthropic.PermissionDeniedError) return "This key can't use that model. Try another model in Settings.";
  if (e instanceof Anthropic.RateLimitError) return "Too many requests right now. Wait a minute and try again.";
  if (e instanceof Anthropic.APIConnectionError) return "Couldn't reach Claude. Check your internet connection.";
  if (e instanceof Anthropic.APIError) return `Claude returned an error${e.status ? ` (${e.status})` : ""}: ${e.message}`;
  return e?.message || "Something went wrong.";
}

// Build the request, adding server-side refusal fallbacks where the model supports them.
function params({ model, effort, system, messages, maxTokens, format }) {
  const p = {
    model, max_tokens: maxTokens, system, messages,
    thinking: { type: "adaptive" },
    output_config: { effort, ...(format ? { format } : {}) },
  };
  if (model !== "claude-haiku-5-5") { p.betas = ["server-side-fallback-2026-07-01"]; p.fallbacks = "default"; }
  return p;
}

async function chat(req, res) {
  const b = await readBody(req);
  if (b.work) {   // an answer marked in words: read the score from what the AI wrote
    const write = res.write.bind(res), end = res.end.bind(res); let out = "";
    res.write = (t, ...a) => { out += t; return write(t, ...a); };
    res.end = (t, ...a) => { if (t) out += t; const m = res.statusCode === 200 && out.match(/Score:\W{0,4}(\d+(?:\.\d+)?)\s*\/\s*(\d+)/i); if (m) countWork(req, { ...b, work: { a: b.work.a } }, { awarded: +m[1], max: +m[2] }); return end(t, ...a); };
  }
  if (route(b.model) === "openrouter") return orChat(req, res, b);
  if (!client) return send(res, 400, { error: "No API key yet. Open Settings to add one." });
  const model = pick(b.model, MODELS, MODELS[0]);
  const effort = pick(b.effort, EFFORTS, "medium");
  const lc = libraryContext(b.library, planFiles(req, ACC.who(req), b.library?.code));
  const p = params({ model, effort, system: String(b.system || "") + lc.text + paperContext(b.fromFile), messages: b.messages, maxTokens: 32000 });
  const stream = client.beta.messages.stream(p);
  let started = false;
  const start = () => { if (!started) { started = true; res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Sources": encodeURIComponent(JSON.stringify(lc.sources)) }); } };
  stream.on("text", (t) => { start(); res.write(t); });
  req.on("close", () => { if (!res.writableEnded) stream.abort(); });
  try {
    const msg = await stream.finalMessage();
    start();
    if (msg.stop_reason === "refusal") res.write("\n\n_I can't help with that one. Try asking about it in a different way._");
    if (msg.stop_reason === "max_tokens") res.write("\n\n_(Answer cut short. Ask me to continue.)_");
    res.end();
  } catch (e) {
    if (started) { res.end(`\n\n_Error: ${errText(e)}_`); } else send(res, 502, { error: errText(e) });
  }
}

// Marked answers and new quizzes count towards the streak here, once the AI has really answered.
function countWork(req, b, data) {
  try {
    const me = b.work && ACC.who(req); if (!me) return {};
    if (b.work.quiz) return Array.isArray(data?.questions) && data.questions.length ? { w: STREAK.issue(me.id, data.questions.length) } : {};
    STREAK.marked(me.id, lastText(b), data, b.work);
  } catch (e) { console.error("  Streak:", e.message); }
  return {};
}
async function json(req, res) {
  const b = await readBody(req);
  if (route(b.model) === "openrouter") {
    await needMs(b);
    const extra = libraryContext(b.library, planFiles(req, ACC.who(req), b.library?.code)).text + paperContext(b.fromFile) + papersContext(b.files, b.msOnly, b.msq);
    try { const data = await (b.partial ? OR.getCards : OR.getJSON)(orKey(), { model: b.model, system: String(b.system || "") + extra, messages: b.messages || [], schema: b.schema, job: b.effort === "low" ? "fast" : "strong" }); return send(res, 200, { data, ...countWork(req, b, data) }); }
    catch (e) { return send(res, 502, { error: OR.orErrText(e) }); }
  }
  if (!client) return send(res, 400, { error: "No API key yet. Open Settings to add one." });
  const model = pick(b.model, MODELS, MODELS[0]);
  const effort = pick(b.effort, EFFORTS, "medium");
  await needMs(b);
  const extra = libraryContext(b.library, planFiles(req, ACC.who(req), b.library?.code)).text + paperContext(b.fromFile) + papersContext(b.files, b.msOnly, b.msq);
  const p = params({ model, effort, system: String(b.system || "") + extra, messages: b.messages, maxTokens: 32000,
    format: { type: "json_schema", schema: b.schema } });
  try {
    const msg = await client.beta.messages.stream(p).finalMessage();
    if (msg.stop_reason === "refusal") return send(res, 422, { error: "Claude declined this request. Try a different topic." });
    const text = msg.content.filter((c) => c.type === "text").map((c) => c.text).join("");
    const data = JSON.parse(text); send(res, 200, { data, ...countWork(req, b, data) });
  } catch (e) { send(res, 502, { error: errText(e) }); }
}

async function orChat(req, res, b) {
  const lc = libraryContext(b.library, planFiles(req, ACC.who(req), b.library?.code));
  const ac = new AbortController();
  res.on("close", () => { if (!res.writableEnded) ac.abort(); });
  let started = false;
  const start = () => { if (!started) { started = true; res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Sources": encodeURIComponent(JSON.stringify(lc.sources)) }); } };
  try {
    const { finish } = await OR.streamChat(orKey(), { model: b.model, system: String(b.system || "") + lc.text + paperContext(b.fromFile), messages: b.messages || [], signal: ac.signal, effort: b.effort === "high" ? "medium" : "low",
      onText: (t) => { start(); res.write(t); } });
    start();
    if (finish === "length") res.write("\n\n_(Answer cut short. Ask me to continue.)_");
    res.end();
  } catch (e) {
    if (ac.signal.aborted) return res.end();
    if (started) res.end(`\n\n_Error: ${OR.orErrText(e)}_`); else send(res, 502, { error: OR.orErrText(e) });
  }
}

// The models offered in the general chat: OpenRouter's free ones, plus Claude for the owner when there's a Claude key (it costs money).
async function genModels(req, me) {
  const out = orKey() ? await OR.chatModels() : [];
  if (hasAnthropic() && isAdmin(req, me)) out.push(...[["claude-opus-5-5", "Claude Opus 5.5"], ["claude-sonnet-5-5", "Claude Sonnet 5.5"], ["claude-haiku-5-5", "Claude Haiku 5.5"]].map(([id, label]) => ({ id, label, maker: "Anthropic", vision: true, paid: true })));
  return out;
}
async function generalChat(req, res, me) {
  if (!genAllowed(req, me)) return send(res, 403, { error: "The owner hasn't turned on the general chat for students." });
  const b = await readBody(req), list = await genModels(req, me);
  if (!list.length) return send(res, 400, { error: "No API key yet. Open Settings to add one." });
  const messages = (Array.isArray(b.messages) ? b.messages : []).slice(-40).filter((m) => (m?.role === "user" || m?.role === "assistant") && m.content);
  if (messages.at(-1)?.role !== "user") return send(res, 400, { error: "Type a message first." });
  if (ONLINE && !isAdmin(req, me) && (usage().genBy?.[me.id] || 0) >= GEN().each) return send(res, 429, { error: "You've used all your AI chat messages for today. They come back at midnight (UTC)." });
  if (genAllLeft() === 0) return send(res, 429, { error: "AI chat has reached its limit for today. It works again after midnight (UTC). The study tools aren't affected." });
  if (overLimit(me)) return send(res, 429, { error: `You've used today's ${limitFor(me.id)} AI requests. They reset at midnight (UTC).` });
  if (ONLINE) { const u = usage(); u.gen = (u.gen || 0) + 1; (u.genBy ||= {})[me.id] = (u.genBy[me.id] || 0) + 1; store.set("usage.json", u); }
  const model = (list.find((m) => m.id === b.model) || list[0]).id, ac = new AbortController();
  res.on("close", () => { if (!res.writableEnded) ac.abort(); });
  let started = false, name = "";
  const start = () => { if (!started) { started = true; res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Model": encodeURIComponent(name) }); } };
  const onText = (t) => { start(); res.write(t); };
  const claude = model.startsWith("claude-"), say = (e) => (claude ? errText(e) : e?.status === 429 ? "The AI is busy or has reached its limit for now. Wait a minute and try again, or pick another model." : e?.status === 402 ? "That model isn't available. Pick another model." : [408, 502, 503].includes(e?.status) ? "The AI didn't answer in time. Try again, or pick another model." : OR.orErrText(e));
  try {
    let cut;
    if (claude) {
      name = list.find((m) => m.id === model).label;
      const s = client.beta.messages.stream(params({ model, effort: "medium", system: GEN_SYSTEM(), messages, maxTokens: 32000 }), { signal: ac.signal }); s.on("text", onText);
      const msg = await s.finalMessage(); cut = msg.stop_reason === "max_tokens"; start();
      if (msg.stop_reason === "refusal") res.write("\n\n_I can't help with that one._");
    } else cut = (await OR.streamChat(orKey(), { model, system: GEN_SYSTEM(), messages, signal: ac.signal, onText, onModel: (id) => { name = OR.modelName(id); } })).finish === "length";
    if (cut) res.write("\n\n_(Answer cut short. Ask me to continue.)_");
    res.end();
  } catch (e) {
    if (ac.signal.aborted) return res.end();
    if (started) res.end(`\n\n_Error: ${say(e)}_`); else send(res, 502, { error: say(e) });
  }
}

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".json": "application/json", ".txt": "text/plain; charset=utf-8", ".webmanifest": "application/manifest+json" };

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    res.setHeader("X-Content-Type-Options", "nosniff"); res.setHeader("X-Frame-Options", "SAMEORIGIN"); res.setHeader("Content-Security-Policy", "frame-ancestors 'self'");   // the app may show its own papers in frames; other sites still can't embed it res.setHeader("Referrer-Policy", "no-referrer");
    if (ONLINE) res.setHeader("Strict-Transport-Security", "max-age=31536000");
    // Only the app's own pages may change things (stops other websites from calling the app in the background).
    if (req.method !== "GET" && req.headers.origin) { let ok = false; try { ok = new URL(req.headers.origin).host === req.headers.host; } catch {} if (!ok) return send(res, 403, { error: "Not allowed" }); }
    // Accounts: signing up, in and out is open; everything else needs a signed-in student.
    if (url.pathname.startsWith("/api/account/")) {
      const a = url.pathname.slice(13);
      if (req.method === "GET" && a === "info") { const w = ACC.who(req); return send(res, 200, { ...ACC.info(req), hasCode: ACC.hasCode(req), admin: !!w && isAdmin(req, w), staff: !!w && (isAdmin(req, w) || w.role === "admin") }); }
      if (req.method === "GET" && a === "invite") { const w = ACC.who(req); if (!w || !isAdmin(req, w)) return send(res, 403, { error: "Only the owner can see the invite link." }); return send(res, 200, { code: String(getInviteCode() || "") }); }
      if (req.method === "POST") {
        const b = await readBody(req), was = a === "delete" ? ACC.who(req) : null;
        const r = a === "signup" ? ACC.signup(req, res, b) : a === "login" ? ACC.login(req, res, b) : a === "logout" ? ACC.logout(req, res)
          : a === "recover" ? ACC.recover(req, res, b) : a === "newcode" ? ACC.newCode(req, b)
          : a === "rename" ? ACC.rename(req, b) : a === "password" ? ACC.password(req, b) : a === "delete" ? ACC.remove(req, b)
          : a === "reset" && staff(req, ACC.who(req)) === "owner" ? ACC.reset(b) : { error: a === "reset" ? "Open the Users page with the page password first." : "Not found" };
        if (r.ok && was) forget(was.id);
        return send(res, r.ok ? 200 : 400, r);
      }
    }
    // Wakes the reminder check when the online host has been asleep (called on a schedule from GitHub). It says nothing about anyone.
    if (url.pathname === "/api/reminders/tick" && req.method === "GET") { await PUSH.tick(); return send(res, 200, { ok: true }); }
    let me = null;
    if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/file/")) {
      me = ACC.who(req);
      if (!me) return url.pathname === "/api/status" ? send(res, 200, { needLogin: true }) : send(res, 401, { error: "Sign in first.", needLogin: true });
      // A new account has to choose its own password before anything else works.
      if (me.mustChange && url.pathname !== "/api/status") return send(res, 403, { error: "Choose your own password first.", mustChange: true });
    }
    if (!X.isLocal(req) && /^\/api\/(key|lan|update)/.test(url.pathname)) return send(res, 403, { error: "This setting can only be changed on the computer running the app." });
    // The Users page and everything on it. The lock endpoints are open to the owner so they can unlock.
    if (url.pathname === "/api/users/lock") {
      if (!isAdmin(req, me)) return send(res, 403, { error: "Only the owner can do this." });
      if (req.method === "GET") return send(res, 200, { set: ACC.lockSet(), unlocked: ACC.isUnlocked(req) });
      const b = await readBody(req);
      const r = b.op === "unlock" ? ACC.unlock(req, b.password) : b.op === "lock" ? ACC.lock(req) : b.op === "set" ? ACC.setLock(req, b) : { error: "Unknown." };
      if (r.ok && b.op === "set") audit(me, "changed the page password");
      return send(res, r.ok ? 200 : 400, r);
    }
    const role = /^\/api\/(profiles|invite|limits|users)/.test(url.pathname) ? staff(req, me) : null;
    if (/^\/api\/(profiles|invite|limits|users)/.test(url.pathname)) {
      if (role === "locked") return send(res, 403, { error: "Enter the page password first.", locked: true });
      if (!role) return send(res, 403, { error: "Only the owner and admins can do this." });
      // Admins manage students only: no default limit, invite code changes, roles, or other admins and the owner.
      if (role === "admin" && req.method !== "GET" && (/^\/api\/(profiles|invite|limits)/.test(url.pathname))) return send(res, 403, { error: "Only the owner can change this." });
    }
    if (url.pathname === "/api/profiles" && req.method === "GET") return send(res, 200, ACC.list());
    if (url.pathname === "/api/users" && req.method === "GET") {
      const u = usage(), l = LIM();
      return send(res, 200, { online: ONLINE, me: me?.id || null, role, log: role === "owner" ? (store.get("auditlog.json") || []).slice(0, 50) : [], gen: { ...GEN(), used: u.gen || 0 }, def: defaultLimit(), saved: Number.isFinite(l.def), env: Number(process.env.DAILY_LIMIT) || null, invite: getInviteCode(), inviteFixed: !!process.env.INVITE_CODE,
        users: ACC.admin().map((p) => ({ ...p, owed: hasEnd(p) ? STREAK.owed(p.id) : [], used: u.n[p.id] || 0, own: Number.isFinite(l.per?.[p.id]) ? l.per[p.id] : null, limit: limitFor(p.id), owner: isOwnerAcct(p) || (!!me && p.id === me.id && role === "owner") })) });
    }
    // What's left of the day's AI requests, from OpenRouter itself. Only the owner gets it, not admins, and the key stays here.
    if (url.pathname === "/api/users/ai" && req.method === "GET") {
      if (role !== "owner") return send(res, 403, { error: "Only the owner can see this." });
      if (!orKey()) return send(res, 200, { none: true });
      try { return send(res, 200, await OR.dailyLeft(orKey())); }
      catch (e) { console.error("  AI requests left:", e.message); return send(res, 502, { error: e.status === 401 ? "OpenRouter didn't accept the app's key." : "Couldn't get the number from OpenRouter just now." }); }
    }
    // The paid backup AI: what it spent today, its daily limit and its switch. Owner only, like the number above.
    if (url.pathname === "/api/users/paid") {
      if (role !== "owner") return send(res, 403, { error: "Only the owner can see this." });
      if (req.method === "POST") { const r = PAID.save(await readBody(req)); if (!r.ok) return send(res, 400, r); const s = PAID.settings(); audit(me, s.on ? `set the paid backup AI to $${s.cap.toFixed(2)} a day` : "turned off the paid backup AI"); }
      return send(res, 200, await PAID.view());
    }
    if (url.pathname === "/api/users/one" && req.method === "GET") {
      const id = String(url.searchParams.get("id") || ""), p = ACC.admin().find((x) => x.id === id); if (!p) return send(res, 404, { error: "No such student." });
      return send(res, 200, { ...p, owed: hasEnd(p) ? STREAK.owed(id) : [], streak: STREAK.view(id, null, hasEnd(p)), used: usage().n[id] || 0, limit: limitFor(id), own: Number.isFinite(LIM().per?.[id]) ? LIM().per[id] : null, ...studentSummary(id) });
    }
    if (url.pathname === "/api/users/planlink" && req.method === "POST") { const b = await readBody(req), t = ACC.planToken(b.plan); return t ? send(res, 200, { token: t }) : send(res, 400, { error: "Pick at least one board and level." }); }
    if (url.pathname === "/api/users/create" && req.method === "POST") {
      const b = await readBody(req), r = ACC.create(b);
      if (r.ok) {
        const v = b.limit === "" || b.limit == null ? null : Math.max(0, Math.min(2000, Math.round(Number(b.limit))));
        if (v != null && Number.isFinite(v)) { const l = LIM(); l.per = l.per || {}; l.per[r.id] = v; store.set("limits.json", l); }
        audit(me, `made an account (${r.lenDays ? r.lenDays + " days from first sign-in" : r.ends ? "ends " + new Date(r.ends).toISOString().slice(0, 10) : "no end date"}) for`, "@" + r.user);
      }
      return send(res, r.ok ? 200 : 400, r);
    }
    if (url.pathname === "/api/users/action" && req.method === "POST") {
      const b = await readBody(req), id = String(b.id || ""), self = !!me && id === me.id, target = ACC.admin().find((x) => x.id === id);
      if (!target) return send(res, 404, { error: "No such student." });
      if (role === "admin" && (self || target.role === "admin" || isOwnerAcct(target) || b.action === "role")) return send(res, 403, { error: "Admins can only manage students. Ask the owner." });
      let r;
      if (b.action === "role") r = self || isOwnerAcct(target) ? { error: "You can't change your own role." } : ACC.setRole(id, b.role === "admin" ? "admin" : "student");
      else
      if (b.action === "pause") r = self ? { error: "You can't pause your own account." } : ACC.setPaused(id, true);
      else if (b.action === "resume") r = ACC.setPaused(id, false);
      else if (b.action === "signout") r = self ? { error: "Use Log out for your own account." } : ACC.signOutAll(id);
      else if (b.action === "delete") r = self ? { error: "You can't delete your own account here." } : b.confirm !== "DELETE" ? { error: 'Type DELETE to confirm.' } : ACC.removeById(id);
      else if (b.action === "password") r = ACC.reset({ id, password: b.password, temp: !self });
      else if (b.action === "extend") r = ACC.extend(id, b.days);
      else if (b.action === "reward") { const w = hasEnd(target) && STREAK.owed(id).find((x) => x.id === b.reward); r = w ? ACC.extend(id, w.days) : { error: "That reward was already added." }; if (r.ok) { STREAK.give(id, w.id); b.days = w.days; } }
      else if (b.action === "plan") r = ACC.setPlan(id, b.plan);
      else if (b.action === "limit") { const l = LIM(); l.per = l.per || {}; const v = b.value === "" || b.value == null ? null : Math.max(0, Math.min(2000, Math.round(Number(b.value)))); if (v == null || !Number.isFinite(v)) delete l.per[id]; else l.per[id] = v; store.set("limits.json", l); r = { ok: true }; }
      else r = { error: "Unknown action." };
      if (r.ok && b.action === "delete") forget(id);
      if (r.ok) audit(me, { role: b.role === "admin" ? "made admin" : "made student", pause: "paused", resume: "resumed", signout: "signed out everywhere", delete: "deleted the account of", password: "reset the password of", limit: `set the daily limit (${b.value === "" || b.value == null ? "default" : b.value}) for`, plan: "changed the study plan of", reward: `added ${b.days} free days (streak reward) for`, extend: Number(b.days) ? `added ${Math.round(Number(b.days))} days for` : "removed the end date of" }[b.action] || b.action, "@" + target.user);
      return send(res, r.ok ? 200 : 400, r);
    }
    if (url.pathname === "/api/limits") {
      if (req.method === "POST") {
        const b = await readBody(req), l = LIM(), num = (v) => (v === "" || v == null ? null : Math.max(0, Math.min(2000, Math.round(Number(v)))));
        if ("def" in b) { const d = num(b.def); if (d == null) delete l.def; else if (Number.isFinite(d)) l.def = d; }
        l.per = l.per || {}; for (const [id, v] of Object.entries(b.per || {}).slice(0, 500)) { const n = num(v); if (n == null || !Number.isFinite(n)) delete l.per[id]; else l.per[id] = n; }
        if (b.gen && typeof b.gen === "object") { const c = num(b.gen.cap), e = num(b.gen.each); l.gen = { all: !!b.gen.all, ...(Number.isFinite(c) && c != null ? { cap: c } : {}), ...(Number.isFinite(e) && e != null ? { each: e } : {}) }; }
        store.set("limits.json", l); audit(me, b.gen ? "changed the general chat settings" : "changed daily limits");
      }
      const l = LIM(), u = usage();
      return send(res, 200, { online: ONLINE, def: defaultLimit(), saved: Number.isFinite(l.def), env: Number(process.env.DAILY_LIMIT) || null,
        students: ACC.list().filter((p) => p.user).map((p) => ({ ...p, used: u.n[p.id] || 0, own: Number.isFinite(l.per?.[p.id]) ? l.per[p.id] : null, limit: limitFor(p.id) })) });
    }
    // Units chosen in the plan: papers outside them are refused, and paper patterns are narrowed to them.
    if (/^\/api\/(pp|mix)(\/|$)/.test(url.pathname) && me?.plan?.units && !isAdmin(req, me)) {
      const b = req.method === "POST" ? await readBody(req) : {}, code = String(url.searchParams.get("code") || b.code || String(url.searchParams.get("rel") || "").match(/^Online\/([^/]+)\//)?.[1] || ""), allow = unitPattern(code, me.plan.units[code]);
      if (allow) {
        const re = new RegExp(allow, "i"), nm = url.searchParams.get("name") || b.name || path.basename(String(url.searchParams.get("rel") || b.rel || ""));
        if (nm && /(que|qp)/i.test(nm) && !re.test(nm)) return send(res, 403, { error: "That paper isn't one of the units in your study plan." });
        if (url.searchParams.get("m")) url.searchParams.set("m", `^(?=${allow})(?:${url.searchParams.get("m")})`);
        if (b && typeof b.m === "string") b.m = `^(?=${allow})(?:${b.m})`;
      }
    }
    // A student with a study plan only gets papers for the subjects in it (the owner is never limited).
    if (/^\/api\/(pp|mix)(\/|$)/.test(url.pathname) && me?.plan?.codes?.length && !isAdmin(req, me)) {
      const b = req.method === "POST" ? await readBody(req) : {};
      const code = url.searchParams.get("code") || b.code, rel = url.searchParams.get("rel") || b.rel || "", relCode = /^Online\/([^/]+)\//.exec(rel)?.[1];
      for (const c of [code, relCode]) if (c && !me.plan.codes.includes(String(c))) return send(res, 403, { error: "That subject isn't in your study plan. Ask the owner of the app if you need it." });
    }
    if (url.pathname === "/api/pp/list" && req.method === "GET") {
      const only = planFiles(req, me, url.searchParams.get("code"));
      try { return send(res, 200, { papers: (await listOfficial(String(url.searchParams.get("code") || ""), library)).filter((x) => !only || only(x.name)), status: loadStatus(String(url.searchParams.get("code") || "")) }); }
      catch (e) { return send(res, 502, { error: "Couldn't reach the board's website: " + e.message }); }
    }
    if (url.pathname === "/api/pp/load" && req.method === "POST") {
      const b = await readBody(req); const code = String(b.code || "");
      return send(res, 200, loadOfficial(code, library, { names: Array.isArray(b.names) ? b.names.slice(0, 12).map(String) : null, n: 6, only: planFiles(req, me, code) }));
    }
    if (url.pathname === "/api/pp/status" && req.method === "GET") return send(res, 200, loadStatus(String(url.searchParams.get("code") || "")));
    if (url.pathname === "/api/mix" && req.method === "POST") {
      const b = await readBody(req);
      try { return send(res, 200, await buildMix(library, String(b.code || ""), String(b.m || "^$"), Math.max(1, Math.min(200, +b.target || 60)), Math.max(1, Math.min(10, +b.papers || 8)), Math.max(0, Math.min(40, +b.mcq || 0)), Array.isArray(b.seen) ? b.seen.slice(-3000).map(String) : [], b.prefer === "R" || b.prefer === "std" ? b.prefer : "")); }
      catch (e) { return send(res, 502, { error: "Couldn't get past papers: " + e.message }); }
    }
    if (url.pathname === "/api/pp/pdf" && req.method === "GET") {   // the original paper, so the browser can show questions exactly as printed
      const rel = String(url.searchParams.get("rel") || ""); let f = library.files[rel];
      if (!f) { const u = await onlineUrl(rel).catch(() => ""); if (u) f = { url: u }; }
      if (!f) return send(res, 404, { error: "Not found" });
      if (f.url) {
        try { const r = await fetch(f.url, { headers: { "User-Agent": "Mozilla/5.0 StudyMateAI" }, redirect: "manual", signal: AbortSignal.timeout(60000) }); if (r.status !== 200) throw new Error(String(r.status));
          res.writeHead(200, { "Content-Type": "application/pdf", "Cache-Control": "private, max-age=3600" }); return res.end(Buffer.from(await r.arrayBuffer())); }
        catch (e) { return send(res, 502, { error: "Couldn't get the paper: " + e.message }); }
      }
      const p = path.normalize(path.join(LIB_DIR, rel)); if (!p.startsWith(LIB_DIR + path.sep) || !fs.existsSync(p)) return send(res, 404, { error: "Not found" });
      res.writeHead(200, { "Content-Type": "application/pdf" }); return fs.createReadStream(p).pipe(res);
    }
    if (url.pathname === "/api/pp/practice" && req.method === "POST") {   // real past-paper questions, ones the student hasn't seen first
      const b = await readBody(req);
      try { return send(res, 200, await practice(library, String(b.code || ""), safePattern(b.m), { kind: ["mcq", "written"].includes(b.kind) ? b.kind : "any", n: Math.max(1, Math.min(20, +b.n || 5)), seen: (Array.isArray(b.seen) ? b.seen : []).slice(-3000).map(String), ids: (Array.isArray(b.ids) ? b.ids : []).slice(0, 20).map(String), prefer: b.prefer === "R" || b.prefer === "std" ? b.prefer : "", topics: (Array.isArray(b.topics) ? b.topics : []).slice(0, 80).map(String) })); }
      catch (e) { return send(res, 502, { error: "Couldn't get past papers: " + e.message }); }
    }
    if (url.pathname === "/api/pp/topic" && req.method === "POST") {   // every open past-paper question on a topic
      const b = await readBody(req), q = String(b.q || "").slice(0, 200).trim(); if (!q) return send(res, 400, { error: "Type a topic first." });
      try { return send(res, 200, await topicQuestions(String(b.code || ""), safePattern(b.m), { q, prefer: b.prefer === "R" || b.prefer === "std" ? b.prefer : "" })); }
      catch (e) { return send(res, 502, { error: "Couldn't reach the board's website: " + e.message }); }
    }
    if (url.pathname === "/api/pp/question" && req.method === "POST") {   // one question of a paper, for the Practice room walk-through
      const b = await readBody(req), num = String(b.num || "").replace(/\D/g, "");
      try { const pr = await loadPair(library, String(b.code || ""), String(b.name || "")); const qs = splitQuestions(library.files[pr.qp]?.pages || []);
        const q = qs.find((x) => String(x.num) === num); if (!q) return send(res, 404, { error: `Couldn't find question ${num} in this paper. Questions found: ${qs.map((x) => x.num).join(", ") || "none"}.` });
        return send(res, 200, { ...q, rel: pr.qp, hasMs: !!pr.ms }); }
      catch (e) { return send(res, 502, { error: "Couldn't load that paper: " + e.message }); }
    }
    if (url.pathname === "/api/pp/answer" && req.method === "POST") {
      const b = await readBody(req), rel = String(b.rel || "");
      if (!library.files[rel] && /^Online\//.test(rel)) { try { await loadPair(library, String(b.code || ""), path.basename(rel)); } catch {} }
      if (!library.files[rel]) return send(res, 404, { error: "That paper is no longer loaded. Get new questions." });
      const num = String(b.num || "").replace(/\D/g, ""), ans = await officialAnswer(library, String(b.code || ""), rel, num, msPart);
      if (/^[A-D]$/.test(String(b.pick || "")) && ans?.ms) STREAK.add(me.id, `p:${path.basename(rel)}#${num}`, 1, true);   // a multiple-choice answer, not just a look at the mark scheme
      return send(res, 200, ans);
    }
    if (url.pathname === "/api/pp/papers" && req.method === "GET") {
      try { return send(res, 200, { papers: await paperList(library, String(url.searchParams.get("code") || ""), safePattern(url.searchParams.get("m") || ".")) }); }
      catch (e) { return send(res, 502, { error: "Couldn't reach the board's website: " + e.message }); }
    }
    if (url.pathname === "/api/pp/pair" && req.method === "POST") {   // load a question paper and its mark scheme now
      const b = await readBody(req);
      try { return send(res, 200, await loadPair(library, String(b.code || ""), String(b.name || ""))); }
      catch (e) { return send(res, 502, { error: "Couldn't load that paper: " + e.message }); }
    }
    if (url.pathname === "/api/pp/view" && req.method === "GET") {   // an official PDF from the board's site, for the side-by-side practice room
      const code = String(url.searchParams.get("code") || ""), name = String(url.searchParams.get("name") || "");
      const local = Object.keys(library.files).find((r) => !library.files[r].url && path.basename(r) === name);
      if (local) { const p = path.normalize(path.join(LIB_DIR, local)); if (p.startsWith(LIB_DIR + path.sep) && fs.existsSync(p)) { res.writeHead(200, { "Content-Type": "application/pdf" }); return fs.createReadStream(p).pipe(res); } }
      // Shown inside the frame, so failures are a short readable page rather than raw JSON.
      const oops = (why) => { res.writeHead(502, { "Content-Type": "text/html; charset=utf-8" }); return res.end(`<!doctype html><meta charset="utf-8"><body style="font:15px system-ui,sans-serif;color:#555;display:grid;place-items:center;height:90vh;margin:0;text-align:center;padding:0 20px"><div><p><b>This paper couldn't be shown.</b></p><p>${why} Pick another paper, or open it on the exam board's website.</p></div>`); };
      try { const u = await officialUrl(code, name); if (!u) return oops("It isn't on the exam board's public website (it may be locked or not released yet).");
        const r = await fetch(u, { headers: { "User-Agent": "Mozilla/5.0 StudyMateAI" }, redirect: "manual", signal: AbortSignal.timeout(60000) }); if (r.status !== 200) throw new Error(String(r.status));
        res.writeHead(200, { "Content-Type": "application/pdf", "Cache-Control": "private, max-age=3600", "Content-Disposition": "inline" }); return res.end(Buffer.from(await r.arrayBuffer())); }
      catch (e) { return oops(/^(30[1278]|401|403)$/.test(e.message) ? "The exam board keeps this paper locked (it needs a school login)." : "The exam board's website didn't send it (" + String(e.message).replace(/[<>&]/g, "") + ")."); }
    }
    if (url.pathname === "/api/report") {   // "report a wrong question": any student can send, only the owner can read or clear
      const list = store.get("reports.json") || [];
      if (req.method === "POST") { const b = await readBody(req);
        list.unshift({ id: Math.random().toString(36).slice(2, 10), d: Date.now(), by: me.user || me.id, subject: String(b.subject || "").slice(0, 80), where: String(b.where || "").slice(0, 60), source: String(b.source || "").slice(0, 160), question: String(b.question || "").slice(0, 1500), note: String(b.note || "").slice(0, 1000) });
        store.set("reports.json", list.slice(0, 300)); return send(res, 200, { ok: true }); }
      if (!isAdmin(req, me)) return send(res, 403, { error: "Only the owner of the app can do this." });
      if (req.method === "GET") return send(res, 200, list);
      if (req.method === "DELETE") { const id = url.searchParams.get("id"); store.set("reports.json", id ? list.filter((r) => r.id !== id) : []); return send(res, 200, { ok: true }); }
    }
    if (url.pathname === "/api/mix/ms" && req.method === "POST") { const b = await readBody(req); return send(res, 200, { papers: await marksReady(library, (b.rels || []).slice(0, 20).map(String)) }); }
    if (url.pathname === "/api/pp/pick" && req.method === "POST") {
      const b = await readBody(req);
      try { return send(res, 200, await pickPapers(String(b.code || ""), String(b.m || "^$"), Math.min(4, +b.n || 3))); }
      catch (e) { return send(res, 502, { error: "Couldn't get past papers from the board's website: " + e.message }); }
    }
    if (url.pathname === "/api/invite" && req.method === "GET") return send(res, 200, { invite: process.env.INVITE_CODE || store.get("settings.json")?.invite || "", fixed: !!process.env.INVITE_CODE });
    if (ONLINE && /^\/api\/(download|library\/upload|library\/rescan)/.test(url.pathname) && req.method === "POST") return send(res, 400, { error: "The online version can't store past-paper PDFs. Use the app on a PC for the Library." });
    if ((url.pathname === "/api/chat" || url.pathname === "/api/json") && overLimit(me)) return send(res, 429, { error: `You've used today's ${limitFor(me.id)} AI requests. They reset at midnight (UTC). This keeps the shared AI working for everyone.` });
    if (url.pathname === "/api/invite" && req.method === "POST") {
      const b = await readBody(req), v = String(b.invite || "").trim();
      if (process.env.INVITE_CODE) return send(res, 400, { error: "The invite code is set on the online host (INVITE_CODE). Change it there." });
      if (v && !/^[A-Za-z0-9-]{6,40}$/.test(v)) return send(res, 400, { error: "Use 6 to 40 letters, numbers or dashes." });
      store.set("settings.json", { ...(store.get("settings.json") || {}), invite: v }); return send(res, 200, { ok: true });
    }
    if (url.pathname === "/api/lan") {
      if (req.method === "GET") { const c = readConfig(); return send(res, 200, { enabled: !!c.lan, urls: c.lan ? X.lanURLs(PORT) : [], invite: c.invite || "" }); }
      if (req.method === "POST") {
        const b = await readBody(req), c = readConfig();
        c.lan = !!b.enabled; delete c.pin;
        fs.writeFileSync(CONFIG, JSON.stringify(c, null, 2));
        send(res, 200, { ok: true, restarting: true }); return restartSoon();
      }
    }
    if (url.pathname === "/api/update" && req.method === "GET") { try { return send(res, 200, await X.checkUpdate(here)); } catch (e) { return send(res, 502, { error: "Couldn't check for updates: " + e.message }); } }
    if (url.pathname === "/api/update" && req.method === "POST") {
      try { const r = await X.applyUpdate(here); send(res, 200, { ...r, restarting: true }); return restartSoon(); }
      catch (e) { return send(res, 502, { error: e.message }); }
    }
    if (url.pathname === "/api/library/topics" && req.method === "POST") { const b = await readBody(req); return send(res, 200, X.topicCounts(library, matches, b, planFiles(req, me, b.code))); }
    if (req.method === "GET" && url.pathname === "/api/status") return send(res, 200, { ...statusInfo(), general: genAllowed(req, me) });
    if (req.method === "GET" && url.pathname === "/api/general") return genAllowed(req, me) ? send(res, 200, { models: await genModels(req, me), left: genLeft(req, me) }) : send(res, 403, { error: "Not turned on." });
    if (req.method === "POST" && url.pathname === "/api/general") return await generalChat(req, res, me);
    if (req.method === "POST" && url.pathname === "/api/key") {
      const { key } = await readBody(req);
      const k = String(key || "").trim();
      const cfg = readConfig();
      if (k.startsWith("sk-or-")) cfg.openrouterKey = k;
      else if (k.startsWith("sk-ant-")) cfg.apiKey = k;
      else return send(res, 400, { error: "Paste an OpenRouter key (starts with sk-or-) or an Anthropic key (starts with sk-ant-)." });
      fs.writeFileSync(CONFIG, JSON.stringify(cfg, null, 2));
      client = makeClient();
      return send(res, 200, { ok: true, ...statusInfo() });
    }
    if (req.method === "GET" && url.pathname === "/api/library") return send(res, 200, { dir: LIB_DIR, status: library.status, files: library.list() });
    if (req.method === "GET" && url.pathname === "/api/catalog") return send(res, 200, { catalog: CATALOG.map(({ id, board, level, name, code }) => ({ id, board, level, name, code })) });
    if (req.method === "GET" && url.pathname === "/api/download") return send(res, 200, downloader.status);
    if (req.method === "POST" && url.pathname === "/api/download") {
      const b = await readBody(req);
      if (b.stop) { downloader.stop = true; return send(res, 200, { ok: true }); }
      downloader.run((b.ids || []).map(String), +b.from || 2019, +b.to || 2026);
      return send(res, 200, { ok: true });
    }
    if (req.method === "GET" && url.pathname === "/api/library/ms") { const rel = url.searchParams.get("rel") || ""; if (library.files[rel]?.url) await ensureMs(library, rel.split("/")[1], rel); return send(res, 200, { ms: library.markSchemeFor(rel) }); }
    if (url.pathname === "/api/mydata") {   // the student's own chats and notes; there is no way to ask for someone else's
      if (req.method === "GET") return send(res, 200, SYNC.info(me.id));
      if (req.method === "POST") { const b = await readBody(req), r = b.choice ? SYNC.choose(me.id, b.choice) : SYNC.sync(me.id, b); return send(res, r.ok ? 200 : 400, r); }
    }
    if (url.pathname === "/api/reminders" && req.method === "GET") return send(res, 200, PUSH.get(me.id));
    if (url.pathname === "/api/reminders" && req.method === "POST") { const r = PUSH.set(me.id, await readBody(req)); return send(res, r.ok ? 200 : 400, r); }
    if (url.pathname === "/api/reminders/test" && req.method === "POST") { const b = await readBody(req), r = await PUSH.test(me.id, String(b.endpoint || "")); return send(res, r.ok ? 200 : 400, r); }
    if (url.pathname === "/api/reminders/message" && req.method === "GET") return send(res, 200, { title: "Time to study", ...reminderText(me.id) });
    if (url.pathname === "/api/streak" && req.method === "GET") return send(res, 200, STREAK.view(me.id, url.searchParams.get("tz"), hasEnd(me)));
    if (url.pathname === "/api/work" && req.method === "POST") { const b = await readBody(req); return send(res, 200, { ok: STREAK.quizAnswer(me.id, b.w, b.i) }); }
    if (/^\/api\/data\/(sync|work)/i.test(url.pathname)) return send(res, 404, { error: "Not found" });   // sync: only /api/mydata, which checks sizes; work: only the server counts it
    if (url.pathname.startsWith("/api/data/")) {
      const k = dataKey(url.pathname.slice(10), me.id); // always the signed-in student's own data
      if (req.method === "GET") return send(res, 200, store.get(k));
      if (req.method === "PUT") { store.set(k, await readBody(req)); return send(res, 200, { ok: true }); }
    }
    if (req.method === "POST" && url.pathname === "/api/library/upload") {
      const name = path.basename(String(url.searchParams.get("name") || "upload.pdf")).replace(/[<>:"/\\|?*\x00-\x1f]/g, "_");
      if (!/\.pdf$/i.test(name)) return send(res, 400, { error: "Only PDF files can be saved to the Library." });
      const dir = path.join(LIB_DIR, "My uploads"); fs.mkdirSync(dir, { recursive: true });
      const chunks = []; let size = 0;
      for await (const c of req) { size += c.length; if (size > 200e6) return send(res, 413, { error: "File too large" }); chunks.push(c); }
      const buf = Buffer.concat(chunks);
      if (buf.subarray(0, 5).toString() !== "%PDF-") return send(res, 400, { error: "That isn't a PDF." });
      fs.writeFileSync(path.join(dir, name), buf); rescanSoon();
      return send(res, 200, { ok: true });
    }
    if (req.method === "GET" && /^\/vendor\/pdfjs(-(decoders|loader|rolldown-runtime|jbig2|jbig2_nowasm_fallback|openjpeg|openjpeg_nowasm_fallback))?\.mjs$/.test(url.pathname)) {
      res.writeHead(200, { "Content-Type": "text/javascript" });
      return fs.createReadStream(path.join(here, "node_modules", "unpdf", "dist", path.basename(url.pathname))).pipe(res);
    }
    if (req.method === "POST" && url.pathname === "/api/library/rescan") { library.scan(); return send(res, 200, { ok: true }); }
    if (req.method === "GET" && url.pathname === "/api/library/search") return send(res, 200, { hits: library.search(url.searchParams.get("q") || "", { code: url.searchParams.get("code"), subject: url.searchParams.get("subject"), types: (url.searchParams.get("types") || "").split(",").map(t => t.trim()).filter(Boolean), k: Math.min(50, Number(url.searchParams.get("k")) || 12), only: planFiles(req, me, url.searchParams.get("code")) }) });
    if (req.method === "GET" && url.pathname.startsWith("/file/")) {
      const name = decodeURIComponent(url.pathname.slice(6)); let v = library.files[name];
      if (!v && name.startsWith("Online/")) { const u = await onlineUrl(name).catch(() => ""); if (u) v = { url: u }; }
      if (v?.url) { res.writeHead(302, { Location: v.url }); return res.end(); }   // online papers open on the board's own website
      if (ONLINE) return send(res, 404, { error: "Not found" });
      const f = path.normalize(path.join(LIB_DIR, decodeURIComponent(url.pathname.slice(6))));
      if (!f.startsWith(LIB_DIR + path.sep) || !fs.existsSync(f)) return send(res, 404, { error: "Not found" });
      res.writeHead(200, { "Content-Type": f.toLowerCase().endsWith(".pdf") ? "application/pdf" : "text/plain; charset=utf-8" });
      return fs.createReadStream(f).pipe(res);
    }
    if (req.method === "POST" && url.pathname === "/api/chat") return await chat(req, res);
    if (req.method === "POST" && url.pathname === "/api/json") return await json(req, res);
    if (req.method !== "GET") return send(res, 404, { error: "Not found" });
    const file = path.normalize(path.join(here, "public", url.pathname === "/" ? "index.html" : url.pathname));
    if (!file.startsWith(path.join(here, "public"))) return send(res, 403, { error: "Forbidden" });
    fs.readFile(file, (err, data) => {
      if (err) return send(res, 404, { error: "Not found" });
      res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-cache" }); // always check for a newer version after an update
      res.end(data);
    });
  } catch (e) { console.error("  Error:", e?.message || e); if (!res.headersSent) send(res, 500, { error: errText(e) }); else res.end(); }
});
const APP_URL = `http://localhost:${PORT}`;
function openBrowser() {
  if (process.env.OPEN_BROWSER !== "1") return;
  const cmd = process.platform === "win32" ? `start "" "${APP_URL}"` : process.platform === "darwin" ? `open "${APP_URL}"` : `xdg-open "${APP_URL}"`;
  exec(cmd, () => {});
}
server.on("error", (e) => {
  if (e.code === "EADDRINUSE") {
    console.log(`\n  Study mate AI is already running in another window.\n  Opening ${APP_URL} for you. You can close this window.\n`);
    openBrowser();
  } else console.error("\n  Could not start:", e.message);
});
// Exit code 3 tells START.bat to start the app again (after an update or a settings change).
function restartSoon() { setTimeout(() => { console.log("\n  Restarting…\n"); process.exit(3); }, 400); }
const LAN = !!readConfig().lan;
server.listen(PORT, LAN || ONLINE ? "0.0.0.0" : "127.0.0.1", () => {
  console.log(`\n  Study mate AI is running at  ${APP_URL}\n  Keep this window open while you study. Close it to stop.\n  Library folder: ${LIB_DIR}\n`);
  if (LAN) console.log(`  Phone access is ON. On your phone (same Wi-Fi) open:\n${X.lanURLs(PORT).map((u) => "    " + u).join("\n")}\n  If Windows asks, allow Node.js on private networks.\n`);
  openBrowser();
});
