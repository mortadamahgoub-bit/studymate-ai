// Server pieces for: student profiles, phone access with a PIN, one-click updates and topic patterns.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { exec } from "node:child_process";

// ---------- Student profiles ----------
// The first profile ("main") keeps using the data folder itself, so progress from before profiles carries over.
export function profileDir(dataDir, id) {
  const p = String(id || "main").replace(/[^a-z0-9_-]/gi, "").slice(0, 40) || "main";
  if (p === "main") return dataDir;
  const d = path.join(dataDir, "profiles", p); fs.mkdirSync(d, { recursive: true }); return d;
}
export function readProfiles(dataDir) {
  try { const v = JSON.parse(fs.readFileSync(path.join(dataDir, "profiles.json"), "utf8")); if (Array.isArray(v) && v.length) return v; } catch {}
  return [{ id: "main", name: "Me" }];
}
export function writeProfiles(dataDir, list) {
  const clean = (Array.isArray(list) ? list : []).map((p) => ({ id: String(p.id || "").replace(/[^a-z0-9_-]/gi, "").slice(0, 40), name: String(p.name || "Student").slice(0, 40) })).filter((p) => p.id);
  if (!clean.some((p) => p.id === "main")) clean.unshift({ id: "main", name: "Me" });
  fs.writeFileSync(path.join(dataDir, "profiles.json"), JSON.stringify(clean, null, 2));
  return clean;
}

// ---------- Phone access (other devices on the home Wi-Fi) ----------
// "Local" means someone sitting at this PC. Requests passed on by a tunnel (Tailscale Funnel, Cloudflare and so on) also arrive
// from 127.0.0.1, so anything carrying proxy headers, or addressed to a name other than localhost, counts as coming from outside.
export const isLocal = (req) => {
  const a = req.socket.remoteAddress || "", h = req.headers;
  if (!(a === "127.0.0.1" || a === "::1" || a === "::ffff:127.0.0.1")) return false;
  if (h["x-forwarded-for"] || h["forwarded"] || h["x-real-ip"] || h["tailscale-funnel-request"] || h["cf-connecting-ip"] || h["x-forwarded-host"]) return false;
  return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(String(h.host || ""));
};
export function lanURLs(port) {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const n of list || []) if (n.family === "IPv4" && !n.internal) out.push(`http://${n.address}:${port}`);
  return out;
}
const sessions = new Set(), fails = new Map();
const cookieOf = (req) => (String(req.headers.cookie || "").match(/(?:^|;\s*)sm_auth=([a-f0-9]{48})/) || [])[1];
export const authed = (req) => isLocal(req) || sessions.has(cookieOf(req));
export function login(req, res, pin, given) {
  const ip = req.socket.remoteAddress || "?", f = fails.get(ip) || { n: 0, t: 0 };
  if (f.n >= 5 && Date.now() - f.t < 5 * 60000) return { ok: false, error: "Too many wrong PINs. Wait 5 minutes." };
  const a = Buffer.from(String(given || "")), b = Buffer.from(String(pin || ""));
  if (!pin || a.length !== b.length || !crypto.timingSafeEqual(a, b)) { fails.set(ip, { n: f.n + 1, t: Date.now() }); return { ok: false, error: "Wrong PIN." }; }
  fails.delete(ip);
  const tok = crypto.randomBytes(24).toString("hex"); sessions.add(tok);
  res.setHeader("Set-Cookie", `sm_auth=${tok}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000`);
  return { ok: true };
}

// ---------- One-click updates ----------
// version.json in the app folder: { version, updateUrl }. The update source has the same file plus a list of files and their SHA-256.
const PROTECTED = /^(START\.bat|version\.json|config\.json|data\/|Library\/|node_modules\/|\.library-cache\/)/i;
export function localVersion(here) { try { return JSON.parse(fs.readFileSync(path.join(here, "version.json"), "utf8")); } catch { return { version: "0", updateUrl: "" }; } }
const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
async function getRemote(url) {
  const r = await fetch(url, { cache: "no-store" });
  if (r.status === 404) throw Object.assign(new Error("No updates have been published yet."), { code: 404 });
  if (!r.ok) throw new Error(`Update server answered ${r.status}`);
  return r;
}
export async function checkUpdate(here) {
  const v = localVersion(here);
  if (!v.updateUrl) return { current: v.version, available: false, setup: false };
  let remote;
  try { remote = await (await getRemote(v.updateUrl.replace(/\/?$/, "/") + "version.json")).json(); }
  catch (e) { if (e.code === 404) return { current: v.version, available: false, setup: true, notes: "No updates published yet." }; throw e; }
  return { current: v.version, latest: remote.version, notes: remote.notes || "", available: newer(remote.version, v.version), setup: true };
}
const newer = (a, b) => { const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
export async function applyUpdate(here) {
  const v = localVersion(here), base = v.updateUrl.replace(/\/?$/, "/");
  const remote = await (await getRemote(base + "version.json")).json();
  const files = (remote.files || []).filter((f) => f.path && !f.path.includes("..") && !path.isAbsolute(f.path) && !PROTECTED.test(f.path));
  const got = [];
  for (const f of files) {                                   // download and check everything first
    const dest = path.join(here, f.path);
    if (fs.existsSync(dest) && sha(fs.readFileSync(dest)) === f.sha256) continue;
    const buf = Buffer.from(await (await getRemote(base + f.path.split("/").map(encodeURIComponent).join("/"))).arrayBuffer());
    if (sha(buf) !== f.sha256) throw new Error(`Download of ${f.path} was damaged. Nothing was changed. Try again.`);
    got.push({ dest, buf, path: f.path });
  }
  for (const g of got) { fs.mkdirSync(path.dirname(g.dest), { recursive: true }); fs.writeFileSync(g.dest + ".new", g.buf); }
  for (const g of got) fs.renameSync(g.dest + ".new", g.dest);  // then swap them in
  const { files: _f, ...keep } = remote;
  fs.writeFileSync(path.join(here, "version.json"), JSON.stringify({ ...keep, updateUrl: v.updateUrl }, null, 2));
  if (got.some((g) => g.path === "package.json")) await new Promise((ok) => exec("npm install --no-audit --no-fund", { cwd: here }, () => ok()));
  return { updated: got.map((g) => g.path), version: remote.version };
}

// ---------- Topic patterns: how often each syllabus topic shows up in past question papers, by year ----------
export function topicCounts(library, matches, { code, subject, topics }, only = null) {
  const list = (topics || []).slice(0, 40).map((t) => ({ name: String(t.name).slice(0, 80),
    res: (t.keywords || []).slice(0, 12).map((k) => String(k).trim().toLowerCase()).filter((k) => k.length > 2).map((k) => new RegExp("\\b" + k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+"), "i")) }));
  const papers = Object.entries(library.files).filter(([rel, f]) => /Question paper|Specimen paper/.test(f.meta.type || "") && matches(f.meta, rel, { code, subject }) && (!only || only(rel)));
  const years = new Set(), rows = list.map((t) => ({ name: t.name, counts: {}, total: 0 }));
  for (const [, f] of papers) {
    const y = f.meta.year || "Specimen"; years.add(y);
    list.forEach((t, i) => {
      const pages = f.pages.filter((p) => t.res.some((re) => re.test(p))).length;
      if (pages) { rows[i].counts[y] = (rows[i].counts[y] || 0) + pages; rows[i].total += pages; }
    });
  }
  return { papers: papers.length, years: [...years].sort(), rows: rows.sort((a, b) => b.total - a.total) };
}
