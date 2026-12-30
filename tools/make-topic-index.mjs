// Builds topicindex/<code>.json, the list the topic search uses: node tools/make-topic-index.mjs [codes...]
// Reads every open question paper from the boards' own sites (kept in a cache folder, TOPIC_CACHE), splits it into
// questions and works out which official topic each one tests, from the wording of the app's own notes for that topic
// and, for maths, the wording rules below. No AI. Run it again when the boards open new papers.
import fs from "node:fs"; import path from "node:path"; import os from "node:os"; import vm from "node:vm"; import { fileURLToPath } from "node:url";
import { extractText } from "unpdf";
import { CATALOG, cambridgeItems, pearsonItems } from "../downloader.mjs"; import { splitQuestions, isMcq } from "../pastpapers.mjs"; import { describe } from "../library.mjs"; import { words } from "../topicindex.mjs";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), CACHE = process.env.TOPIC_CACHE || path.join(os.tmpdir(), "studymate-papers"), at = (...p) => path.join(ROOT, ...p);
globalThis.window = {}; for (const f of ["papers", "topics"]) vm.runInThisContext(fs.readFileSync(at("public", f + ".js"), "utf8"));
const UA = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) StudyMateAI/1.0" };

// Maths wording that marks a topic. [topic-name test, wording test, weight]
const RULES=[
 [/^Quadratics/, /completing the square|complete the square|discriminant|quadratic|roots of the equation|\ba\s?\(\s?x\s?[+–−-]\s?[bp]\s?\)|real roots|distinct (real )?(roots|points)|\bx2\b.*(inequality|set of values)/i, 12],
 [/^Algebra and functions \(P1\)/, /completing the square|discriminant|quadratic|surd|rationalis|simplif|inequalit|set of values|simultaneous|real roots|transformation|asymptote|\bindices\b|in the form k?\s?\(?a ?\+ ?b/i, 9],
 [/^Algebra and functions \(P2\)/, /factor theorem|remainder|\bis a factor\b|factorise .*completely|divided by/i, 16],
 [/^Algebra and functions \(P3\)/, /modulus|\|\s?\w|\bfg\b|\bgf\b|f ?[–−-] ?1|inverse function|range of|composite|domain|transform/i, 13],
 [/^Algebra and functions \(P4\)/, /partial fraction|values? of the constants? A/i, 14],
 [/^Algebra \(P[23]\)/, /factor theorem|remainder|\bis a factor\b|divided by|partial fraction|modulus|\|\s?\w+|quotient|inequality|polynomial/i, 13],
 [/^Algebra and graphs/, /factoris|expand|simplif|solve|inequalit|nth term|sequence|graph|\by ?=|simultaneous|proportional|equation|f\(x\)/i, 8],
 [/^Functions \(P1\)/, /\bfg\b|\bgf\b|f ?[–−-] ?1|inverse|range of|one-one|transformation|domain|composite/i, 14],
 [/^(Equations, formulae)/, /factoris|expand|simplif|solve|inequalit|simultaneous|subject of|proportional|algebraic working|equation/i, 9],
 [/^Sequences, functions/, /nth term|sequence|arithmetic series|gradient|\bgraph of|f\(x\)|g\(x\)|inverse function|range of|differentiat|turning point|dy ?\/ ?dx|velocity|acceleration|\bline L\b|on the grid, draw/i, 11],
 [/^(Numbers and|Number$)/, /fraction|decimal|per ?cent|%|ratio|standard form|significant figures|prime|\bHCF\b|\bLCM\b|highest common|lowest common|upper bound|lower bound|recurring|compound interest|profit|exchange rate|square root|\bset\b|venn|surd/i, 9],
 [/^Geometry and trigonometry/, /angle|triangle|circle|polygon|cylinder|cone|sphere|prism|area of|volume|perimeter|pythagoras|bearing|parallel|similar|\bsin\b|\bcos\b|\btan\b|tangent|sector|arc|symmetry/i, 9],
 [/^Vectors and transformation/, /vector|translation|reflect|rotat|enlarge|transformation|\bOA\b.*\bOB\b.*in terms of/i, 16],
 [/^Transformations and vectors/, /vector|translation|reflect|rotat|enlarge|transformation/i, 16],
 [/^Statistics and probability|^Statistics$/, /probabil|mean|median|mode\b|frequency|histogram|pie chart|bar chart|scatter|quartile|at random|spinner|dice|pictogram|correlation/i, 13],
 [/^Probability$/, /probabil|at random|spinner|dice|tree diagram|expected number/i, 18],
 [/^Geometry$/, /angle|polygon|symmetry|similar|congruent|circle.*centre|parallel|construct|bearing|net of/i, 9],
 [/^Mensuration$/, /area|volume|perimeter|cylinder|cone|sphere|prism|sector|arc|surface|cuboid|circumference/i, 12],
 [/^Trigonometry$/, /\bsin\b|\bcos\b|\btan\b|sine|cosine|bearing|elevation|right-angled/i, 14],
 [/^Coordinate geometry( |$)/, /straight line|perpendicular bisector|equation of (the )?(line|circle|tangent|normal|l\b)|gradient|midpoint|circle.*(equation|centre)|parametric|cartesian equation|coordinates of [A-Z]/i, 8],
 [/^Coordinate geometry.*\(P1\)|^Coordinate geometry$/, /straight line|perpendicular|parallel to|\bline l|equation of the line|gradient of (the )?line|midpoint/i, 9],
 [/^Coordinate geometry.*\(P2\)/, /circle/i, 14],
 [/^Coordinate geometry.*\(P4\)/, /parametric|cartesian equation/i, 14],
 [/^Circular measure/, /sector|arc|radian/i, 16],
 [/^Trigonometry \(P1\)/, /\bsin|\bcos|\btan|sector|arc length|radian|triangle|angle/i, 11],
 [/^Trigonometry \(P[23]\)/, /\bsin|\bcos|\btan|\bsec|\bcosec|\bcot|θ|R ?(sin|cos)/i, 13],
 [/^Exponentials and log|^Logarithmic/, /\blog|\bln\b|exponential|\be ?[–−-]?\d?\.?\d*[kxt]\b|modelled by the equation|linear relationship|half-life/i, 13],
 [/^(Sequences and series|Series)/, /arithmetic|geometric|sequence|series|binomial expansion|ascending powers|coefficient of x|common (ratio|difference)|sum to infinity|recurrence|u ?n/i, 15],
 [/^Binomial expansion/, /binomial (expansion|series)|ascending powers|expansion/i, 20],
 [/^Differentiation/, /d ?y ?\/? ?d ?x|d\s*\n?\s*d\s*\n?\s*y\s*\n?\s*x|differentiat|stationary|turning point|maximum|minimum|normal to|tangent to|rate of (change|increase|decrease)|increasing|decreasing|f ?[′'](\(|x)|derivative|point of inflection/i, 12],
 [/^Differentiation \(P4\)/, /implicit|related rate|rate (at which|of)|d d y x/i, 6],
 [/^Integration/, /∫|integrat|\bintegral|area of (the )?(finite |shaded )?region|bounded by|trapezium rule|volume (of|generated)|revol|f ?[′']\(x\)|differential equation|shaded region/i, 14],
 [/^Differential equations/, /differential equation|d[xyNVPhtm] ?\/ ?dt|rate of (increase|change|decrease).*proportional/i, 20],
 [/^Numerical/, /iterat|x ?n ?\+ ?1|change of sign|lies between|decimal places.*root|root.*decimal places|trapezium/i, 18],
 [/^Complex/, /complex|argand|\bi2|modulus and argument|loci|locus/i, 22],
 [/^Proof/, /prove|counter ?example|contradiction|show that .* (odd|even|divisible|multiple)|exhaustion/i, 14],
 [/^Vectors \(P[34]\)/, /vector|line l1|lines? l|position vector|scalar product|skew/i, 16],
 [/^Mathematical models in mech/, /state (how|where) you have used|assumption|modelling|limitation of the model/i, 2],
 [/^Vectors in mechanics/, /i and j|\bi ?[+–−-] ?\d*j|unit vectors|position vector|bearing/i, 14],
 [/^Kinematics of a particle moving in a straight line \(M1\)|^Kinematics of motion/, /constant acceleration|decelerat|speed-time|velocity-time|speed–time|vertically (up|down)wards|thrown|projected|displacement|\bv ?=|\bs ?=|velocity at time/i, 11],
 [/^Kinematics.*\(M2\)/, /projectile|projected|at time t|velocity v|acceleration|gravity.*horizontal/i, 11],
 [/^Dynamics of|^Newton/, /pulley|string|tension|friction|resistance|driving force|connected|collide|impulse|momentum|lift|tow|rough|thrust/i, 10],
 [/^Statics of a particle/, /equilibrium|limiting|resultant|on the point of (moving|sliding)|at rest on a (rough )?/i, 12],
 [/^Forces and equilibrium/, /equilibrium|limiting|resultant|on the point of|coplanar|resolv|rough/i, 11],
 [/^Moments/, /\brod\b|\bbeam\b|plank|tilt|pivot|uniform rod|moment/i, 18],
 [/^Momentum/, /momentum|collide|collision|coalesce/i, 20],
 [/^Work and energy|^Energy, work/, /work done|energy|power|\bkW\b|\bwatts?|\bW\b|work-energy/i, 12],
 [/^Collisions/, /collide|collision|restitution|impulse/i, 18],
 [/^Centres? of mass/, /centre of mass|lamina|framework/i, 14],
 [/^Statics of rigid bodies \(M2\)/, /ladder|rod.*(equilibrium|wall|hinge)|limiting equilibrium/i, 16],
 [/^Statics of rigid bodies \(M3\)/, /centre of mass|solid|hemisphere|cone|topple/i, 14],
 [/^Elastic/, /elastic|extension|modulus of elasticity|natural length|\bspring\b/i, 16],
 [/^Motion in a circle/, /circle|circular|angular speed|revolutions|conical|complete circles|vertical circle|banked/i, 15],
 [/^Further dynamics/, /simple harmonic|SHM|gravitation|inversely proportional to the square|amplitude|period of/i, 14],
 [/^Further kinematics/, /(velocity|acceleration).*(function of|when (its )?displacement|x metres)/i, 9],
 [/^Mathematical models in prob/, /statistical model|refine/i, 14],
 [/^Representation/, /histogram|box plot|stem|quartile|outlier|skew|median|coding|standard deviation|cumulative|frequency|interquartile|variance of the/i, 11],
 [/^Probability \(S1\)/, /venn|tree diagram|mutually exclusive|independent|given that .*P\(|P\(A|probability that/i, 9],
 [/^Permutations/, /arrange|different ways|how many|number of ways|selection|committee|chosen from/i, 16],
 [/^Correlation and reg/, /regression|correlation|scatter|\bS ?xy|S ?xx|residual|least squares/i, 18],
 [/^Regression and correlation/, /spearman|rank|correlation|regression|residual/i, 18],
 [/^Discrete random/, /probability distribution|discrete random variable|E\( ?X|Var\( ?X|geometric distribution|binomial|cumulative distribution function/i, 13],
 [/^The [Nn]ormal/, /normal(ly)? (distribut|approx)|standard normal|N\(/i, 17],
 [/^The Binomial and Poisson|^The Poisson/, /poisson|binomial|rate of|on average|Po\(|B\(/i, 13],
 [/^Continuous random/, /probability density|cumulative distribution|f\(x\)|F\(x\)/i, 17],
 [/^Continuous distributions/, /uniform|rectangular|normal approximation|suitable approximation/i, 14],
 [/^Hypothesis/, /hypothes|significance|critical region|type I|test,? (at|whether)|evidence|sampling frame|sampling distribution|statistic\b/i, 15],
 [/^Linear combinations|^Combinations of random/, /independent (normal )?random variables|total (mass|weight|time)|normally distributed.*(and|with).*normally|Var\( ?\d?X ?[–−-]/i, 13],
 [/^Sampling( \(S3\)|$)/, /stratified|random numbers|quota|systematic|sampling frame|simple random/i, 17],
 [/^Sampling and est|^Estimation/, /unbiased|confidence interval|central limit|standard error|random sample/i, 14],
 [/^Goodness/, /chi|χ|expected frequenc|goodness|contingency|association|suitable model|independent of|critical value.*expected/i, 18],
 [/^Algorithms \(D1\)/, /bubble|quick ?sort|bin packing|binary search|flow ?chart|first-fit|first fit|\bbins?\b|algorithm.*(list|output)|ascending order|descending order/i, 20],
 [/^Algorithms on graphs \(/, /kruskal|prim|dijkstra|minimum spanning|shortest path|nearest neighbour|travelling salesman|planar/i, 17],
 [/^Algorithms on graphs II/, /route inspection|chinese postman|inspection|traversed at least once|odd (nodes|vertices|valenc)/i, 26],
 [/^Critical path/, /activit|critical|dummy|early event|gantt|cascade|float|precedence/i, 17],
 [/^Linear prog/, /linear programming|constraint|objective|feasible|maximise|minimise|vertex method|slack/i, 17],
 [/^Matchings?/, /matching|alternating path|bipartite/i, 25],
];

// The app's notes, one text per block, and which blocks belong to which official topic.
const notes = {}, map = {};
for (const f of fs.readdirSync(at("public/notes"))) if (f !== "map.txt") { let id; for (const l of fs.readFileSync(at("public/notes", f), "utf8").split("\n")) { if (l.startsWith("## ")) { const [a, b] = l.slice(3).split(" | "); notes[id = a.trim()] = b + "\n"; } else if (id) notes[id] += l.replace(/\\\w+/g, " ") + "\n"; } }
{ let cur; for (const l of fs.readFileSync(at("public/notes/map.txt"), "utf8").split("\n")) { if (l.startsWith("@@ ")) cur = map[l.slice(3).trim()] = {}; else if (cur && l.includes(" = ")) { const i = l.lastIndexOf(" = "); cur[l.slice(0, i)] = l.slice(i + 3).trim().split(","); } } }
const unitId = (p) => (p.p.match(/\(([A-Z0-9]{5})\)/) || [])[1] || p.p.split(":")[0].replace(/ \(.*/, "").trim();

async function pages(x) {
  const f = path.join(CACHE, x.name + ".json"); if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, "utf8"));
  const r = await fetch(x.url, { headers: UA, redirect: "manual", signal: AbortSignal.timeout(60000) }); if (r.status !== 200) return null;   // locked
  const { text } = await extractText(new Uint8Array(await r.arrayBuffer()), { mergePages: false }), t = text.map((s) => s.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim());
  fs.writeFileSync(f, JSON.stringify(t)); return t;
}
// Every question gets a score for each topic its paper can test: how much more often its words turn up in that topic
// than elsewhere. It starts from the notes and is improved with the questions it is already sure about.
function classify(T, qs, maths) {
  const df = new Map(); for (const q of qs) for (const w of q.w) df.set(w, (df.get(w) || 0) + 1);
  const seed = T.map((t) => { const m = new Map(); for (const w of t.doc) m.set(w, Math.min(4, (m.get(w) || 0) + 1)); return m; }); let cnt = seed;
  if (maths) for (const q of qs) q.rule = T.map((t) => RULES.reduce((a, [n, re, v]) => { if (!n.test(t.n) || !re.test(q.text)) return a; const k = new Set((q.text.match(new RegExp(re.source, "gi")) || []).map((x) => x.toLowerCase())).size; return a + v + Math.min(6, 2 * (k - 1)); }, 0));
  for (let it = 0; it < 5; it++) {
    const tot = cnt.map((m) => [...m.values()].reduce((a, b) => a + b, 0)), bg = new Map(); let B = 0; for (const m of cnt) for (const [w, v] of m) { bg.set(w, (bg.get(w) || 0) + v); B += v; }
    for (const q of qs) {
      const c = []; T.forEach((t, i) => { const own = !t.u || t.u.includes(q.unit); if (!own && !(t.a || []).includes(q.unit)) return;
        let s = own ? 0 : -1; for (const w of q.w) { const b = bg.get(w); if (b) s += Math.log((((cnt[i].get(w) || 0) + 20 * b / B) / (tot[i] + 20)) / (b / B)) * Math.min(1, Math.log(qs.length / (df.get(w) || 1)) / 4); } c.push([s, i]); });
      if (maths) { const top = Math.max(...c.map((x) => x[0])); for (const x of c) x[0] = q.rule[x[1]] + Math.max(-8, (x[0] - top) / 3); }
      q.top = c.sort((a, b) => b[0] - a[0]);
    }
    cnt = seed.map((m) => new Map([...m].map(([w, v]) => [w, v * 2])));
    for (const q of qs) { const [a, b] = q.top; if (!a || (!maths && a[0] < 2) || (maths && !q.rule[a[1]]) || (b && a[0] - b[0] < 1.5)) continue; for (const w of q.w) cnt[a[1]].set(w, (cnt[a[1]].get(w) || 0) + 1); }
  }
  for (const q of qs) q.t = q.top.filter(([s, i], k) => k === 0 || (maths ? q.rule[i] >= 9 && q.top[0][0] - s < 7 : q.marks > 1 && q.top[0][0] - s < 8)).slice(0, 3).map((x) => x[1]);
  // Modelling is asked as one part of a longer mechanics question, so it is never what a question is mostly about: added as an extra topic.
  const model = T.findIndex((t) => /^Mathematical models in mech/.test(t.n));
  if (model >= 0) for (const q of qs) if (q.unit === T[model].u[0] && !q.t.includes(model) && /(state|explain|describe).{0,60}(how|where).{0,40}(used|modell)|(modelling|model).{0,30}assumption|limitation (of|to) the model|refine|make the model more realistic|improve(ment)?.{0,30}model|fact that .{0,60}(light|inextensible|smooth|rod|particle|uniform)|modelled as.{0,80}state/i.test(q.text.replace(/\s+/g, " "))) q.t.push(model);
}
async function build(key) {
  const code = key.split("-").pop(), s = CATALOG.find((x) => x.code === code), S = window.SYLLABUS[key], ps = window.PAPERS[key].filter((p) => p.m); if (!s || !S) return;
  const items = [...new Map((s.slug ? await cambridgeItems(s, 2015, 2030) : await pearsonItems(s, 2015, 2030)).map((x) => [path.basename(x.file), { url: x.url, name: path.basename(x.file) }])).values()].filter((x) => describe(x.name).type === "Question paper" && ps.some((p) => new RegExp(p.m, "i").test(x.name)));
  const qs = []; let i = 0, locked = 0; const failed = [], empty = [];
  await Promise.all(Array.from({ length: 6 }, async () => { while (i < items.length) { const x = items[i++]; let t; try { t = await pages(x); } catch (e) { failed.push(x.name); continue; } if (!t) { locked++; continue; }
    const l = splitQuestions(t); if (!l.length) empty.push(x.name); const unit = unitId(ps.find((p) => new RegExp(p.m, "i").test(x.name))); for (const q of l) qs.push({ ...q, name: x.name, unit, mcq: isMcq({ ...q, name: x.name }), w: [...new Set(words(q.text))] }); } }));
  qs.sort((a, b) => a.name.localeCompare(b.name) || a.num - b.num);
  const T = S.topics.map((t) => ({ ...t, doc: words((t.n + "\n").repeat(3) + (map[key]?.[t.n] || []).map((b) => notes[b] || "").join("\n")) }));
  classify(T, qs, /4MA1|0580|YMA01|9709/.test(code));
  if (process.env.SAMPLE) { let r = 11; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647; for (let k = 0; k < +process.env.SAMPLE; k++) { const q = qs[Math.floor(rnd() * qs.length)]; console.log(`[${q.unit} Q${q.num} ${q.marks}m] => ${q.t.map((j) => T[j].n).join(" + ")}\n   ${q.text.replace(/\s+/g, " ").replace(/In this question you must show.*?acceptable\./, "").slice(0, 260)}`); } }
  // Words are kept only when they can narrow a search: in at least two questions and at most a third of them.
  const df = new Map(); for (const q of qs) for (const w of q.w) df.set(w, (df.get(w) || 0) + 1);
  const vocab = [...df].filter(([w, n]) => n > 1 && n < Math.max(30, qs.length / 3) && w.length < 20).map(([w]) => w).sort(), id = new Map(vocab.map((w, k) => [w, k])), papers = [...new Set(qs.map((q) => q.name))], pi = new Map(papers.map((p, k) => [p, k]));
  fs.mkdirSync(at("topicindex"), { recursive: true });
  fs.writeFileSync(at("topicindex", code.toUpperCase() + ".json"), `{"papers":${JSON.stringify(papers)},\n"topics":${JSON.stringify(T.map((t) => t.n))},\n"vocab":${JSON.stringify(vocab)},\n"q":[\n${qs.map((q) => JSON.stringify([pi.get(q.name), +q.num, q.page, q.endPage, q.marks, q.mcq ? 1 : 0, q.t, q.w.filter((w) => id.has(w)).map((w) => id.get(w)).sort((a, b) => a - b).map((n) => n.toString(36)).join(" ")])).join(",\n")}\n]}\n`);
  const per = T.map((t, k) => [t.n, qs.filter((q) => q.t.includes(k)).length]);
  console.log(`${key}: ${papers.length} papers, ${qs.length} questions, ${locked} locked${failed.length ? ", FAILED " + failed : ""}${empty.length ? ", no questions found in " + empty : ""}\n   ${per.map(([n, c]) => `${n}: ${c}`).join(" | ")}`);
}
fs.mkdirSync(CACHE, { recursive: true });
const pick = process.argv.slice(2); for (const key of Object.keys(window.SYLLABUS)) if (!pick.length || pick.includes(key.split("-").pop())) await build(key);
process.exit();
