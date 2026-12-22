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
import { Downloader, CATALOG } from "./downloader.mjs";
import * as OR from "./openrouter.mjs";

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
  return { ready: hasCredentials(), anthropic: hasAnthropic(), openrouter: !!orKey(), savedKey: !!savedKey(), models, default: models[0]?.id || "" };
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
const dataFile = (k, p) => path.join(X.profileDir(DATA_DIR, p), String(k).replace(/[^a-z0-9_-]/gi, "_") + ".json");

// Turn Library search results into a block the tutor reads before answering.
function libraryContext(lib) {
  if (!lib || !lib.query) return { text: "", sources: [] };
  let hits = library.search(lib.query, { code: lib.code, subject: lib.subject, types: lib.types, k: lib.k || 8 });
  if (lib.tips) {
    const tips = library.search(lib.query, { code: lib.code, subject: lib.subject, types: ["Examiner report"], k: 3 });
    hits = hits.concat(tips.filter((t) => !hits.some((h) => h.rel === t.rel && h.page === t.page)));
  }
  if (!hits.length) return { text: "", sources: [] };
  const label = (h) => `${h.name}, p.${h.page}`;
  const text = `\n\nExcerpts from the student's own Library (past papers, mark schemes, examiner reports, books and notes). Use them when they are relevant, quote mark-scheme wording where it helps, and cite them as [${"file, p.N"}]. Never say something comes from them when it doesn't. Ignore excerpts that are not about this question.${lib.tips ? " When an examiner report excerpt is relevant, end with a short line starting \"Examiner tip:\" that passes on what examiners said students get wrong, citing it." : ""}\n` +
    hits.map((h) => `<excerpt source="${label(h)}"${h.type ? ` type="${h.type}"` : ""}>\n${h.text}\n</excerpt>`).join("\n");
  return { text, sources: hits.map((h) => ({ rel: h.rel, name: h.name, page: h.page, type: h.type })) };
}
// A whole paper (plus its mark scheme, if present) for "quiz me from this paper".
function papersContext(rels) {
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
const readBody = (req) => new Promise((ok, bad) => {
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
  if (route(b.model) === "openrouter") return orChat(req, res, b);
  if (!client) return send(res, 400, { error: "No API key yet. Open Settings to add one." });
  const model = pick(b.model, MODELS, MODELS[0]);
  const effort = pick(b.effort, EFFORTS, "medium");
  const lc = libraryContext(b.library);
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

async function json(req, res) {
  const b = await readBody(req);
  if (route(b.model) === "openrouter") {
    const extra = libraryContext(b.library).text + paperContext(b.fromFile) + papersContext(b.files);
    try { return send(res, 200, { data: await OR.getJSON(orKey(), { model: b.model, system: String(b.system || "") + extra, messages: b.messages || [], schema: b.schema }) }); }
    catch (e) { return send(res, 502, { error: OR.orErrText(e) }); }
  }
  if (!client) return send(res, 400, { error: "No API key yet. Open Settings to add one." });
  const model = pick(b.model, MODELS, MODELS[0]);
  const effort = pick(b.effort, EFFORTS, "medium");
  const extra = libraryContext(b.library).text + paperContext(b.fromFile) + papersContext(b.files);
  const p = params({ model, effort, system: String(b.system || "") + extra, messages: b.messages, maxTokens: 32000,
    format: { type: "json_schema", schema: b.schema } });
  try {
    const msg = await client.beta.messages.stream(p).finalMessage();
    if (msg.stop_reason === "refusal") return send(res, 422, { error: "Claude declined this request. Try a different topic." });
    const text = msg.content.filter((c) => c.type === "text").map((c) => c.text).join("");
    send(res, 200, { data: JSON.parse(text) });
  } catch (e) { send(res, 502, { error: errText(e) }); }
}

async function orChat(req, res, b) {
  const lc = libraryContext(b.library);
  const ac = new AbortController();
  res.on("close", () => { if (!res.writableEnded) ac.abort(); });
  let started = false;
  const start = () => { if (!started) { started = true; res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Sources": encodeURIComponent(JSON.stringify(lc.sources)) }); } };
  try {
    const { finish } = await OR.streamChat(orKey(), { model: b.model, system: String(b.system || "") + lc.text + paperContext(b.fromFile), messages: b.messages || [], signal: ac.signal,
      onText: (t) => { start(); res.write(t); } });
    start();
    if (finish === "length") res.write("\n\n_(Answer cut short. Ask me to continue.)_");
    res.end();
  } catch (e) {
    if (ac.signal.aborted) return res.end();
    if (started) res.end(`\n\n_Error: ${OR.orErrText(e)}_`); else send(res, 502, { error: OR.orErrText(e) });
  }
}

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".json": "application/json" };

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    // Only the app's own pages may change things (stops other websites from calling the app in the background).
    if (req.method !== "GET" && req.headers.origin) { let ok = false; try { ok = new URL(req.headers.origin).host === req.headers.host; } catch {} if (!ok) return send(res, 403, { error: "Not allowed" }); }
    // Phone access: other devices must log in with the PIN before they can use the app's data or AI.
    if (!X.isLocal(req)) {
      if (req.method === "POST" && url.pathname === "/api/login") { const b = await readBody(req); const r = X.login(req, res, readConfig().pin, b.pin); return send(res, r.ok ? 200 : 401, r); }
      if (url.pathname === "/api/status" && !X.authed(req)) return send(res, 200, { needLogin: true });
      if ((url.pathname.startsWith("/api/") || url.pathname.startsWith("/file/")) && !X.authed(req)) return send(res, 401, { error: "Enter the PIN first." });
      if (/^\/api\/(key|lan|update)/.test(url.pathname)) return send(res, 403, { error: "This setting can only be changed on the computer running the app." });
    }
    if (url.pathname === "/api/profiles") {
      if (req.method === "GET") return send(res, 200, X.readProfiles(DATA_DIR));
      if (req.method === "PUT") return send(res, 200, X.writeProfiles(DATA_DIR, await readBody(req)));
    }
    if (url.pathname === "/api/lan") {
      if (req.method === "GET") { const c = readConfig(); return send(res, 200, { enabled: !!c.lan, hasPin: !!c.pin, urls: c.lan ? X.lanURLs(PORT) : [] }); }
      if (req.method === "POST") {
        const b = await readBody(req), c = readConfig();
        if (b.enabled && !/^\d{4,8}$/.test(String(b.pin || c.pin || ""))) return send(res, 400, { error: "Choose a PIN of 4 to 8 digits." });
        c.lan = !!b.enabled; if (b.pin) c.pin = String(b.pin);
        fs.writeFileSync(CONFIG, JSON.stringify(c, null, 2));
        send(res, 200, { ok: true, restarting: true }); return restartSoon();
      }
    }
    if (url.pathname === "/api/update" && req.method === "GET") { try { return send(res, 200, await X.checkUpdate(here)); } catch (e) { return send(res, 502, { error: "Couldn't check for updates: " + e.message }); } }
    if (url.pathname === "/api/update" && req.method === "POST") {
      try { const r = await X.applyUpdate(here); send(res, 200, { ...r, restarting: true }); return restartSoon(); }
      catch (e) { return send(res, 502, { error: e.message }); }
    }
    if (url.pathname === "/api/library/topics" && req.method === "POST") { const b = await readBody(req); return send(res, 200, X.topicCounts(library, matches, b)); }
    if (req.method === "GET" && url.pathname === "/api/status") return send(res, 200, statusInfo());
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
    if (req.method === "GET" && url.pathname === "/api/library/ms") return send(res, 200, { ms: library.markSchemeFor(url.searchParams.get("rel") || "") });
    if (url.pathname.startsWith("/api/data/")) {
      const f = dataFile(url.pathname.slice(10), url.searchParams.get("p"));
      if (req.method === "GET") { try { return send(res, 200, JSON.parse(fs.readFileSync(f, "utf8"))); } catch { return send(res, 200, null); } }
      if (req.method === "PUT") { const b = await readBody(req); fs.writeFileSync(f + ".tmp", JSON.stringify(b)); fs.renameSync(f + ".tmp", f); return send(res, 200, { ok: true }); }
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
    if (req.method === "GET" && url.pathname === "/vendor/pdfjs.mjs") {
      res.writeHead(200, { "Content-Type": "text/javascript" });
      return fs.createReadStream(path.join(here, "node_modules", "unpdf", "dist", "pdfjs.mjs")).pipe(res);
    }
    if (req.method === "POST" && url.pathname === "/api/library/rescan") { library.scan(); return send(res, 200, { ok: true }); }
    if (req.method === "GET" && url.pathname === "/api/library/search") return send(res, 200, { hits: library.search(url.searchParams.get("q") || "", { code: url.searchParams.get("code"), subject: url.searchParams.get("subject"), types: (url.searchParams.get("types") || "").split(",").map(t => t.trim()).filter(Boolean), k: Math.min(50, Number(url.searchParams.get("k")) || 12) }) });
    if (req.method === "GET" && url.pathname.startsWith("/file/")) {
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
      res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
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
const LAN = !!readConfig().lan && !!readConfig().pin;
server.listen(PORT, LAN ? "0.0.0.0" : "127.0.0.1", () => {
  console.log(`\n  Study mate AI is running at  ${APP_URL}\n  Keep this window open while you study. Close it to stop.\n  Library folder: ${LIB_DIR}\n`);
  if (LAN) console.log(`  Phone access is ON. On your phone (same Wi-Fi) open:\n${X.lanURLs(PORT).map((u) => "    " + u).join("\n")}\n  If Windows asks, allow Node.js on private networks.\n`);
  openBrowser();
});
