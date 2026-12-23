// Study mate AI: downloads official, freely published exam materials into the Library.
// Pearson Edexcel: past papers, mark schemes, examiner reports, specifications and sample assessments.
// Cambridge: whatever its public subject pages offer (usually the latest series, specimen papers and syllabuses).
import fs from "node:fs";
import path from "node:path";

const UA = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) StudyMateAI/1.0" };
const CAM = "https://www.cambridgeinternational.org";
const PEARSON = "https://qualifications.pearson.com";

export const CATALOG = [
  // Cambridge IGCSE
  { id: "cie-0625", board: "Cambridge", level: "IGCSE", name: "Physics", code: "0625", slug: "cambridge-igcse-physics-0625" },
  { id: "cie-0620", board: "Cambridge", level: "IGCSE", name: "Chemistry", code: "0620", slug: "cambridge-igcse-chemistry-0620" },
  { id: "cie-0610", board: "Cambridge", level: "IGCSE", name: "Biology", code: "0610", slug: "cambridge-igcse-biology-0610" },
  { id: "cie-0580", board: "Cambridge", level: "IGCSE", name: "Mathematics", code: "0580", slug: "cambridge-igcse-mathematics-0580" },
  { id: "cie-0500", board: "Cambridge", level: "IGCSE", name: "English as a First Language", code: "0500", slug: "cambridge-igcse-english-first-language-0500" },
  { id: "cie-0510", board: "Cambridge", level: "IGCSE", name: "English as a Second Language", code: "0510", slug: "cambridge-igcse-english-second-language-oral-endorsement-0510" },
  { id: "cie-0417", board: "Cambridge", level: "IGCSE", name: "ICT", code: "0417", slug: "cambridge-igcse-information-and-communication-technology-0417" },
  { id: "cie-0478", board: "Cambridge", level: "IGCSE", name: "Computer Science", code: "0478", slug: "cambridge-igcse-computer-science-0478" },
  // Cambridge AS & A Level
  { id: "cie-9702", board: "Cambridge", level: "AS & A Level", name: "Physics", code: "9702", slug: "cambridge-international-as-and-a-level-physics-9702" },
  { id: "cie-9701", board: "Cambridge", level: "AS & A Level", name: "Chemistry", code: "9701", slug: "cambridge-international-as-and-a-level-chemistry-9701" },
  { id: "cie-9700", board: "Cambridge", level: "AS & A Level", name: "Biology", code: "9700", slug: "cambridge-international-as-and-a-level-biology-9700" },
  { id: "cie-9709", board: "Cambridge", level: "AS & A Level", name: "Mathematics", code: "9709", slug: "cambridge-international-as-and-a-level-mathematics-9709" },
  // Edexcel International GCSE
  { id: "edx-4ph1", board: "Edexcel", level: "International GCSE", name: "Physics", code: "4PH1", specs: ["igcse17-physics"] },
  { id: "edx-4ch1", board: "Edexcel", level: "International GCSE", name: "Chemistry", code: "4CH1", specs: ["igcse17-chemistry"] },
  { id: "edx-4bi1", board: "Edexcel", level: "International GCSE", name: "Biology", code: "4BI1", specs: ["igcse17-biology"] },
  { id: "edx-4ma1", board: "Edexcel", level: "International GCSE", name: "Mathematics A", code: "4MA1", specs: ["igcse16-mathsA"] },
  { id: "edx-4ea1", board: "Edexcel", level: "International GCSE", name: "English Language A", code: "4EA1", specs: ["igcse16-eng-langa"] },
  { id: "edx-4es1", board: "Edexcel", level: "International GCSE", name: "English as a Second Language", code: "4ES1", specs: ["igcse-eng-2nd-2017", "igcse-eng-2nd-2023"] },
  { id: "edx-4it1", board: "Edexcel", level: "International GCSE", name: "ICT", code: "4IT1", specs: ["igcse17-ict"] },
  { id: "edx-4cp0", board: "Edexcel", level: "International GCSE", name: "Computer Science", code: "4CP0", specs: ["igcse17-comp-science"] },
  // Edexcel International A Level
  { id: "edx-yph11", board: "Edexcel", level: "International A Level", name: "Physics", code: "YPH11", specs: ["ial18-physics"] },
  { id: "edx-ych11", board: "Edexcel", level: "International A Level", name: "Chemistry", code: "YCH11", specs: ["ial18-chemistry"] },
  { id: "edx-ybi11", board: "Edexcel", level: "International A Level", name: "Biology", code: "YBI11", specs: ["ial18-biology"] },
  { id: "edx-yma01", board: "Edexcel", level: "International A Level", name: "Mathematics", code: "YMA01", specs: ["ial18-mathematics"] },
];

const folderFor = (s) => path.join(s.board, s.level, `${s.name} ${s.code}`.replace(/[\\/:*?"<>|]/g, ""));
const clean = (s) => s.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url, as = "text") {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(90000), redirect: as === "buf" ? "manual" : "follow" });
      if (r.status >= 300 && r.status < 400) { const e = new Error("not public yet (needs a school login)"); e.locked = true; throw e; }
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return as === "buf" ? Buffer.from(await r.arrayBuffer()) : r.text();
    } catch (e) { if (e.locked || i >= 2) throw e; await sleep(1500 * (i + 1)); }
  }
}

// ---- Cambridge: read the public subject pages ----
const SERIES = { february: "m", march: "m", june: "s", may: "s", november: "w", october: "w" };
const KINDS = [["question paper", "qp"], ["mark scheme", "ms"], ["examiner report", "er"], ["grade threshold", "gt"], ["confidential instructions", "ci"], ["insert", "in"], ["pre-release", "pm"], ["source files", "sf"]];
export function cambridgeName(code, text, href) {
  const t = text.toLowerCase();
  const m = t.match(/(february|march|may|june|october|november)\s+(\d{4})/);
  const kind = KINDS.find(([k]) => t.includes(k));
  const paper = (t.match(/paper\s*(\d+)/) || [])[1];
  if (m && kind) return `${code}_${SERIES[m[1]]}${m[2].slice(2)}_${kind[1]}${paper ? "_" + paper : ""}.pdf`;
  if (/syllabus/.test(t)) return `${code} ${clean(text.replace(/\(.*?\)/g, ""))}.pdf`;
  if (/specimen/.test(t)) return `${code} ${clean(text.replace(/\(.*?\)/g, ""))}.pdf`;
  return `${code} ${clean(text.replace(/\(.*?\)/g, "")) || path.basename(href)}.pdf`.replace(/\.pdf\.pdf$/, ".pdf");
}
export async function cambridgeItems(s, from, to) {
  const out = [];
  for (const page of [`${CAM}/programmes-and-qualifications/${s.slug}/past-papers/`, `${CAM}/programmes-and-qualifications/${s.slug}/`]) {
    let html; try { html = await get(page); } catch { continue; }
    for (const m of html.matchAll(/href="(\/Images\/[^"]+\.pdf)"[^>]*>([\s\S]{0,300}?)<\/a>/g)) {
      const text = m[2].replace(/<[^>]+>|-->|<!--/g, " ").replace(/\s+/g, " ").trim();
      const low = text.toLowerCase();
      if (!/question paper|mark scheme|examiner report|insert|syllabus|specimen|grade threshold|pre-release|confidential/.test(low)) continue;
      const yr = +(low.match(/\b(20\d{2})\b/) || [])[1] || 0;
      if (yr && !/syllabus|specimen/.test(low) && (yr < from || yr > to)) continue;
      out.push({ url: CAM + m[1], file: path.join(folderFor(s), cambridgeName(s.code, text, m[1])) });
    }
  }
  return [...new Map(out.map((x) => [x.file, x])).values()];
}

// ---- Pearson: the same search service the Pearson past-papers page uses ----
let algolia = null;
async function algoliaKeys() {
  if (algolia) return algolia;
  algolia = { app: "L639T95U5A", key: "f79c7a8352e9ffbdaec387bf43612ee6", index: "qualifications-uk_LIVE_master-content" };
  try {
    const html = await get(`${PEARSON}/en/support/support-topics/exams/past-papers.html`);
    const v = (c) => (html.match(new RegExp(`value="([^"]+)" class="${c}"`)) || [])[1];
    algolia = { app: v("algoliaAppId") || algolia.app, key: v("algoliaAPIKey") || algolia.key, index: v("algoliaIndexName") || algolia.index };
  } catch {}
  return algolia;
}
const TYPES = ["Question-paper", "Mark-scheme", "Examiner-report", "Specification", "Sample-assessment-material"];
export async function pearsonItems(s, from, to) {
  const k = await algoliaKeys(), out = [];
  for (const spec of s.specs) {
    const filters = `category:'Pearson-UK:Specification-Code/${spec}' AND (${TYPES.map((t) => `category:'Pearson-UK:Document-Type/${t}'`).join(" OR ")})`;
    for (let page = 0, pages = 1; page < pages; page++) {
      const r = await fetch(`https://${k.app.toLowerCase()}-dsn.algolia.net/1/indexes/${encodeURIComponent(k.index)}/query`, {
        method: "POST", signal: AbortSignal.timeout(60000),
        headers: { "X-Algolia-Application-Id": k.app, "X-Algolia-API-Key": k.key, "Content-Type": "application/json" },
        body: JSON.stringify({ query: "", filters, hitsPerPage: 1000, page, attributesToRetrieve: ["url", "title", "category", "gating"], attributesToHighlight: [] }),
      });
      if (!r.ok) throw new Error(`Pearson search failed (HTTP ${r.status})`);
      const d = await r.json(); pages = d.nbPages || 1;
      for (const h of d.hits) {
        if (h.gating || !/\.pdf$/i.test(h.url || "")) continue;
        const type = (h.category.find((c) => c.startsWith("Pearson-UK:Document-Type/")) || "").split("/").pop();
        const series = h.category.filter((c) => c.startsWith("Pearson-UK:Exam-Series/")).join(" ");
        const yr = Math.max(0, ...[...series.matchAll(/(20\d{2})/g)].map((x) => +x[1]));
        if (/Question|Mark|Examiner/.test(type) && (!yr || yr < from || yr > to)) continue;
        const sub = /Specification|Sample/.test(type) ? "Specification" : String(yr);
        out.push({ url: PEARSON + encodeURI(h.url), file: path.join(folderFor(s), sub, path.basename(h.url)) });
      }
    }
  }
  return [...new Map(out.map((x) => [x.file, x])).values()];
}

export class Downloader {
  constructor(libDir, onFile) { this.dir = libDir; this.onFile = onFile; this.status = { running: false, phase: "", total: 0, done: 0, skipped: 0, failed: 0, current: "", errors: [], finished: null }; }
  async run(ids, from = 2019, to = 2026) {
    if (this.status.running) return;
    const subs = CATALOG.filter((s) => ids.includes(s.id));
    this.stop = false;
    this.status = { running: true, phase: "Finding papers…", total: 0, done: 0, skipped: 0, failed: 0, locked: 0, current: "", errors: [], finished: null };
    let items = [];
    for (const s of subs) {
      this.status.current = `${s.board} ${s.level} ${s.name}`;
      try { items.push(...(s.specs ? await pearsonItems(s, from, to) : await cambridgeItems(s, from, to))); }
      catch (e) { this.status.errors.push(`${s.board} ${s.name}: ${e.message}`); }
    }
    this.status.phase = "Downloading…"; this.status.total = items.length;
    const work = async () => {
      while (items.length && !this.stop) {
        const it = items.shift(), dest = path.join(this.dir, it.file);
        this.status.current = it.file.split(path.sep).join(" / ");
        try {
          if (fs.existsSync(dest) && fs.statSync(dest).size > 0) { this.status.skipped++; }
          else {
            const buf = await get(it.url, "buf");
            if (buf.subarray(0, 4).toString() !== "%PDF") throw new Error("not a PDF (it may need a login)");
            fs.mkdirSync(path.dirname(dest), { recursive: true });
            fs.writeFileSync(dest + ".part", buf); fs.renameSync(dest + ".part", dest);
            this.onFile?.();
            await sleep(250);
          }
        } catch (e) { if (e.locked) { this.status.locked++; this.status.done++; continue; } this.status.failed++; if (this.status.errors.length < 50) this.status.errors.push(`${path.basename(it.file)}: ${e.message}`); }
        this.status.done++;
      }
    };
    await Promise.all([work(), work(), work(), work()]);
    this.status.running = false; this.status.phase = this.stop ? "Stopped" : "Finished"; this.status.current = ""; this.status.finished = Date.now();
  }
}
