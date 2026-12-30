// Real past-paper questions by topic. topicindex/<code>.json lists every question in the open papers: which paper and
// page it is on, its marks, the syllabus topics it tests and the words it uses. No question text is stored: the question
// itself is always shown from the board's own PDF. Built with tools/make-topic-index.mjs.
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "topicindex"), cache = new Map();

const STOP = new Set("the a an and or of to in is are was were be been it its this that these those with for on at by from as which what how why when each one two three four five six shows show shown diagram figure answer total marks mark question use used using give given state explain describe calculate suggest find not has have had into than then there their they can may will would should other same following between most only does do did being also some more all any both after before about up down out no your you write space provided turn over complete table below above statement correct row student students value number line different must stages working solutions relying entirely calculator technology acceptable continued leave blank".split(" "));
const stem = (w) => w.replace(/ies$/, "y").replace(/(sses|shes|ches|xes)$/, (m) => m.slice(0, -2)).replace(/([^su])s$/, "$1").replace(/(ation|ating|ated|ates|ate)$/, "at").replace(/(ing|ed)$/, "");
export const words = (t) => (String(t).toLowerCase().replace(/[^a-z0-9\u0370-\u03ff]+/g, " ").match(/[a-z\u0370-\u03ff][a-z0-9]*/g) || []).filter((w) => w.length > 2 && !STOP.has(w)).map(stem).filter((w) => w.length > 2);

// Words students search for that papers print another way.
const ALSO = Object.fromEntries(Object.entries({ standing: ["stationary"], stationary: ["standing"], projectile: ["projected", "projection"], circular: ["circle", "centripetal"], moles: ["mol"], shm: ["harmonic"], emf: ["electromotive"], logs: ["log", "logarithm"], logarithms: ["log"], titrations: ["titre"] }).map(([k, v]) => [words(k)[0], v.map((x) => words(x)[0]).filter(Boolean)]));

// One subject's index: { papers: [file], topics: [name], vocab: [word], q: [[paper, num, page, endPage, marks, mcq, [topics], "word ids"]] }
export function topicIndex(code) {
  const c = String(code).toUpperCase(); if (!/^[A-Z0-9]{4,5}$/.test(c)) return null;
  if (!cache.has(c)) { let d = null; try { d = JSON.parse(fs.readFileSync(path.join(DIR, c + ".json"), "utf8")); d.at = new Map(d.vocab.map((w, i) => [w, i])); } catch {} cache.set(c, d); while (cache.size > 6) cache.delete(cache.keys().next().value); }
  return cache.get(c);
}
const plain = (s) => String(s).toLowerCase().replace(/\(.*?\)/g, " ").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
// Questions for official topic names, or for any words. allow(name) says which papers may be used.
// Each hit is { name, num, page, endPage, marks, mcq, main }: main = the topic is what the question is mostly about.
export function findQuestions(code, { topics = [], q = "", kind = "any", allow = () => true } = {}) {
  const d = topicIndex(code); if (!d) return null;
  const ok = d.papers.map((p) => !!allow(p)), base = d.q.filter((r) => ok[r[0]] && (kind === "any" || (kind === "mcq") === !!r[5]));
  const out = (r, main, s = 0) => ({ name: d.papers[r[0]], num: String(r[1]), page: r[2], endPage: r[3], marks: r[4], mcq: !!r[5], main, s });
  let want = topics.length ? topics : [];
  if (!want.length && q) { const x = plain(q); want = d.topics.filter((t) => t.toLowerCase() === q.trim().toLowerCase()); if (!want.length) want = d.topics.filter((t) => plain(t) === x); }
  if (want.length) {
    const ids = new Set(want.map((t) => d.topics.indexOf(t)).filter((i) => i >= 0));
    return { topics: want, hits: base.filter((r) => r[6].some((t) => ids.has(t))).map((r) => out(r, ids.has(r[6][0]))) };
  }
  const ws = [...new Set(words(q))]; if (!ws.length) return { topics: [], hits: [] };
  const ids = ws.map((w) => [w, ...(ALSO[w] || [])].map((x) => d.at.get(x)).filter((i) => i != null)), has = base.map((r) => new Set(r[7].split(" ").map((x) => parseInt(x, 36))));
  const hit = (h, l) => l.some((i) => h.has(i));
  const idf = ids.map((l) => { const n = has.filter((h) => hit(h, l)).length; return n ? Math.log(1 + base.length / n) : 0; });
  const full = idf.reduce((a, b) => a + b, 0); if (!full) return { topics: [], hits: [] };
  // Questions with every word of the search come first; when there are only a few, those with most of the words follow.
  const scored = base.map((r, k) => [r, ids.reduce((a, l, j) => a + (hit(has[k], l) ? idf[j] : 0), 0), ids.every((l) => hit(has[k], l))]).filter(([, s]) => s > 0), all = scored.filter((x) => x[2]);
  const use = all.length >= 10 ? all : [...all, ...scored.filter((x) => !x[2] && x[1] >= full * 0.6)];
  return { topics: [], hits: use.map(([r, s, every]) => out(r, every, s)) };
}
