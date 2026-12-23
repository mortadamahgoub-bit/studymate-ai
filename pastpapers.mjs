// Real past papers on demand, for the online version (and PCs whose Library is empty).
// Finds a subject's question papers and mark schemes on the boards' own public pages, reads their text in memory,
// and keeps only that text for a while. No PDF is saved, and nothing is passed on except the questions used in a mock.
import path from "node:path";
import { extractText } from "unpdf";
import { CATALOG, cambridgeItems, pearsonItems } from "./downloader.mjs";
import { describe } from "./library.mjs";

const UA = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) StudyMateAI/1.0" };
const lists = new Map();            // subject code -> { t, items }
const texts = new Map();            // "pp:<name>" -> text (most recent 40 kept)
const LIST_MS = 12 * 3600000;

async function listFor(code) {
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
  const m = b.match(/^(.*?[-_])que[-_](\d{8})/); if (!m) return null;
  let best = null, gap = Infinity;
  for (const x of items) { const y = x.name.toLowerCase().match(/^(.*?[-_])(rms|msc|ms)[-_](\d{8})/); if (!y || y[1] !== m[1]) continue; const g = +y[3] - +m[2]; if (g >= 0 && g < 10000 && g < gap) { best = x; gap = g; } }
  return best;
}
async function readPdf(url, max) {
  const r = await fetch(url, { headers: UA, redirect: "manual", signal: AbortSignal.timeout(60000) });
  if (r.status !== 200) throw new Error("not public");
  const buf = new Uint8Array(await r.arrayBuffer());
  if (buf.length > 25e6) throw new Error("too large");
  const { text } = await extractText(buf, { mergePages: true });
  return String(text).replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").slice(0, max);
}
function remember(id, text) { texts.delete(id); texts.set(id, text); while (texts.size > 40) texts.delete(texts.keys().next().value); }

// Pick up to n random question papers matching the paper's file-name pattern, with their mark schemes.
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
  const r = await fetch(url, { headers: UA, redirect: "manual", signal: AbortSignal.timeout(60000) });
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
export function loadOfficial(code, library, { names, n = 6 } = {}) {
  const job = jobs.get(code);
  if (job?.loading) return job;
  const j = { loading: true, done: 0, total: 0, error: "" }; jobs.set(code, j);
  (async () => {
    try {
      const items = await listFor(code), byName = new Map(items.map((x) => [x.name, x]));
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
  const re = /\(Total for Question (\d+) (?:=|is) (\d+) marks?\)|\[Total: (\d+)\]/gi; let m;
  while ((m = re.exec(all))) {
    let seg = all.slice(prev, m.index); const end = re.lastIndex;
    let num = m[1];
    const want = num ? new RegExp(`(^|\\n)${num}\\s`) : /(^|\n)(\d{1,2})\s+\S/;
    const at = seg.search(want);
    if (!num) { const x = seg.match(/(^|\n)(\d{1,2})\s+\S/); num = x ? x[2] : String(out.length + 1); }
    let base = prev + Math.max(0, at); if (at >= 0) seg = seg.slice(at);
    let marks = +(m[2] || m[3]);
    // Cambridge prints "[Total: N]" only after questions with parts, so a one-part question can run into the next one.
    // Split it off where the next question number starts, giving it the marks shown in its own brackets.
    if (!m[1]) for (let k = 0; k < 4; k++) {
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
  return out;
}
// Build a mix worth `target` marks from many different papers (up to `nPapers`), one question per paper where possible.
// Only the question papers are needed to start; their mark schemes load in the background while the student works.
const msPending = new Map();                             // question paper rel -> promise of its mark scheme
async function pool(list, n, fn) { const out = []; let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < list.length) { const k = i++; out[k] = await fn(list[k]); } })); return out; }
export async function buildMix(library, code, pattern, target, nPapers = 8, mcq = 0) {
  const re = new RegExp(pattern, "i");
  let rels = Object.keys(library.files).filter((r) => re.test(path.basename(r)) && (library.files[r].url ? true : library.markSchemeFor(r))).sort(() => Math.random() - 0.5).slice(0, nPapers);
  const local = rels.filter((r) => !library.files[r].url).length;
  rels = rels.filter((r) => !library.files[r].url);       // fresh online picks every time, so repeat mocks differ
  if (rels.length < nPapers) {
    const items = await listFor(code).catch(() => []);
    const qps = items.filter((x) => re.test(x.name) && msFor(x.name, items)).sort(() => Math.random() - 0.5).slice(0, nPapers - rels.length);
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
  const byPaper = rels.map((rel) => splitQuestions(library.files[rel]?.pages || []).map((q) => ({ ...q, rel, name: path.basename(rel) })).sort(() => Math.random() - 0.5)).filter((l) => l.length);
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
  return { questions: picked, total: got, papers: [...new Set(picked.map((q) => q.name))], local };
}
// Before marking: wait for the mark schemes of these papers to finish loading.
export async function marksReady(library, rels) {
  await Promise.all(rels.map((r) => msPending.get(r)).filter(Boolean));
  return rels.map((r) => ({ rel: r, ms: path.basename(library.markSchemeFor(r) || "") }));
}
