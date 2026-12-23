// Real past papers on demand, for the online version (and PCs whose Library is empty).
// Finds a subject's question papers and mark schemes on the boards' own public pages, reads their text in memory,
// and keeps only that text for a while. No PDF is saved, and nothing is passed on except the questions used in a mock.
import path from "node:path";
import { extractText } from "unpdf";
import { CATALOG, cambridgeItems, pearsonItems } from "./downloader.mjs";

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
