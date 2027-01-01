// Builds public/bounds.js: the boards' own published grade boundaries, for the grade estimate on the Dashboard.
// Once a year, after the June results: download the PDFs below, run "pdftotext -layout" on each into one folder, then
//   node tools/make-bounds.mjs FOLDER "June 2026"
// ial.txt and ig.txt: Pearson "grade boundaries" for International A level and International GCSE (overall, not notional).
// c-CODE.txt: the Cambridge "grade threshold table" for that syllabus.
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const [dir, series] = process.argv.slice(2), out = {}, read = (f) => fs.readFileSync(path.join(dir, f), "utf8").split("\n");
if (!dir || !series) { console.error('Usage: node tools/make-bounds.mjs FOLDER "June 2026"'); process.exit(1); }
const mean = (l) => Math.round((l.reduce((a, b) => a + b, 0) / l.length) * 10) / 10;
// Several versions of one paper (time zones, R and A papers) are averaged: a student doesn't know which one they'll sit.
function merge(rows) { const g = {}; for (const k of Object.keys(rows[0].g)) if (rows.every((r) => r.g[k] != null)) g[k] = mean(rows.map((r) => r.g[k])); return { m: rows[0].m, g }; }

// Pearson International A Level: raw marks per unit. The document lists some units more than once.
const IAL = { YPH11: /^WPH1[1-6]$/, YCH11: /^WCH1[1-6]$/, YBI11: /^WBI1[1-6]$/, YMA01: /^(WMA1[1-4]|WME0[1-3]|WST0[1-3]|WDM11)$/ }, seen = {};
for (const l of read("ial.txt")) {
  const m = l.match(/^(W[A-Z]{2}\d{2})\s.*?Raw\s+(\d+)\s+([\d\s]+)$/); if (!m) continue;
  const n = m[3].trim().split(/\s+/).map(Number); n.pop();   // the last number is U, always 0
  const names = n.length === 6 ? ["A*", "A", "B", "C", "D", "E"] : ["A", "B", "C", "D", "E"]; if (n.length !== names.length) throw new Error(l);
  ((seen[m[1]] ||= new Map()).set(n.join(), { m: +m[2], g: Object.fromEntries(names.map((k, i) => [k, n[i]])) }));
}
for (const [code, re] of Object.entries(IAL)) out["edexcel-ial-" + code] = { units: Object.fromEntries(Object.keys(seen).filter((u) => re.test(u)).sort().map((u) => [u, merge([...seen[u].values()])])) };

// Pearson International GCSE: only the subject total has grades. Standard papers and R papers are kept apart.
const ig = read("ig.txt"), IG = { "4PH1": ["1P 2P", "1PR 2PR"], "4CH1": ["1C 2C", "1CR 2CR"], "4BI1": ["1B 2B", "1BR 2BR"], "4MA1": ["1H 2H", "1HR 2HR", "1F 2F", "1FR 2FR"], "4EA1": ["01 02", "01R 02R"], "4IT1": ["01 02", "01R 02"], "4CP0": ["01 02"] };
for (const [code, options] of Object.entries(IG)) {
  const get = (papers) => { for (let i = 0; i < ig.length; i++) { const m = ig[i].match(new RegExp("^" + code + "\\s.*Subject\\s+(\\d+)\\s+([\\d\\s]+)$")); if (!m) continue;
    const p = ig.slice(i + 1, i + 4).map((x) => x.match(/Paper\(s\)\s+(.*)$/)).find(Boolean); if (p?.[1].trim() !== papers) continue;
    const n = m[2].trim().split(/\s+/).map(Number); n.pop(); const names = /F/.test(papers) ? ["5", "4", "3", "2", "1"] : /H/.test(papers) ? ["9", "8", "7", "6", "5", "4", "3"] : ["9", "8", "7", "6", "5", "4", "3", "2", "1"];
    if (n.length !== names.length) throw new Error(ig[i]); return { m: +m[1], g: Object.fromEntries(names.map((k, j) => [k, n[j]])) }; } throw new Error("No row for " + code + " " + papers); };
  const o = (out["edexcel-igcse-" + code] = { std: get(options[0]) }); if (options[1]) o.R = get(options[1]); if (options[2]) { o.stdF = get(options[2]); o.RF = get(options[3]); }
}

// Cambridge: thresholds per component. A* exists only for the whole syllabus, so its distance above A is kept as a share of the marks.
for (const code of ["0580", "0610", "0620", "0625", "0417", "0478", "0500", "0510", "9700", "9701", "9702", "9709"]) {
  const L = read(`c-${code}.txt`), igcse = code[0] === "0", names = igcse ? ["A", "B", "C", "D", "E", "F", "G"] : ["A", "B", "C", "D", "E"], by = {}, star = [];
  for (const l of L) {
    let m = l.match(/^\s*Component\s+(\d)([1-9])\s+(\d+)\s+(.+)$/);
    if (m && m[1] !== "0") { const n = m[4].trim().split(/\s+/); if (n.length === names.length) (by[m[1]] ||= []).push({ m: +m[3], g: Object.fromEntries(names.map((k, i) => [k, /^\d+$/.test(n[i]) ? +n[i] : null]).filter(([, v]) => v != null)) }); }
    m = l.match(/^\s*\d\d(?:, ?\d\d)+\s+(\d+)\s+(\d+)\s+(\d+)\s+[\d\s–]+$/); if (m && l.trim().split(/\s{2,}|\s(?=\d+$)/).length >= names.length + 2) star.push((+m[2] - +m[3]) / +m[1]);
  }
  const units = {}; for (const [p, rows] of Object.entries(by)) { const max = rows.map((r) => r.m).sort((a, b) => rows.filter((r) => r.m === b).length - rows.filter((r) => r.m === a).length)[0]; units["Paper " + p] = merge(rows.filter((r) => r.m === max)); }
  out[`cambridge-${igcse ? "igcse" : "alevel"}-${code}`] = { units, star: Math.round((star.reduce((a, b) => a + b, 0) / star.length) * 1000) / 1000 };
}
const js = `// Official grade boundaries, ${series}: Pearson Edexcel "Grade boundaries" and Cambridge International "Grade threshold tables".
// Made by tools/make-bounds.mjs. m: marks for the paper (or the whole subject), g: lowest mark for each grade, averaged over the
// versions of a paper. star: how far A* is above A, as a share of the marks (Cambridge sets A* only for the whole subject).
window.BOUNDS_SERIES = ${JSON.stringify(series)};
window.BOUNDS = {\n${Object.entries(out).map(([k, v]) => ` ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(",\n")}\n};\n`;
fs.writeFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "bounds.js"), js); console.log(Object.keys(out).length, "subjects");
