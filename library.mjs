// Study mate AI: the Library. Reads PDFs and notes from the Library folder, indexes them,
// and finds the passages that best match a question so the tutor can use and cite them.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { extractText } from "unpdf";

const EXT = new Set([".pdf", ".txt", ".md"]);
const STOP = new Set("the a an and or of to in on for is are was were be by with as at it this that from what which how why when explain describe state give show find calculate".split(" "));
const tokens = (s) => (String(s).toLowerCase().match(/[a-z0-9]+(?:\.[0-9]+)?/g) || []).filter((w) => w.length > 1 && !STOP.has(w));

// Work out board, subject code, year, session and paper type from common file names:
// Cambridge: 0620_s23_qp_42.pdf   Edexcel: 4CH1_1C_que_20230607.pdf, WCH11_01_msc_20230817.pdf, 9MA0-01-rms-20230817.pdf
export function describe(rel) {
  const name = path.basename(rel), low = rel.toLowerCase(), m = {};
  let x;
  if ((x = name.match(/(\d{4})[_-]([msw])(\d{2})[_-](qp|ms|er|gt|in|ci|sf|pre|sp|sm)(?:[_-](\d+))?/i))) {
    m.board = "cambridge"; m.code = x[1]; m.year = 2000 + +x[3];
    m.session = { m: "Feb/March", s: "May/June", w: "Oct/Nov" }[x[2].toLowerCase()];
    m.type = { qp: "Question paper", ms: "Mark scheme", er: "Examiner report", gt: "Grade thresholds", in: "Insert", ci: "Confidential instructions", sf: "Source files", pre: "Pre-release", sp: "Specimen paper", sm: "Specimen mark scheme" }[x[4].toLowerCase()];
    if (x[5]) m.paper = x[5];
  } else if ((x = name.match(/\b(4[A-Z]{2}[0-9]|[WY][A-Z]{2}\d{2}|9[A-Z]{2}0|8[A-Z]{2}0)[_ -]?([0-9A-Z]{1,3})?/i))) {
    m.board = "edexcel"; m.code = x[1].toUpperCase(); if (x[2]) m.paper = x[2].toUpperCase();
    const d = name.match(/(20\d{2})(\d{2})\d{2}/); if (d) { m.year = +d[1]; m.session = ["", "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][+d[2]]; }
    if (/[_ -](que|qp|question)/i.test(name)) m.type = "Question paper";
    else if (/[_ -](rms|msc|ms|mark)/i.test(name)) m.type = "Mark scheme";
    else if (/[_ -](pef|er|examiner)/i.test(name)) m.type = "Examiner report";
  }
  if (!m.code && (x = name.match(/^(\d{4})[ _]/))) { m.code = x[1]; m.board = m.board || "cambridge"; }
  if (!m.year && (x = low.match(/\b(20[12]\d)\b/))) m.year = +x[1];
  if (!m.type && /specimen|sams|sample/.test(low)) m.type = /mark ?scheme|[_ -]ms\b/.test(low) ? "Specimen mark scheme" : "Specimen paper";
  if (!m.type && /syllabus|specification/.test(low)) m.type = "Syllabus";
  if (!m.type) m.type = /mark ?scheme/.test(low) ? "Mark scheme" : /question ?paper|past ?paper/.test(low) ? "Question paper" : /examiner/.test(low) ? "Examiner report" : /book|textbook|coursebook|student/.test(low) ? "Book" : "Document";
  if (!m.board) m.board = /cambridge|caie|cie/.test(low) ? "cambridge" : /edexcel|pearson/.test(low) ? "edexcel" : "";
  return m;
}

// Does a file belong to the subject the student picked?
export function matches(meta, rel, { code, subject }) {
  const c = String(code || "").toUpperCase(), fc = String(meta.code || "").toUpperCase();
  if (c && fc) {
    if (c === fc) return true;
    if (/^[WY][A-Z]{2}\d{2}$/.test(c) && /^[WY][A-Z]{2}\d{2}$/.test(fc) && c.slice(1, 3) === fc.slice(1, 3)) return true; // IAL units
  }
  const low = rel.toLowerCase();
  if (c && fc && c !== fc && !/^[WY]/.test(c)) return false;
  if (c && low.includes(c.toLowerCase())) return true;
  const words = tokens(subject).filter((w) => w.length > 3);
  return words.length > 0 && words.every((w) => low.includes(w));
}

export class Library {
  constructor(dir, cacheDir) {
    this.dir = dir; this.cacheDir = cacheDir; this.files = {}; this.chunks = []; this.post = new Map(); this.avg = 1;
    this.status = { scanning: false, done: 0, total: 0, current: "", errors: [] };
    fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(cacheDir, { recursive: true });
    this.build();
  }
  cachePath(rel) { return path.join(this.cacheDir, crypto.createHash("sha1").update(rel).digest("hex") + ".json"); }
  loadCached(rel, st) {
    try { const c = JSON.parse(fs.readFileSync(this.cachePath(rel), "utf8")); if (c.mtime === st.mtimeMs && c.size === st.size) return c; } catch {}
    return null;
  }
  walk(d, out = []) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) this.walk(p, out); else if (EXT.has(path.extname(e.name).toLowerCase())) out.push(p);
    }
    return out;
  }
  async scan() {
    if (this.status.scanning) { this.again = true; return; }
    this.again = false;
    const all = this.walk(this.dir), seen = new Set();
    const todo = [];
    for (const p of all) {
      const rel = path.relative(this.dir, p).split(path.sep).join("/"), st = fs.statSync(p); seen.add(rel);
      const f = this.files[rel];
      if (f && f.mtime === st.mtimeMs && f.size === st.size) continue;
      const c = this.loadCached(rel, st);
      if (c) this.files[rel] = { ...c, meta: describe(rel) }; else todo.push([p, rel, st]);
    }
    if (todo.length < all.length) this.build();
    for (const rel of Object.keys(this.files)) if (!seen.has(rel) && !this.files[rel].url) delete this.files[rel];
    this.status = { scanning: true, done: 0, total: todo.length, current: "", errors: [] };
    for (const [p, rel, st] of todo) {
      this.status.current = rel;
      try {
        let pages;
        if (p.toLowerCase().endsWith(".pdf")) {
          const { text } = await extractText(new Uint8Array(fs.readFileSync(p)), { mergePages: false });
          pages = text.map((t) => t.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim());
        } else pages = [fs.readFileSync(p, "utf8")];
        this.files[rel] = { mtime: st.mtimeMs, size: st.size, meta: describe(rel), pages };
        try { fs.writeFileSync(this.cachePath(rel), JSON.stringify({ mtime: st.mtimeMs, size: st.size, pages })); } catch {}
        if (!pages.join("").trim()) this.status.errors.push(`${rel}: no text found (it may be a scanned image PDF)`);
      } catch (e) {
        this.status.errors.push(`${rel}: ${e.message}`);
        this.files[rel] = { mtime: st.mtimeMs, size: st.size, meta: describe(rel), pages: [], error: e.message };
      }
      this.status.done++;
      if (this.status.done % 100 === 0) this.build(); // make new papers searchable while a big batch is read
    }
    this.status.scanning = false; this.status.current = "";
    this.build();
    if (this.again) this.scan();
  }
  // Online papers: read from the board's website and kept in memory only (no file on disk). url is the official PDF.
  addVirtual(rel, pages, url) {
    this.files[rel] = { mtime: Date.now(), size: 0, meta: describe(rel), pages, url };
    clearTimeout(this.vt); this.vt = setTimeout(() => this.build(), 200);
  }
  dropVirtual(rel) { if (this.files[rel]?.url) { delete this.files[rel]; clearTimeout(this.vt); this.vt = setTimeout(() => this.build(), 200); } }
  // Inverted index: term -> [chunk index, count, chunk index, count, ...]
  build() {
    this.chunks = []; const post = new Map(); let total = 0;
    for (const [rel, f] of Object.entries(this.files)) {
      f.pages.forEach((txt, i) => {
        for (let s = 0; s < txt.length; s += 1400) {
          const start = Math.max(0, s - 150), text = txt.slice(start, s + 1400), tf = new Map();
          for (const w of tokens(text)) tf.set(w, (tf.get(w) || 0) + 1);
          let len = 0; const id = this.chunks.length;
          for (const [w, n] of tf) { len += n; let a = post.get(w); if (!a) post.set(w, (a = [])); a.push(id, n); }
          total += len || 1;
          this.chunks.push({ rel, page: i + 1, start, len: len || 1 });
        }
      });
    }
    this.post = post; this.avg = total / (this.chunks.length || 1);
  }
  list() {
    return Object.entries(this.files).map(([rel, f]) => ({ rel, name: path.basename(rel), online: !!f.url, pages: f.pages.length, chars: f.pages.reduce((a, p) => a + p.length, 0), error: f.error, ...f.meta }));
  }
  // BM25 search. Files for the chosen subject are preferred; other files only fill in when there's nothing better.
  search(query, { code, subject, types, k = 8 } = {}) {
    const q = [...new Set(tokens(query))]; if (!q.length || !this.chunks.length) return [];
    const N = this.chunks.length, score = new Map();
    for (const w of q) {
      const a = this.post.get(w); if (!a) continue;
      const df = a.length / 2, idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      for (let x = 0; x < a.length; x += 2) {
        const c = this.chunks[a[x]], tf = a[x + 1];
        score.set(a[x], (score.get(a[x]) || 0) + idf * (tf * 2.2) / (tf + 1.2 * (0.25 + 0.75 * c.len / this.avg)));
      }
    }
    const out = [], fit = new Map();
    for (const [id, s0] of score) {
      const c = this.chunks[id], f = this.files[c.rel]; if (!f) continue;
      if (types && types.length && !types.includes(f.meta.type)) continue;
      let s = s0;
      if (code || subject) { if (!fit.has(c.rel)) fit.set(c.rel, matches(f.meta, c.rel, { code, subject })); if (fit.get(c.rel)) s *= 2.5; }
      out.push({ s, c });
    }
    out.sort((a, b) => b.s - a.s);
    const picked = [], perFile = new Map();
    for (const { s, c } of out) {
      if ((perFile.get(c.rel) || 0) >= 3) continue;
      perFile.set(c.rel, (perFile.get(c.rel) || 0) + 1);
      const text = this.files[c.rel].pages[c.page - 1].slice(c.start, c.start + 1550);
      picked.push({ rel: c.rel, name: path.basename(c.rel), page: c.page, text, score: +s.toFixed(2), ...this.files[c.rel].meta });
      if (picked.length >= k) break;
    }
    return picked;
  }
  text(rel, max = 60000) {
    const f = this.files[rel]; if (!f) return "";
    let s = ""; for (let i = 0; i < f.pages.length && s.length < max; i++) s += `\n[Page ${i + 1}]\n${f.pages[i]}`;
    return s.slice(0, max);
  }
  // Find the mark scheme that goes with a question paper (Cambridge _qp_ to _ms_, Edexcel que to rms/msc).
  markSchemeFor(rel) {
    const base = path.basename(rel).toLowerCase(), dir = path.dirname(rel);
    // Cambridge: 0620_s24_qp_42 -> 0620_s24_ms_42
    if (base.includes("_qp_")) { const want = base.replace("_qp_", "_ms_"); return Object.keys(this.files).find((r) => path.basename(r).toLowerCase() === want) || null; }
    // Edexcel: 4ch1-1c-que-20240520 -> 4ch1-1c-rms-2024MMDD (the mark scheme is dated later, after the exam)
    const m = base.match(/^(.*?[-_])que[-_](\d{8})/);
    if (m) {
      const date = +m[2]; let best = null, bestGap = Infinity;
      for (const r of Object.keys(this.files)) {
        const b = path.basename(r).toLowerCase(), x = b.match(/^(.*?[-_])(rms|msc|ms)[-_](\d{8})/);
        if (!x || x[1] !== m[1]) continue;
        const gap = +x[3] - date; // YYYYMMDD difference; mark schemes come out within a few months
        if (gap >= 0 && gap < 10000 && gap < bestGap) { best = r; bestGap = gap; }
      }
      if (best) return best;
    }
    // Specimen papers: "... Specimen Paper 1.pdf" -> "... Specimen Paper 1 Mark Scheme.pdf"
    const want = base.replace(/\.pdf$/, " mark scheme.pdf");
    return Object.keys(this.files).find((r) => path.dirname(r) === dir && path.basename(r).toLowerCase() === want) || null;
  }

}
