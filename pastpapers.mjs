// Real past papers on demand, for the online version (and PCs whose Library is empty).
// Finds a subject's question papers and mark schemes on the boards' own public pages, reads their text in memory,
// and keeps only that text for a while. No PDF is saved, and nothing is passed on except the questions used in a mock.
import path from "node:path";
import { extractText } from "unpdf";
import { CATALOG, cambridgeItems, pearsonItems } from "./downloader.mjs";
import { describe, pearsonMs, msConfirms } from "./library.mjs";
import { findQuestions, topicIndex } from "./topicindex.mjs";

const UA = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) StudyMateAI/1.0" };
const lists = new Map();            // subject code -> { t, items }
const texts = new Map();            // "pp:<name>" -> text (most recent 40 kept)
const LIST_MS = 12 * 3600000;

// ---- Locked papers: the boards keep their newest papers behind a school login. Each paper and mark scheme is checked
// in the background (a light HEAD request, a few at a time) and the result saved. Only files confirmed locked are hidden;
// a network error changes nothing. Locked files are checked again daily and open ones weekly, so unlocked papers come back by themselves.
let stStore = null, status = {}, running = false, saveT = null; const inflight = new Set();
const isLocked = (url) => status[url]?.s === "locked";
const saveStatus = () => { clearTimeout(saveT); saveT = setTimeout(() => stStore?.set("ppstatus.json", status), 5000); };
async function probe(url) {
  try { const r = await fetch(url, { method: "HEAD", headers: UA, redirect: "manual", signal: AbortSignal.timeout(20000) });
    return r.status === 200 ? "open" : [301, 302, 303, 307, 308, 401, 403, 404, 410].includes(r.status) ? "locked" : null; } catch { return null; }
}
const due = (x) => { const e = status[x.url]; return !e || Date.now() - e.t > (e.s === "locked" ? 24 : 7 * 24) * 3600000; };
const checkable = (x) => /^(Question paper|Mark scheme)$/.test(describe(x.name).type || "");
async function checkItems(items) {
  const todo = items.filter((x) => checkable(x) && due(x)); let i = 0;
  await Promise.all(Array.from({ length: 3 }, async () => { while (i < todo.length) { const x = todo[i++]; if (inflight.has(x.url)) continue; inflight.add(x.url); const s = await probe(x.url); inflight.delete(x.url); if (s) { status[x.url] = { s, t: Date.now() }; saveStatus(); } await new Promise((r) => setTimeout(r, 150)); } }));
}
export async function checkAllPapers() { if (running) return; running = true; try { for (const s of CATALOG) { try { await checkItems(await rawList(s.code)); } catch {} } } finally { running = false; } }
export function initPaperChecks(store) { stStore = store; status = store.get("ppstatus.json") || {}; setTimeout(checkAllPapers, 30000); setInterval(checkAllPapers, 6 * 3600000).unref?.(); }
export async function lockStats(code) { const raw = await rawList(code), c = raw.filter(checkable), q = c.filter((x) => describe(x.name).type === "Question paper");
  return { papers: q.length, lockedPapers: q.filter((x) => isLocked(x.url)).length, unchecked: c.filter((x) => !status[x.url]).length, markSchemes: c.length - q.length, lockedMs: c.filter((x) => describe(x.name).type === "Mark scheme" && isLocked(x.url)).length }; }
async function listFor(code) { const raw = await rawList(code); checkItems(raw).catch(() => {}); return raw.filter((x) => !isLocked(x.url) && !NO_SCHEME.test(x.name)); }
// Papers whose mark scheme on the board's site belongs to another exam series, so answers to them can't be marked.
const NO_SCHEME = /^wma12-01-que-20190619/i;   // June 2019 P2: the file dated for it is October 2019's
async function rawList(code) {
  const s = CATALOG.find((x) => x.code.toLowerCase() === String(code).toLowerCase());
  if (!s) throw new Error("Past papers for this subject aren't available yet.");
  const hit = lists.get(s.code);
  if (hit && Date.now() - hit.t < LIST_MS) return hit.items;
  const raw = s.slug ? await cambridgeItems(s, 2015, 2030) : await pearsonItems(s, 2015, 2030);
  const items = raw.map((x) => ({ url: x.url, name: path.basename(x.file) }));
  lists.set(s.code, { t: Date.now(), items });
  return items;
}
function msFor(name, items) {
  const b = name.toLowerCase();
  if (b.includes("_qp_")) return items.find((x) => x.name.toLowerCase() === b.replace("_qp_", "_ms_")) || null;
  const n = pearsonMs(name, items.map((x) => x.name)); return n ? items.find((x) => x.name === n) : null;
}
// One quick retry: the board's site sometimes drops a connection.
const getFile = (url) => { const go = () => fetch(url, { headers: UA, redirect: "manual", signal: AbortSignal.timeout(60000) }); return go().catch(() => new Promise((ok) => setTimeout(ok, 800)).then(go)); };
async function readPdf(url, max) {
  const r = await getFile(url);
  if (r.status !== 200) throw new Error("not public");
  const buf = new Uint8Array(await r.arrayBuffer());
  if (buf.length > 25e6) throw new Error("too large");
  const { text } = await extractText(buf, { mergePages: true });
  return String(text).replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").slice(0, max);
}
function remember(id, text) { texts.delete(id); texts.set(id, text); while (texts.size > 40) texts.delete(texts.keys().next().value); }

// Pick up to n random question papers matching the paper's file-name pattern, with their mark schemes.
// A student's preferred paper version (Pearson International GCSE R papers, offered in some countries, or the standard
// papers) comes first; the other versions are still used after it, never hidden.
const isRPaper = (n) => { const m = String(n).toLowerCase().replace(/_/g, "-").match(/^[a-z0-9]+-([a-z0-9]+)-que-/); return !!(m && /r$/.test(m[1])); };
export function preferFirst(list, prefer, nameOf = (x) => x.name) {
  if (prefer !== "R" && prefer !== "std") return list;
  const want = (x) => isRPaper(nameOf(x)) === (prefer === "R");
  return [...list.filter(want), ...list.filter((x) => !want(x))];
}
export async function pickPapers(code, pattern, n = 3) {
  const items = await listFor(code), re = new RegExp(pattern, "i");
  const qps = items.filter((x) => re.test(x.name)).sort(() => Math.random() - 0.5);
  const out = [];
  for (const q of qps) {
    if (out.length >= n) break;
    const ms = msFor(q.name, items);
    if (!ms) continue;                       // only papers whose official mark scheme is public too
    try {
      const id = "pp:" + q.name, mid = "pp:" + ms.name;
      if (!texts.has(id)) remember(id, await readPdf(q.url, 60000));
      if (!texts.has(mid)) remember(mid, await readPdf(ms.url, 40000));
      if (!msConfirms(q.name, texts.get(mid))) continue;   // the mark scheme must name the same series and paper
      if (texts.get(id).length < 500) continue; // scanned paper with no text
      out.push({ id, name: q.name, ms: ms.name, url: q.url });
    } catch { /* locked or broken: try the next one */ }
  }
  return { papers: out, available: qps.length };
}
export function ppText(id) { return texts.get(id) || ""; }
export function ppContext(ids, per) {
  return ids.filter((id) => texts.has(id)).map((id) => {
    const name = id.slice(3), items = [...lists.values()].flatMap((l) => l.items), ms = msFor(name, items);
    return `<paper name="${name}">${texts.get(id).slice(0, per * 0.6)}</paper>` + (ms && texts.has("pp:" + ms.name) ? `\n<mark_scheme name="${ms.name}">${texts.get("pp:" + ms.name).slice(0, per * 0.4)}</mark_scheme>` : "");
  }).join("\n");
}

// ---------- The online Library: official papers read into the app's Library in memory ----------
const MAX_ONLINE = 60;                                   // files kept at once (about 10 MB of text)
const loaded = [];                                       // rels in the order they were added
const jobs = new Map();                                  // code -> { loading, done, total, error }
async function readPages(url) {
  const r = await getFile(url);
  if (r.status !== 200) throw new Error("not public");
  const buf = new Uint8Array(await r.arrayBuffer());
  if (buf.length > 25e6) throw new Error("too large");
  const { text } = await extractText(buf, { mergePages: false });
  return text.map((t) => t.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim());
}
export async function listOfficial(code, library) {
  const items = await listFor(code);
  return items.filter((x) => /\.pdf$/i.test(x.name)).map((x) => { const m = describe(x.name); return { name: x.name, type: m.type, year: m.year || 0, session: m.session || "", paper: m.paper || "", loaded: !!library.files[`Online/${code}/${x.name}`] }; })
    .filter((x) => /Question paper|Mark scheme|Examiner report|Specimen/.test(x.type)).sort((a, b) => b.year - a.year || a.name.localeCompare(b.name));
}
// Load papers into the Library: the given ones (with their mark schemes), or the newest n question papers.
export function loadOfficial(code, library, { names, n = 6, only = null } = {}) {
  const job = jobs.get(code);
  if (job?.loading) return job;
  const j = { loading: true, done: 0, total: 0, error: "" }; jobs.set(code, j);
  (async () => {
    try {
      const items = (await listFor(code)).filter((x) => !only || only(x.name)), byName = new Map(items.map((x) => [x.name, x]));
      let want = names?.length ? names.map((x) => byName.get(x)).filter(Boolean)
        : items.filter((x) => describe(x.name).type === "Question paper").sort((a, b) => (describe(b.name).year || 0) - (describe(a.name).year || 0)).filter((x) => msFor(x.name, items)).slice(0, n);
      const extra = []; for (const q of want) { const ms = msFor(q.name, items); if (ms && !want.includes(ms)) extra.push(ms); }
      want = [...want, ...extra].slice(0, 24);
      j.total = want.length;
      for (const x of want) {
        const rel = `Online/${code}/${x.name}`;
        if (!library.files[rel]) {
          try { library.addVirtual(rel, await readPages(x.url), x.url); loaded.push(rel); } catch {}
          while (loaded.length > MAX_ONLINE) library.dropVirtual(loaded.shift());
        }
        j.done++;
      }
    } catch (e) { j.error = e.message; }
    j.loading = false;
  })();
  return j;
}
export const loadStatus = (code) => jobs.get(code) || { loading: false, done: 0, total: 0, error: "" };

// ---------- Mix of real questions without any AI: split papers into whole questions by their mark totals ----------
const NOISE = /DO NOT WRITE IN THIS (AREA|MARGIN)|^\s*\*P\d+[A-Z]*\d*\*|©\s*UCLES|UCLES \d{4}|BLANK PAGE|^\s*\[?Turn over\]?\s*$|^\s*\d{1,2}\s*$/;
// Small fixes for text read out of a PDF: powers of ten lose their superscript.
const SUP = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", "-": "⁻", "–": "⁻", "−": "⁻" };
const tidy = (t) => t.replace(/×\s*10\s*\^?\s*([–−-]?\d{1,2})(?!\d)/g, (_, e) => "× 10" + [...e].map((c) => SUP[c] || c).join(""))
  .replace(/\b(m|cm|mm|s|kg|mol|dm)\s?\^?([–−-]?[123])\b(?![\d.])/g, (_, u, e) => u + [...e].map((c) => SUP[c] || c).join(""));
export function splitQuestions(pages) {
  let all = "", starts = [];
  pages.forEach((p, i) => { if (i === 0) return; starts.push([all.length, i + 1]); all += p.split("\n").map((l) => l.replace(/DO NOT WRITE IN THIS (AREA|MARGIN)/g, "")).filter((l) => !NOISE.test(l)).join("\n") + "\n"; });
  const pageAt = (pos) => { let pg = 2; for (const [o, n] of starts) if (o <= pos) pg = n; return pg; };
  const out = []; let prev = 0;
  // Three printed forms: "(Total for Question 4 is 9 marks)", "[Total: 9]", and "(Total 9 marks)" on 2020-21 Pearson maths papers.
  const re = /\(Total for Question (\d+) (?:=|is) (\d+) marks?\)|\[Total: (\d+)\]|\(Total (\d+) marks?\)/gi; let m;
  const full = +(String(pages[0] || "").match(/total mark for this paper is (\d+)/i) || [])[1] || Infinity;
  while ((m = re.exec(all))) {
    if (m[4] && out.reduce((a, q) => a + q.marks, 0) >= full) break;   // the rest is the answer booklet, which repeats every question
    let seg = all.slice(prev, m.index); const end = re.lastIndex;
    let num = m[1] || (m[4] ? String(out.length + 1) : undefined);
    if (m[1] && out.some((q) => q.num === num)) { prev = end; continue; }   // the answer-booklet copy of a question already read
    const want = num ? new RegExp(`(^|\\n)\\s*${num}\\.?\\s(?!\\s*\\d+ \\d+ \\d+ )`) : /(^|\n)(\d{1,2})\s+\S/;
    const at = seg.search(want);
    if (!num) { const x = seg.match(/(^|\n)(\d{1,2})\s+\S/); num = x ? x[2] : String(out.length + 1); }
    let base = prev + Math.max(0, at); if (at >= 0) seg = seg.slice(at);
    let marks = +(m[2] || m[3] || m[4]);
    // Cambridge prints "[Total: N]" only after questions with parts, so a one-part question can run into the next one.
    // Split it off where the next question number starts, giving it the marks shown in its own brackets.
    if (m[3]) for (let k = 0; k < 4; k++) {
      const nx = seg.slice(5).search(new RegExp(`\\n${+num + 1}\\s+[A-Z]`)); if (nx < 0) break;
      const head = seg.slice(0, nx + 5), hm = [...head.matchAll(/\[(\d{1,2})\]/g)].reduce((a, x) => a + +x[1], 0);
      if (!hm || hm > 20) break;
      out.push({ num, marks: hm, text: head.replace(/\.{6,}/g, "……").replace(/\n{3,}/g, "\n\n").trim().slice(0, 6000), page: pageAt(base), endPage: pageAt(base + nx + 4) });
      base += nx + 6; seg = seg.slice(nx + 6); num = String(+num + 1);
    }
    const text = seg.replace(/\.{6,}/g, "……").replace(/\n{3,}/g, "\n\n").trim();
    if (text.length > 20) out.push({ num, marks, text: text.slice(0, 6000), page: pageAt(base), endPage: pageAt(m.index) });
    prev = end;
  }
  // Papers with no question totals at all (e.g. Cambridge maths): split at the question numbers 1, 2, 3… in order,
  // and add up the [N] marks printed in each one.
  if (!out.length) {
    // Keep lone number lines here: a question that starts with a diagram has its number on a line of its own.
    // A number only counts as the next question once the current one has shown a mark in brackets, so axis labels are skipped.
    const LONE = /^\s*\d{1,2}\s*$/; let txt = "", st2 = [];
    pages.forEach((p, i) => { if (i === 0) return; st2.push([txt.length, i + 1]); txt += p.split("\n").filter((l) => LONE.test(l) || !NOISE.test(l)).join("\n") + "\n"; });
    const pageAt2 = (pos) => { let pg = 2; for (const [o, n] of st2) if (o <= pos) pg = n; return pg; };
    const cuts = []; let want = 1, mm; const qre = /(^|\n)(\d{1,2})(?:\s+(?=\S)|\s*$)/g;
    while ((mm = qre.exec(txt))) {
      const at = mm.index + mm[1].length, n = +mm[2], prevSeg = cuts.length ? txt.slice(cuts.at(-1)[0], at) : "";
      if (cuts.length && !/\[\d{1,2}\]/.test(prevSeg)) continue;
      if (!/\S/.test(txt.slice(at + mm[2].length, txt.indexOf("\n", at + 1) < 0 ? txt.length : txt.indexOf("\n", at + 1)))) {   // a number alone on its line
        // Counts only at the top of a page, or when a sentence follows (not a fraction or a scale on an axis).
        const pgStart = [...st2].reverse().find(([o]) => o <= at)?.[0] ?? 0, after = txt.slice(qre.lastIndex).split("\n").find((l) => l.trim()) || "";
        if (/\S/.test(txt.slice(pgStart, at)) && !/^\s*(\([a-z]\)|[A-Z][a-z]+\s+\S.{5,})/.test(after)) continue;
      }
      if (n === want || (want > 1 && n === want + 1)) { cuts.push([at, String(n)]); want = n + 1; }
      else if (want === 1 && n === 2) { cuts.push([0, "1"]); if (/\[\d{1,2}\]/.test(txt.slice(0, at))) { cuts.push([at, "2"]); want = 3; } else want = 2; }
    }
    cuts.forEach(([at, num], i) => {
      const stop = i + 1 < cuts.length ? cuts[i + 1][0] : txt.length, seg = txt.slice(at, stop);
      const marks = [...seg.matchAll(/\[(\d{1,2})\]/g)].reduce((a, x) => a + +x[1], 0);
      const text = seg.split("\n").filter((l, j) => j === 0 || !LONE.test(l)).join("\n").replace(/\.{6,}/g, "……").replace(/\n{3,}/g, "\n\n").trim();
      if (marks && marks <= 30 && text.length > 20) out.push({ num, marks, text: text.slice(0, 6000), page: pageAt2(at), endPage: pageAt2(Math.max(at, stop - 1)) });
    });
  }
  // Cambridge multiple-choice papers print no marks at all: every question is a number followed by the options A to D.
  if (!out.length) {
    let txt = "", st2 = []; pages.forEach((p, i) => { if (i === 0) return; st2.push([txt.length, i + 1]); txt += p + "\n"; });
    const pageAt2 = (pos) => { let pg = 2; for (const [o, n] of st2) if (o <= pos) pg = n; return pg; };
    const cuts = []; let from = 0;
    for (let n = 1; n <= 40; n++) {   // question n starts at its number, once the question before has shown its four options
      const re = new RegExp(`(^|\\n)[ ]*${n}[ ]+(?=[A-Z(“"'‘]|\\d)`, "g"); re.lastIndex = from; let mm, at = -1;
      while ((mm = re.exec(txt))) { const p = mm.index + mm[1].length; if (!cuts.length || HAS_OPTS.test(txt.slice(cuts.at(-1)[0], p))) { at = p; break; } }
      if (at < 0) continue; cuts.push([at, String(n)]); from = at + 2;
    }
    // Newer files give the text back with each number and option letter after its words: "What is M?6", "water, H2OD".
    // There a question starts right after the last option of the one before.
    if (cuts.length < 10) {
      cuts.length = 0; from = 0;
      for (let n = 1; n <= 40; n++) {
        const re = new RegExp(`(?:[^\\d\\n]|(?:^|\\n))${n}(?=\\n)`, "g"); re.lastIndex = from; let mm, at = -1;
        while ((mm = re.exec(txt))) { const prev = txt.slice(from, mm.index), seen = (prev.match(/[ABCD]\n/g) || []).length;
          if (/UCLES \d{4}\s*$/.test(prev)) continue;                       // the page number under the copyright line
          if (seen > 9) break;                                             // too far on: this number wasn't printed as text
          if (n === 1 || seen >= 1) { at = mm.index; break; } }
        if (at < 0) continue;
        const opts = [...txt.slice(from, at).matchAll(/[ABCD]\n/g)].at(-1), pg = [...st2].reverse().find(([o]) => o <= at)?.[0] ?? 0;
        cuts.push([Math.max(pg, cuts.length && opts ? from + opts.index + 2 : 0), String(n)]); from = at + String(n).length + 1;
      }
    }
    if (cuts.length >= 10) cuts.forEach(([at, num], i) => {
      const stop = i + 1 < cuts.length ? cuts[i + 1][0] : txt.length, seg = txt.slice(at, stop);
      if (i + 1 < cuts.length && +cuts[i + 1][1] !== +num + 1) return;   // the next question's start wasn't found, so this piece holds two
      const text = seg.split("\n").filter((l) => !NOISE.test(l)).join("\n").replace(/\n{3,}/g, "\n\n").trim();
      if ((HAS_OPTS.test(seg) || /[A-D]\n[\s\S]*[A-D](\n|$)/.test(seg)) && text.length < 2500) out.push({ num, marks: 1, text, page: pageAt2(at), endPage: pageAt2(at) });
    });
  }
  return out;
}
const HAS_OPTS = /(^|\s)A\s[\s\S]*\sB\s[\s\S]*\sC\s[\s\S]*\sD(\s|$)/;
// Build a mix worth `target` marks from many different papers (up to `nPapers`), one question per paper where possible.
// Only the question papers are needed to start; their mark schemes load in the background while the student works.
const msPending = new Map();                             // question paper rel -> promise of its mark scheme
async function pool(list, n, fn) { const out = []; let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < list.length) { const k = i++; out[k] = await fn(list[k]); } })); return out; }
export async function buildMix(library, code, pattern, target, nPapers = 8, mcq = 0, seen = [], prefer = "") {
  const skip = new Set(seen);
  const re = new RegExp(pattern, "i");
  let rels = preferFirst(Object.keys(library.files).filter((r) => re.test(path.basename(r)) && (library.files[r].url ? true : library.markSchemeFor(r))).sort(() => Math.random() - 0.5), prefer, (r) => path.basename(r)).slice(0, nPapers);
  const local = rels.filter((r) => !library.files[r].url).length;
  rels = rels.filter((r) => !library.files[r].url);       // fresh online picks every time, so repeat mocks differ
  if (rels.length < nPapers) {
    const items = await listFor(code).catch(() => []);
    const qps = preferFirst(items.filter((x) => re.test(x.name) && msFor(x.name, items)).sort(() => Math.random() - 0.5), prefer).slice(0, nPapers - rels.length);
    const got = await pool(qps, 4, async (q) => {
      const rel = `Online/${code}/${q.name}`, ms = msFor(q.name, items), mrel = `Online/${code}/${ms.name}`;
      try {
        if (!library.files[rel]) { library.addVirtual(rel, await readPages(q.url), q.url); loaded.push(rel); }
        if (!library.files[mrel] && !msPending.has(rel)) msPending.set(rel, readPages(ms.url).then((pg) => { library.addVirtual(mrel, pg, ms.url); loaded.push(mrel); }).catch(() => {}).finally(() => setTimeout(() => msPending.delete(rel), 60000)));
        return rel;
      } catch { return null; }
    });
    rels.push(...got.filter(Boolean));
    while (loaded.length > MAX_ONLINE) library.dropVirtual(loaded.shift());
  }
  // Split every paper into whole questions, then take one random question from each paper in turn until the total is reached.
  // Questions the student has had before go to the back, so they're only used if there aren't enough new ones.
  const byPaper = rels.map((rel) => splitQuestions(library.files[rel]?.pages || []).map((q) => ({ ...q, rel, name: path.basename(rel), id: path.basename(rel) + "#" + q.num })).map((q) => ({ ...q, seen: skip.has(q.id) }))
    .sort(() => Math.random() - 0.5).sort((a, b) => a.seen - b.seen)).filter((l) => l.length);
  if (!byPaper.length) return { questions: [], papers: [], reason: rels.length ? "split" : "none" };
  const picked = []; let got = 0, progress = true;
  // Papers with a multiple-choice section: take exactly that many 1-mark questions first, then only longer ones.
  if (mcq) {
    for (let k = 0; k < 400 && picked.length < mcq; k++) {
      const list = byPaper[k % byPaper.length], i = list.findIndex((q) => q.marks === 1);
      if (i >= 0) { const [q] = list.splice(i, 1); picked.push(q); got += 1; }
      if (k >= byPaper.length && !byPaper.some((l) => l.some((q) => q.marks === 1))) break;
    }
    byPaper.forEach((l, i) => (byPaper[i] = l.filter((q) => q.marks > 1)));
  }
  while (got < target && progress) {
    progress = false;
    for (const list of byPaper.sort(() => Math.random() - 0.5)) {
      const i = list.findIndex((q) => got + q.marks <= target && !picked.some((p) => p.num === q.num && p.text.slice(0, 80) === q.text.slice(0, 80)));
      if (i < 0) continue;
      const [q] = list.splice(i, 1); picked.push(q); got += q.marks; progress = true;
      if (got >= target) break;
    }
  }
  picked.sort((a, b) => (+a.num || 0) - (+b.num || 0));
  for (const q of picked) {
    const m = describe(q.name);
    q.label = `${m.session ? m.session + " " : ""}${m.year || ""}${m.board === "cambridge" && m.paper ? " Paper " + m.paper : ""}, Q${q.num}`.trim();
    q.text = tidy(q.text.replace(new RegExp(`^${q.num}\\s+`), ""));
  }
  return { questions: picked, total: got, papers: [...new Set(picked.map((q) => q.name))], local, repeats: picked.filter((q) => q.seen).length };
}
// Before marking: wait for the mark schemes of these papers to finish loading.
export async function marksReady(library, rels) {
  await Promise.all(rels.map(async (r) => { await msPending.get(r); await ensureMs(library, String(r).split("/")[1], r); }));
  return rels.map((r) => ({ rel: r, ms: path.basename(library.markSchemeFor(r) || "") }));
}

// ================= Past-paper practice (real questions one at a time, unseen first) =================
// Examiner reports: Pearson "pef" files match a question paper by prefix and date; Cambridge has one report per series.
function erFor(name, items) {
  const b = name.toLowerCase();
  if (b.includes("_qp_")) { const s = b.match(/^(\d{4}_[smw]\d\d)_/); return s ? items.find((x) => x.name.toLowerCase().startsWith(s[1]) && /_er\.pdf$/i.test(x.name)) || null : null; }
  const m = b.match(/^(.*?[-_])que[-_](\d{8})/); if (!m) return null;
  let best = null, gap = Infinity;
  for (const x of items) { const y = x.name.toLowerCase().match(/^(.*?[-_])pef[-_](\d{8})/); if (!y || y[1] !== m[1]) continue; const g = Math.abs(+y[2] - +m[2]); if (g < 10000 && g < gap) { best = x; gap = g; } }
  return best;
}
const fetching = new Map();   // the same file asked for twice at once is downloaded once
async function ensure(library, code, item) {
  const rel = `Online/${code}/${item.name}`;
  if (library.files[rel]) return rel;
  if (!fetching.has(rel)) fetching.set(rel, readPages(item.url).then((pages) => { library.addVirtual(rel, pages, item.url); loaded.push(rel); while (loaded.length > MAX_ONLINE) library.dropVirtual(loaded.shift()); }).finally(() => fetching.delete(rel)));
  await fetching.get(rel); return rel;
}
export const isMcq = (q) => q.marks === 1 && (/(^|\n)\s*A\s+\S[\s\S]*\n\s*B\s+\S[\s\S]*\n\s*C\s+\S/.test(q.text) || (/_qp_/i.test(q.name || "") && !/\[\d+\]/.test(q.text))
  || (/^[wW]/.test(q.name || "") && !/……|_{6}/.test(q.text) && ["A", "B", "C", "D"].every((l) => new RegExp(`(^|\\s)${l}(\\s|$)`).test(q.text))));   // options that are graphs or pictures, with only their letters as text
// A few random question papers (with mark schemes) for this paper, split into questions; seen ones are skipped.
export async function practice(library, code, pattern, { kind = "any", n = 5, seen = [], ids = [], prefer = "", topics = [] } = {}) {
  const re = new RegExp(pattern, "i"), skip = new Set(seen); let byTopic = false;
  if (!ids.length && topics.length && topicIndex(code)) {   // chosen topics: straight to the questions on them, from any open paper
    const found = await topicQuestions(code, pattern, { topics, kind, prefer }), fresh = found.items.filter((q) => !skip.has(q.id)), mix = (l) => l.sort(() => Math.random() - 0.5), rank = (l) => preferFirst([...mix(l.filter((q) => q.main)), ...mix(l.filter((q) => !q.main))], prefer);
    if (found.items.length) { ids = rank(fresh).slice(0, Math.min(n, 8)).map((q) => q.id); byTopic = true; if (!ids.length) return { questions: [], exhausted: true, byTopic }; }
  }
  if (ids.length) {   // specific questions again (the student's past mistakes)
    const items = await listFor(code).catch(() => []), want = new Map();
    for (const id of ids.slice(0, 20)) { const [name, num] = id.split("#"); if (!want.has(name)) want.set(name, new Set()); want.get(name).add(num); }
    const out = [];
    await pool([...want], 4, async ([name, nums]) => {
      let rel = Object.keys(library.files).find((r) => path.basename(r) === name);
      if (!rel) { const it = items.find((x) => x.name === name); if (!it) return; try { rel = await ensure(library, code, it); const ms = msFor(name, items); if (ms) ensure(library, code, ms).catch(() => {}); } catch { return; } }
      for (const q of splitQuestions(library.files[rel]?.pages || [])) if (nums.has(q.num)) out.push({ ...q, rel, name, id: name + "#" + q.num });
    });
    return { questions: finishQs(out), exhausted: false, byTopic };
  }
  const local = preferFirst(Object.keys(library.files).filter((r) => !library.files[r].url && re.test(path.basename(r)) && library.markSchemeFor(r)), prefer, (r) => path.basename(r));
  const items = await listFor(code).catch(() => []);
  const online = preferFirst(items.filter((x) => re.test(x.name) && msFor(x.name, items)).sort(() => Math.random() - 0.5), prefer);
  const out = [], tried = new Set();
  const take = (rel) => {
    const qs = splitQuestions(library.files[rel]?.pages || []).map((q) => ({ ...q, rel, name: path.basename(rel), id: path.basename(rel) + "#" + q.num }))
      .filter((q) => !skip.has(q.id) && (kind === "any" || (kind === "mcq") === isMcq(q)));
    for (const q of qs.sort(() => Math.random() - 0.5).slice(0, Math.max(2, Math.ceil(n / 3)))) if (out.length < n) out.push(q);
  };
  for (const rel of preferFirst([...local].sort(() => Math.random() - 0.5), prefer, (r) => path.basename(r))) { if (out.length >= n) break; take(rel); }
  for (let i = 0; i < online.length && out.length < n && tried.size < 8; i += 4) {
    const batch = online.slice(i, i + 4); batch.forEach((b) => tried.add(b.name));
    const rels = await pool(batch, 4, async (q) => { try { const rel = await ensure(library, code, q); const ms = msFor(q.name, items);
      if (ms && !msPending.has(rel) && !library.files[`Online/${code}/${ms.name}`]) msPending.set(rel, ensure(library, code, ms).catch(() => {}).finally(() => setTimeout(() => msPending.delete(rel), 60000)));
      return rel; } catch { return null; } });
    for (const rel of rels.filter(Boolean)) { if (out.length >= n) break; take(rel); }
  }
  return { questions: finishQs(out).sort(() => Math.random() - 0.5), exhausted: !out.length && skip.size > 0 };
}
// Every real question on a topic (or matching any words), from all the open papers for these paper patterns, newest first.
// Only says where each question is; the browser shows it from the board's own PDF.
export async function topicQuestions(code, pattern, { topics = [], q = "", kind = "any", prefer = "" } = {}) {
  const items = await listFor(code), open = new Set(items.filter((x) => new RegExp(pattern, "i").test(x.name)).map((x) => x.name));
  const opt = { q, kind, allow: (n) => open.has(n) }; let r = findQuestions(code, { ...opt, topics });
  if (!r) return { items: [], topics: [], indexed: false };
  if (!r.hits.length && r.topics.length) r = findQuestions(code, { ...opt, q: r.topics.map((t) => t.replace(/\(.*?\)/g, " ")).join(" ") + " " });   // nothing filed under the topic: look for its words
  const month = (n) => +(n.match(/20\d{2}(\d{2})\d{2}/) || [])[1] || ({ m: 3, s: 6, w: 11 })[(n.match(/_([msw])\d\d_/i) || [])[1]?.toLowerCase()] || 0;
  const list = r.hits.map((h) => { const m = describe(h.name); return { ...h, id: h.name + "#" + h.num, rel: `Online/${code}/${h.name}`, year: m.year || 0, mo: month(h.name), session: m.session || "",
    label: `${m.session ? m.session + " " : ""}${m.year || ""}${m.board === "cambridge" && m.paper ? " Paper " + m.paper : m.board === "edexcel" ? (/^W/.test(m.code) ? " " + m.code : m.paper ? " Paper " + m.paper : "") : ""}, Q${h.num}`.trim() }; });
  list.sort((a, b) => b.main - a.main || b.year - a.year || b.mo - a.mo || a.name.localeCompare(b.name) || a.num - b.num);
  return { items: preferFirst(list, prefer), topics: r.topics, indexed: true };
}
// A paper the browser asks for by its Library name ("Online/<code>/<file>") when it isn't loaded: its address on the board's site, if it's open.
export async function onlineUrl(rel) { const m = String(rel).match(/^Online\/([A-Za-z0-9]{4,5})\/([^/]+)$/); return m ? (await listFor(m[1])).find((x) => x.name === m[2])?.url || "" : ""; }
function finishQs(out) {
  for (const q of out) {
    const m = describe(q.name); q.mcq = isMcq(q);
    q.label = `${m.session ? m.session + " " : ""}${m.year || ""}${m.board === "cambridge" && m.paper ? " Paper " + m.paper : ""}, Q${q.num}`.trim();
    q.text = tidy(q.text.replace(new RegExp(`^${q.num}\\s+`), ""));
  }
  return out;
}
// The official answer for one question: mark-scheme extract, the letter for multiple choice, and examiner-report comments.
// The mark scheme of a loaded paper, fetched (again) if it isn't there: the online app keeps only so many files, and a download can fail.
export async function ensureMs(library, code, rel) {
  if (!/^Online\//.test(rel) || library.markSchemeFor(rel)) return;
  try { const ms = msFor(path.basename(rel), await listFor(code)); if (ms) await ensure(library, code, ms); } catch {}
}
export async function officialAnswer(library, code, rel, num, msPartFn) {
  await msPending.get(rel);
  await ensureMs(library, code, rel);
  const msRel = library.markSchemeFor(rel); let ms = msRel ? msPartFn(msRel, num) : "";
  let letter = "";
  if (ms) { const m = ms.match(new RegExp(`(?:^|\\n)\\s*${num}\\s*(?:\\(\\w+\\))?\\s+([A-D])\\b(?=\\s+is the correct answer|\\s+\\(?1\\)?\\b|\\s*\\n)`)) || ms.match(new RegExp(`(?:^|\\n)\\s*${num}\\b[\\s\\S]{0,80}?only correct answer\\s*is\\s*([A-D])(?=l l|\\b)`, "i")); if (m) letter = m[1]; }
  let er = "";
  try {
    const items = await listFor(code), e = erFor(path.basename(rel), items);
    if (e) { const erRel = await ensure(library, code, e); const all = library.files[erRel].pages.join("\n");
      const at = all.search(new RegExp(`(Question|Q)\\s*(Number\\s*)?${num}\\b(?![.\\d])`, "i")); if (at >= 0) er = all.slice(at, at + 1800); }
  } catch {}
  return { ms: ms.slice(0, 6000), letter, er, msName: msRel ? path.basename(msRel) : "" };
}
// Question papers available for a paper pattern (newest first), for the practice room and the script checker.
export async function paperList(library, code, pattern) {
  const re = new RegExp(pattern || ".", "i"), items = await listFor(code).catch(() => []);
  const online = items.filter((x) => re.test(x.name) && describe(x.name).type === "Question paper").map((x) => ({ name: x.name, ms: msFor(x.name, items)?.name || "", where: "online" }));
  const local = Object.keys(library.files).filter((r) => !library.files[r].url && re.test(path.basename(r)) && describe(path.basename(r)).type === "Question paper").map((r) => ({ name: path.basename(r), rel: r, ms: path.basename(library.markSchemeFor(r) || ""), where: "pc" }));
  return [...local, ...online].map((x) => { const m = describe(x.name); return { ...x, year: m.year || 0, session: m.session || "", paper: m.paper || "", label: `${m.session ? m.session + " " : ""}${m.year || ""}${m.board === "cambridge" && m.paper ? " Paper " + m.paper : ""}`.trim() || x.name }; })
    .sort((a, b) => b.year - a.year || a.name.localeCompare(b.name));
}
// Load one question paper and its mark scheme now (waits), returning their Library names.
export async function loadPair(library, code, name) {
  const local = Object.keys(library.files).find((r) => !library.files[r].url && path.basename(r) === name);
  if (local) return { qp: local, ms: library.markSchemeFor(local) || "" };
  const items = await listFor(code), q = items.find((x) => x.name === name); if (!q) throw new Error("That paper isn't on the board's website.");
  const ms = msFor(q.name, items), [qp, msr] = await Promise.all([ensure(library, code, q), ms ? ensure(library, code, ms) : ""]);
  return { qp, ms: msr && library.markSchemeFor(qp) === msr ? msr : "" };   // only if its front page confirms the series
}
// The official PDF itself (only files listed on the board's site), for viewing side by side.
export async function officialUrl(code, name) { const items = await listFor(code); return items.find((x) => x.name === name)?.url || ""; }
