// Study mate AI: the app in the browser. Talks only to the local server (server.mjs).
{
// ================= Syllabus data =================
const DATA = {
 cambridge: { name: "Cambridge International", levels: {
  igcse: { name: "IGCSE", subjects: [
   ["Mathematics","0580"],["Additional Mathematics","0606"],["International Mathematics","0607"],["Physics","0625"],["Chemistry","0620"],["Biology","0610"],
   ["Combined Science","0653"],["Co-ordinated Sciences (Double Award)","0654"],["Computer Science","0478"],["ICT","0417"],["Economics","0455"],["Business Studies","0450"],
   ["Accounting","0452"],["English as a First Language","0500"],["English as a Second Language","0510"],["Literature in English","0475"],["Geography","0460"],
   ["History","0470"],["Sociology","0495"],["Global Perspectives","0457"],["Arabic as a First Language","0508"],["French as a Foreign Language","0520"],["Environmental Management","0680"]]},
  alevel: { name: "AS & A Level", subjects: [
   ["Mathematics","9709"],["Further Mathematics","9231"],["Physics","9702"],["Chemistry","9701"],["Biology","9700"],["Computer Science","9618"],
   ["Information Technology","9626"],["Economics","9708"],["Business","9609"],["Accounting","9706"],["Psychology","9990"],["Sociology","9699"],
   ["English Language","9093"],["Literature in English","9695"],["History","9489"],["Geography","9696"],["Law","9084"],["Global Perspectives & Research","9239"],["Arabic","9680"]]}
 }},
 edexcel: { name: "Pearson Edexcel", levels: {
  igcse: { name: "International GCSE", subjects: [
   ["Mathematics A","4MA1"],["Mathematics B","4MB1"],["Further Pure Mathematics","4PM1"],["Physics","4PH1"],["Chemistry","4CH1"],["Biology","4BI1"],
   ["Science (Double Award)","4SD0"],["Computer Science","4CP0"],["ICT","4IT1"],["Economics","4EC1"],["Business","4BS1"],["Accounting","4AC1"],
   ["English Language A","4EA1"],["English Language B","4EB1"],["English as a Second Language","4ES1"],["English Literature","4ET1"],["Geography","4GE1"],["History","4HI1"],["Arabic","4AA1"]]},
  ial: { name: "International A Level (IAL)", subjects: [
   ["Mathematics","YMA01"],["Further Mathematics","YFM01"],["Pure Mathematics","YPM01"],["Physics","YPH11"],["Chemistry","YCH11"],["Biology","YBI11"],
   ["Economics","YEC11"],["Business","YBS11"],["Accounting","YAC11"],["Psychology","YPS11"],["Information Technology","YIT11"],["English Language",""],["English Literature",""],["Geography",""],["History",""]]},
  gce: { name: "A Level (UK GCE)", subjects: [
   ["Mathematics","9MA0"],["Further Mathematics","9FM0"],["Physics","9PH0"],["Chemistry","9CH0"],["Biology A (Salters-Nuffield)","9BN0"],["Biology B","9BI0"],
   ["Economics A","9EC0"],["Business","9BS0"],["Psychology","9PS0"],["Geography","9GE0"],["History","9HI0"],["English Language","9EN0"],["English Literature","9ET0"]]}
 }}
};
const DATA_ALL = JSON.parse(JSON.stringify(DATA));   // the full list, for the owner's plan editor (DATA itself may be narrowed to a student's plan)

const $ = (id) => document.getElementById(id);
// Each student profile has its own saved chats, plans and choices. "main" is the original one, so older data still loads.
const PROFILE = (() => { try { return JSON.parse(localStorage.getItem("sm:profile")) || "main"; } catch { return "main"; } })();
const lkey = (k) => "sm:" + (PROFILE === "main" || k === "settings" || k === "profile" ? "" : "p:" + PROFILE + ":") + k;
const local = { get(k, d) { try { const v = localStorage.getItem(lkey(k)); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(lkey(k), JSON.stringify(v)); } catch {} } };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
const todayStr = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const DAY = 864e5;
const fmtMin = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60 ? (m % 60) + " min" : ""}` : `${m} min`).trim();

// ================= Saved data (kept in the app folder by the server) =================
const saved = { progress: [], deck: [], exams: [], mistakes: [], study: [], badges: [], seen: [], asked: [], splan: [], level: [], lessons: [] };   // seen: past-paper questions given ("key|paper#num"); asked: AI-written ones; level: practice level per subject; lessons: finished lessons
async function loadSaved() {
  for (const k of Object.keys(saved)) {
    try { const v = await (await fetch("/api/data/" + k + "?p=" + PROFILE)).json(); if (Array.isArray(v)) saved[k] = v; } catch {}
  }
}
const saveTimers = {};
function persist(k) { if (k !== "badges" && typeof updatePoints === "function" && booted) setTimeout(updatePoints, 0); clearTimeout(saveTimers[k]); saveTimers[k] = setTimeout(() => fetch("/api/data/" + k + "?p=" + PROFILE, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(saved[k]) }).catch(() => {}), 400); }
function record(topic, score, max, src) {
  topic = canonTopic(ctx().key, topic);
  if (!(max > 0)) return;
  saved.progress.push({ k: ctx().key, t: String(topic || "General").slice(0, 80), s: Math.max(0, Math.min(score, max)), m: max, src, d: Date.now() });
  persist("progress");
}
// extra: what a missed question needs to be answerable: options + correct (multiple choice), or shot (where the real question is, for its picture)
function addCard(front, back, origin = "made", extra = {}) {
  const k = ctx().key;
  if (!String(front || "").trim() || saved.deck.some((c) => c.k === k && c.front === front)) return false;
  saved.deck.push({ id: Math.random().toString(36).slice(2), k, front, back, box: 0, due: Date.now(), origin, ...extra });
  persist("deck"); return true;
}

// ================= Markdown + maths (escape first, then add a small safe set of tags) =================
function tex(src, display) {
  try { return window.katex ? katex.renderToString(src, { displayMode: display, throwOnError: false, trust: false }) : esc(src); } catch { return esc(src); }
}
function inline(s) {
  return s.replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<i>$2</i>").replace(/(^|\W)_([^_]+)_(?=\W|$)/g, "$1<i>$2</i>");
}
function md(src) {
  const keep = [], hold = (h) => "\u0000" + (keep.push(h) - 1) + "\u0000";
  let s = String(src ?? "").replace(/```[\s\S]*?(```|$)/g, (m) => {
    const lang = (m.match(/^```(\w*)/) || [])[1].toLowerCase(), body = m.replace(/^```\w*\n?|```$/g, ""), closed = m.length > 6 && m.endsWith("```");
    if (lang === "graph" || lang === "svg") return hold(closed ? (lang === "graph" ? drawGraph(body) : safeSvg(body)) : '<div class="figure muted"><span class="spin"></span>Drawing…</div>');
    return hold("<pre><code>" + esc(body) + "</code></pre>"); });
  s = s.replace(/\\\[([\s\S]+?)\\\]|\$\$([\s\S]+?)\$\$/g, (m, a, b) => hold(tex(a ?? b, true))).replace(/\\\(([\s\S]+?)\\\)/g, (m, a) => hold(tex(a, false)))
    .replace(/(?<![\\$\w])\$(?=\S)([^$\n]+?)(?<=\S)\$(?![\w$])/g, (m, a) => hold(tex(a, false)));
  const lines = esc(s).split("\n"); let out = "", list = null, para = [], tbl = [];
  const flushP = () => { if (para.length) { out += "<p>" + inline(para.join("<br>")) + "</p>"; para = []; } };
  const flushL = () => { if (list) { out += `</${list}>`; list = null; } };
  const flushT = () => { if (!tbl.length) return; const rows = tbl.filter((r) => !/^\s*\|?\s*:?-{2,}/.test(r)).map((r) => r.trim().replace(/^\||\|$/g, "").split("|"));
    out += '<div style="overflow-x:auto"><table>' + rows.map((r, i) => "<tr>" + r.map((c) => `<${i ? "td" : "th"}>${inline(c.trim())}</${i ? "td" : "th"}>`).join("") + "</tr>").join("") + "</table></div>"; tbl = []; };
  for (const l of lines) {
    let m;
    if (/^\s*\|.*\|\s*$/.test(l)) { flushP(); flushL(); tbl.push(l); continue; } else flushT();
    if ((m = l.match(/^#{1,6}\s+(.*)/))) { flushP(); flushL(); out += "<h3>" + inline(m[1]) + "</h3>"; }
    else if ((m = l.match(/^\s*[-*•]\s+(.*)/))) { flushP(); if (list !== "ul") { flushL(); out += "<ul>"; list = "ul"; } out += "<li>" + inline(m[1]) + "</li>"; }
    else if ((m = l.match(/^\s*\d+[.)]\s+(.*)/))) { flushP(); if (list !== "ol") { flushL(); out += "<ol>"; list = "ol"; } out += "<li>" + inline(m[1]) + "</li>"; }
    else if (!l.trim()) { flushP(); flushL(); }
    else { flushL(); para.push(l); }
  }
  flushP(); flushL(); flushT();
  return out.replace(/\u0000(\d+)\u0000/g, (m, i) => keep[+i]);
}
const mdInline = (s) => md(s).replace(/^<p>|<\/p>$/g, "");

// ================= Subject picker =================
const sel = local.get("sel", { board: "cambridge", level: "igcse", subject: 0, topic: "" });
function fill() { $("board").innerHTML = Object.entries(DATA).map(([k, b]) => `<option value="${k}">${b.name}</option>`).join(""); $("board").value = sel.board; fillLevels(); }
function fillLevels() {
  const lv = DATA[$("board").value].levels;
  $("level").innerHTML = Object.entries(lv).map(([k, l]) => `<option value="${k}">${l.name}</option>`).join("");
  $("level").value = lv[sel.level] ? sel.level : Object.keys(lv)[0]; fillSubjects();
}
function fillSubjects() {
  const subs = DATA[$("board").value].levels[$("level").value].subjects;
  $("subject").innerHTML = subs.map(([n, c], i) => `<option value="${i}">${esc(n)}${c ? " (" + c + ")" : ""}</option>`).join("");
  $("subject").value = subs[sel.subject] ? sel.subject : 0;
}
function ctx() {
  const bk = $("board").value, lk = $("level").value, b = DATA[bk], l = b.levels[lk], [subj, code] = l.subjects[+$("subject").value];
  return { board: b.name, level: l.name, subject: subj, code, topic: $("topic").value.trim(), key: `${bk}-${lk}-${code || subj}`, label: `${b.name.split(" ")[0]} ${l.name.replace(/ \(.*\)/, "")} ${subj}` };
}
const papers = () => (window.PAPERS || {})[ctx().key] || [];
const unitId = (p) => (String(p.p).match(/\(([A-Z]{2,4}\d{2})\)/) || [])[1] || String(p.p).split(":")[0].replace(/\s*\(.*\)/, "").trim();   // e.g. WPH11, Paper 1F, Paper 4
const isEnglish = () => /english|literature|language a|language b/i.test(ctx().subject);
const isCode = () => /computer|ict|information tech/i.test(ctx().subject);
function saveSel() { local.set("sel", { board: $("board").value, level: $("level").value, subject: +$("subject").value, topic: $("topic").value }); }
const settings = Object.assign({ model: "", custom: "", style: "clear and concise, with worked examples" }, local.get("settings", {}));

// A plan with only the AS units (or AS papers): AS grades stop at A, and later units are left out.
const A2_UNIT = /^(W(PH|CH|BI)1[456]|WMA1[34]|Paper [45])$/;
const asOnly = () => { const c = ctx(), u = ((window.MYPLAN || {}).units || {})[c.code]; return !!u?.length && /^International A Level|^A Level|AS & A/.test(c.level) && !u.some((x) => c.code === "9709" ? /^Paper [36]$/.test(x) : A2_UNIT.test(x)); };
function system(extra = "") {
  const c = ctx(), ps = papers();
  return `You are Study mate, a patient, encouraging expert tutor for ${c.board} ${c.level} ${c.subject}${c.code ? ` (syllabus ${c.code})` : ""}.
Teach to this exact, current specification: use its terminology, its command words (state, describe, explain, calculate, evaluate, etc.) and the style of its mark schemes. If something is outside this syllabus, say so briefly and still help.
${ps.length ? `The exam papers are: ${ps.map((p) => `${p.p} (${fmtMin(p.min)}, ${p.marks} marks)`).join("; ")}.\n` : ""}${topicsPrompt()}${asOnly() ? "This student is taking the AS only: keep to the content of the papers listed above, don't bring in later A Level units unless they ask, and use AS grades, A to E (there is no A* at AS).\n" : ""}${c.topic ? `The student is currently studying: ${c.topic}.\n` : ""}Explain things in a way that is ${settings.style}.
Format: short paragraphs, numbered steps for working, bold for key terms. Use Markdown tables only when comparing things. When useful, end with one line starting "Exam tip:".
Write all maths, chemical equations and units in LaTeX between \\( and \\) inline, or \\[ and \\] for display. Never use $ signs for maths (they mean money).
If you are not sure about a syllabus detail, such as whether a topic is on the current specification, say so instead of guessing.
${FIGURES}${extra ? "\n" + extra : ""}${extra.includes("strict senior examiner") ? "" : studentMemory()}`;
}
// What the tutor remembers about this student in this subject, added to every tutoring request (never to marking, which stays blind).
function studentMemory() {
  try {
    const k = ctx().key, rs = (saved.progress || []).filter((r) => r.k === k && r.src !== "cards" && !/^MOCK:/.test(r.t)), by = {};
    for (const r of rs.slice(-400)) { const t = (by[canonTopic(k, r.t)] ||= { s: 0, m: 0, n: 0 }); t.s += r.s; t.m += r.m; t.n++; }
    const tops = Object.entries(by).filter(([, v]) => v.m && v.n >= 2).map(([t, v]) => [t, Math.round((v.s / v.m) * 100), v.n]);
    const weak = tops.filter((t) => t[1] < 70).sort((a, b) => a[1] - b[1]).slice(0, 5), strong = tops.filter((t) => t[1] >= 85).sort((a, b) => b[2] - a[2]).slice(0, 3);
    const mis = (saved.mistakes || []).filter((m) => m.k === k && !m.fixed).slice(-5);
    const mock = (saved.progress || []).filter((r) => r.k === k && /^MOCK:/.test(r.t)).sort((a, b) => b.d - a.d)[0];
    if (!weak.length && !mis.length && !mock && !strong.length) return "";
    return `\n\nWhat you know about this student (from their own marked work in this app; use it quietly to tailor help, link explanations to their weak spots and warn about mistakes they have made before; don't list it back unless asked):
${weak.length ? `- Weakest topics: ${weak.map(([t, p, n]) => `${t} (${p}% from ${n} answers)`).join("; ")}\n` : ""}${strong.length ? `- Strong topics: ${strong.map(([t, p]) => `${t} (${p}%)`).join("; ")}\n` : ""}${mis.length ? `- Recent mistakes not yet fixed: ${mis.map((m) => `${m.topic}: ${String(m.explanation || m.question).replace(/\s+/g, " ").slice(0, 120)}`).join(" | ")}\n` : ""}${mock ? `- Latest mock: ${mock.s}/${mock.m} (${Math.round((mock.s / mock.m) * 100)}%)${mock.g ? `, estimated grade ${mock.g}` : ""}.\n` : ""}- Their goal is the top grade (${goalGrade()}).`;
  } catch { return ""; }
}
const EXAMINER = `You are now a strict senior examiner for this board. Mark exactly as the board's mark schemes do, with no benefit of the doubt:
- Award a mark only when its marking point is clearly and correctly present in the student's answer. Vague, incomplete, implied or "nearly there" answers score 0 for that point. Never round up.
- Follow the scheme's accept / reject / ignore notes. Accept an alternative only if it is clearly equivalent and correct.
- Contradictions cancel: a right point next to a wrong one scores 0. Where the question asks for a number of points ("give two"), mark only that many, in order.
- Require the precise terminology the scheme requires (e.g. "particles", "mitochondria", "enzyme denatured"), correct units, and the significant figures or form the question asks for.
- Maths and calculations: method (M) marks only for a correct method actually shown; accuracy (A) marks depend on the M marks; independent (B) marks as stated; follow-through only where the scheme allows it. A bare correct answer gets full marks only if the scheme allows it.
- For extended or levels-based answers, place the answer in a level by the scheme's descriptors, then decide the mark within it. Be strict about the top level.
- Never give more than the marks available.
For every mark lost, name the exact marking point that was missing and why.
- Give credit for every marking point earned, even in an unfinished answer.
- End with ONE clear fix: quote the student's own words in quotation marks and say exactly what would have earned the next mark.
If an official mark scheme is provided, use it word for word and say so. If none is provided, say clearly "No official mark scheme was available, so this was marked against the board's usual marking standards."`;

// ================= API helpers =================
function libReq(query, types, more = {}) { const c = ctx(); return { query: (query + " " + c.topic).trim(), code: c.code, subject: c.subject, types, ...more }; }
async function streamChat({ system, messages, effort = "medium", onText, library, onSources, fromFile, work }) {
  const res = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ system, messages, effort, model: useModel(), library, fromFile, work }) });
  if (!res.ok) { let e = "Request failed."; try { e = (await res.json()).error; } catch {} throw new Error(e); }
  try { const h = res.headers.get("X-Sources"); if (h) onSources?.(JSON.parse(decodeURIComponent(h))); } catch {}
  const rd = res.body.getReader(), dec = new TextDecoder(); let text = "";
  for (;;) { const { done, value } = await rd.read(); if (done) break; text += dec.decode(value, { stream: true }); onText?.(text); }
  return text;
}
async function getJSON({ system, prompt, schema, effort = "medium", library, fromFile, files, images, model, msq, partial, work }) {
  const content = images && images.length ? [...imgBlocks(images), { type: "text", text: prompt }] : prompt;
  const res = await fetch("/api/json", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ system, schema, effort, model: model || useModel(), library, fromFile, files, msq, partial, work, messages: [{ role: "user", content }] }) });
  const j = await res.json().catch(() => ({ error: "Bad response from the app." }));
  if (!res.ok) throw new Error(j.error); if (j.w) (j.data.questions || []).forEach((q, i) => { q.w = j.w; q.wi = i; });   // lets the server count each quiz question once
  return j.data;
}
// ---- No repeated AI-written questions: every question a student is given is remembered (on their account).
// The model is told about recent ones, and anything still too close to an old one (even with only the numbers changed) is replaced.
const qWords = (t) => String(t || "").toLowerCase().replace(/\\[a-z]+/g, " ").replace(/\d+([.,]\d+)?/g, "#").replace(/[^a-z# ]+/g, " ").split(/\s+/).filter((w) => w.length > 2 || w === "#");
function qSimilar(a, b) {
  const A = new Set(qWords(a)), B = new Set(qWords(b)); if (A.size < 5 || B.size < 5) return [...A].join(" ") === [...B].join(" ");
  let both = 0; for (const w of A) if (B.has(w)) both++; return both / (A.size + B.size - both) >= (Math.min(A.size, B.size) < 10 ? 0.85 : 0.6);
}
const askedFor = () => saved.asked.filter((x) => x.k === ctx().key);
function rememberAsked(qs) { const k = ctx().key; for (const q of qs) saved.asked.push({ k, q: String(q.question || "").slice(0, 400), d: Date.now() }); if (saved.asked.length > 1500) saved.asked.splice(0, saved.asked.length - 1500); persist("asked"); }
async function getQuestions(opts) {
  const old = askedFor().map((x) => x.q), recent = old.slice(-40);
  const avoid = recent.length ? `\n\nThe student has already been given these questions. Do NOT repeat any of them or write the same question with different numbers or names; test different ideas or use new contexts:\n${recent.map((q) => "- " + q.replace(/\s+/g, " ").slice(0, 160)).join("\n")}` : "";
  const d = await getJSON({ ...opts, prompt: opts.prompt + avoid });
  const qs = d.questions || [], bad = [];
  qs.forEach((q, i) => { if (old.some((o) => qSimilar(o, q.question)) || qs.slice(0, i).some((p) => qSimilar(p.question, q.question))) bad.push(i); });
  if (bad.length) {   // one extra request at most, for just the repeated ones
    try {
      const r = await getJSON({ ...opts, prompt: opts.prompt + avoid + `\n\nAlso avoid these:\n${qs.map((q) => "- " + String(q.question).replace(/\s+/g, " ").slice(0, 160)).join("\n")}\n\nNOW write exactly ${bad.length} replacement question${bad.length > 1 ? "s" : ""}, each completely different from all of the above, matching in order: ${bad.map((i) => `${qs[i].number ? "number " + qs[i].number + ", " : ""}${qs[i].kind}, ${qs[i].marks} mark${qs[i].marks > 1 ? "s" : ""}`).join("; ")}.` });
      (r.questions || []).slice(0, bad.length).forEach((nq, j) => { if (!old.some((o) => qSimilar(o, nq.question))) qs[bad[j]] = { ...nq, number: qs[bad[j]].number ?? nq.number }; });
    } catch {}
  }
  d.questions = qs.filter((q, i) => !bad.includes(i) || !old.some((o) => qSimilar(o, q.question)) || qs.length <= 1);
  rememberAsked(d.questions); return d;
}
function readImages(files) {
  return Promise.all([...files].slice(0, 12).map((f) => new Promise((ok) => {
    const r = new FileReader(); r.onload = () => { const url = r.result; ok({ url, media_type: f.type, data: url.split(",")[1] }); }; r.readAsDataURL(f);
  })));
}
const imgBlocks = (imgs) => imgs.map((i) => ({ type: "image", source: { type: "base64", media_type: i.media_type, data: i.data } }));
const btnHTML = new WeakMap();
function busy(btn, on, label) {
  btn.disabled = on;
  if (on) { if (!btnHTML.has(btn)) btnHTML.set(btn, btn.innerHTML); btn.innerHTML = btn.classList.contains("sendbtn") ? '<span class="spin" style="margin:0"></span>' : `<span class="spin"></span>${label || "Working…"}`; }
  else if (btnHTML.has(btn)) { btn.innerHTML = btnHTML.get(btn); btnHTML.delete(btn); }
}
function thumbs(box, imgs) {
  const draw = () => { box.innerHTML = imgs.map((i, n) => `<span><img src="${i.url}" alt="Photo ${n + 1}"><button type="button" data-n="${n}" aria-label="Remove photo">×</button></span>`).join("");
    box.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => { imgs.splice(+b.dataset.n, 1); draw(); }));
    box.querySelectorAll("img").forEach((el, n) => { const p = imgs[n]?.pen; if (!p) return; el.style.cursor = "pointer"; el.title = "Open and change what you wrote"; el.addEventListener("click", () => openPen({ strokes: p.strokes, h: p.h, w: p.w, done: (im) => { imgs[n] = im; draw(); } })); }); };
  draw();
}
const fileURL = (rel, page) => "/file/" + rel.split("/").map(encodeURIComponent).join("/") + (page ? "#page=" + page : "");
function srcHTML(src) {
  if (!src || !src.length) return "";
  const seen = new Set(), items = src.filter((x) => { const k = x.rel + x.page; if (seen.has(k)) return false; seen.add(k); return true; });
  return `<div class="src">From your Library: ${items.map((x) => `<a href="${fileURL(x.rel, x.page)}" target="_blank" rel="noopener">${esc(x.name)} p.${x.page}</a>`).join(" · ")}</div>`;
}
const scoreOf = (t) => { const m = String(t).match(/Score:\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+)/i); return m ? [+m[1], +m[2]] : null; };
const topicOf = (t) => (String(t).match(/^\s*Topic:\s*(.+)$/im) || [])[1]?.trim();

// ================= Tabs =================
const TABS = [["users", "Users"], ["home", "Dashboard"], ["subjects", "My subjects"], ["pp", "Practice"], ["script", "Script checker"], ["room", "Practice room"], ["ask", "Ask"], ["gen", "AI chat"], ["rev", "Revision notes"], ["lessons", "Lessons"], ["notes", "Notes maker"], ["quiz", "Quiz me"], ["mock", "Mock exam"], ["topic", "By topic"], ["mark", "Mark my work"], ["mist", "Mistakes"], ["cards", "Flashcards"],
  ["sheets", "Formula sheets"], ["cmd", "Command words"], ["prac", "Practical skills"], ["essay", "Essay coach"], ["code", "Coding"],
  ["pattern", "Topic patterns"], ["night", "Exam night"], ["plan", "Plan & countdown"], ["progress", "Progress"], ["review", "Review"], ["lib", "Library"]];
const ICONS = { users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 14.8c1.7.8 2.8 2.5 3 5.2"/>',
  subjects: '<path d="M4 5a2 2 0 0 1 2-2h5v17H6a2 2 0 0 0-2 2zM20 5a2 2 0 0 0-2-2h-5v17h5a2 2 0 0 1 2 2z"/>',
  home: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  pp: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m14 6 4 4"/>',
  script: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M8 12h8"/>',
  room: '<rect x="3" y="4" width="8" height="16" rx="1.5"/><rect x="13" y="4" width="8" height="16" rx="1.5"/>',
  ask: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>',
  gen: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 16v4M17 18h4"/>',
  rev: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19a2 2 0 0 0 2 2h13v-2M8 8h7M8 12h5"/>',
  lessons: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="m10.5 8 4 2.5-4 2.5zM8 21h8"/>',
  notes: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  quiz: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="m8 12 3 3 5-6"/>',
  mock: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9 2h6"/>',
  topic: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
  mark: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 15l2 2 4-4"/>',
  mist: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.01"/>',
  cards: '<rect x="3" y="7" width="14" height="14" rx="2"/><path d="M7 3h12a2 2 0 0 1 2 2v12"/>',
  sheets: '<path d="M18 5H6l6 7-6 7h12"/>',
  cmd: '<path d="M7 8h10M7 12h7M7 16h4"/><rect x="3" y="3" width="18" height="18" rx="4"/>',
  prac: '<path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-9V3"/><path d="M7.5 15h9"/>',
  essay: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  code: '<path d="m8 8-4 4 4 4M16 8l4 4-4 4M14 5l-4 14"/>',
  pattern: '<path d="M3 20h18M6 16v-5M11 16V6M16 16v-8"/>',
  night: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  plan: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  progress: '<path d="m3 17 6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  review: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4M8 15l2.5 2.5L16 13"/>',
  lib: '<path d="M4 4h6a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H4z"/><path d="M20 4h-6a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h7z"/>',
};
const GROUPS = [["", ["home", "ask", "gen"]], ["Study", ["rev", "lessons", "pp", "mock", "cards", "script", "mark", "quiz", "mist"]], ["Subjects", ["subjects", "progress", "review", "plan", "room", "lib"]],
  ["More tools", ["notes", "sheets", "cmd", "prac", "essay", "code", "topic", "pattern", "night"]], ["Owner", ["users"]]];
const tabName = (k) => (k === "ask" ? "AI tutor" : TABS.find((t) => t[0] === k)[1]);
$("tabs").innerHTML = GROUPS.map(([g, ks]) => `<div class="navgroup">${g ? `<span>${g}</span>` : ""}${ks.map((k) => `<button role="tab" type="button" data-k="${k}" aria-selected="false"><svg class="ico" viewBox="0 0 24 24">${ICONS[k]}</svg>${tabName(k)}</button>`).join("")}</div>`).join("");
$("tabSel").innerHTML = TABS.map(([k, n]) => `<option value="${k}">${n}</option>`).join("");
$("tabSel").addEventListener("change", () => show($("tabSel").value));
const onShow = {};
function show(k) {
  if (!TABS.some((t) => t[0] === k) || document.querySelector(`#tabs [data-k="${k}"]`)?.hidden) k = "home";
  document.querySelectorAll("#tabs button").forEach((b) => b.setAttribute("aria-selected", b.dataset.k === k));
  document.querySelectorAll(".pane").forEach((p) => p.classList.toggle("on", p.id === "p-" + k));
  $("tabSel").value = k; local.set("tab", k); onShow[k]?.();
}
$("tabs").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { show(b.dataset.k); closeSide(); } });
// Sidebar on phones
function closeSide() { $("side").classList.remove("open"); $("scrim").classList.remove("show"); }
$("menuBtn").addEventListener("click", () => { $("side").classList.add("open"); $("scrim").classList.add("show"); });
$("scrim").addEventListener("click", closeSide); $("sideClose").addEventListener("click", closeSide);
// Subject picker (top left)
function subjLabelUpdate() { const c = ctx(); const n = c.code ? ` (${c.code})` : ""; $("subjLabel").innerHTML = `<span class="wideonly">${esc(c.label + n)}</span><span class="phoneonly">${esc(c.subject + n)}</span>`; }
$("subjBtn").addEventListener("click", (e) => { e.stopPropagation(); const p = $("subjPop"); p.hidden = !p.hidden; $("subjBtn").setAttribute("aria-expanded", !p.hidden); });
$("subjDone").addEventListener("click", () => { $("subjPop").hidden = true; $("subjBtn").setAttribute("aria-expanded", "false"); });
document.addEventListener("click", (e) => { if (!$("subjPop").hidden && !e.target.closest(".subjwrap")) $("subjDone").click(); });

// ================= Ask (normal, hints first, explain it back) =================
let chat = [], askImgs = [], askDocs = [];
const MODES = {
  normal: { note: "", extra: "", starters: ["Explain this topic from scratch", "Give me a past-paper style question on this", "What are the most common mistakes students make here?", "Summarise this topic in 10 key points", "What does the examiner want for a 6-mark 'explain' question?"] },
  hints: { note: "You get one hint or next step at a time. Ask for the full solution whenever you want it.",
    extra: "HINT MODE: Do not give the full solution. Give only the next hint or step (a nudge, a question back, or the first line of working), then ask the student to try. Only give the complete worked solution if the student explicitly asks for it or has tried three times.",
    starters: ["Help me with this question step by step", "I'm stuck on the first step", "Check my next step"] },
  explain: { note: "Name a concept and explain it in your own words. The tutor checks it against what the mark scheme needs and finds the gaps.",
    extra: "EXPLAIN-IT-BACK MODE: The student will explain a concept in their own words. If they only name a concept, ask them to explain it first and do not explain it yourself. When they explain: list what they got right, then the gaps and misconceptions compared with what the syllabus and mark schemes require, then a model explanation. End with two lines exactly: \"Score: X/10\" and \"Topic: <syllabus topic>\", then ask one follow-up question on the biggest gap.",
    starters: ["Test me on a concept from this topic", "I'll explain how this works…"] },
};
function renderMode() {
  const m = MODES[$("askMode").value]; $("modeNote").textContent = m.note;
  $("starters").innerHTML = m.starters.map((s) => `<button type="button">${esc(s)}</button>`).join("");
}
$("askMode").addEventListener("change", () => { local.set("askMode", $("askMode").value); renderMode(); });
$("starters").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; const t = ctx().topic;
  $("askIn").value = b.textContent + (t ? ` (topic: ${t})` : ""); $("askIn").focus(); });
// Every visit starts with a fresh chat. Earlier chats are kept per subject (the last 50) and can be reopened.
let chatId = null;
const chatHistory = () => {
  const k = ctx().key, old = local.get("chat:" + k, null);
  if (old?.length) { const h = local.get("chats:" + k, []); h.unshift({ id: rid(), d: Date.now(), msgs: old }); local.set("chats:" + k, h.slice(0, KEEP)); local.set("chat:" + k, null); }
  return local.get("chats:" + k, []);
};
function loadChat() { chat = []; chatId = null; $("chatList").hidden = true; renderChat(); renderChatCount(); }
function renderChatCount() {
  const h = chatHistory();
  $("sideChats").innerHTML = h.length ? h.slice(0, KEEP).map((c) => { const first = c.msgs.find((m) => m.role === "user"); return `<button type="button" class="chatitem${c.id === chatId ? " on" : ""}" data-chat="${c.id}" title="${esc(new Date(c.d).toLocaleString())}">${esc((first?.text || "Chat").slice(0, 60))}</button>`; }).join("")
    : '<span class="muted">Your chats for this subject appear here.</span>';
}
$("sideChats").addEventListener("click", (e) => {
  const b = e.target.closest("[data-chat]"); if (!b) return;
  const c = chatHistory().find((x) => x.id === b.dataset.chat); if (!c) return;
  chat = c.msgs; chatId = c.id; show("ask"); renderChat(); renderChatCount(); closeSide();
  setTimeout(() => $("log").lastElementChild?.scrollIntoView({ block: "nearest" }), 30);
});
// Files are kept in full only while the page is open; saved chats keep just their names (so the browser's storage doesn't fill up).
function saveChat() {
  if (!chat.length) return;
  const h = chatHistory(), msgs = chat.slice(-40).map((m) => ({ role: m.role, text: m.text, imgs: m.imgs ? (m.imgs.length ?? m.imgs) : 0, src: m.src, docs: m.docs?.map((d) => d.name || d) }));
  chatId ||= rid(); const i = h.findIndex((c) => c.id === chatId), entry = { id: chatId, d: Date.now(), msgs };
  if (i >= 0) h.splice(i, 1); h.unshift(entry); local.set("chats:" + ctx().key, h.slice(0, KEEP)); renderChatCount(); syncSoon();
}
$("askHist").addEventListener("click", () => {
  const box = $("chatList"); if (!box.hidden) { box.hidden = true; return; }
  const h = chatHistory();
  box.innerHTML = h.map((c) => { const first = c.msgs.find((m) => m.role === "user"); return `<div class="file"><div><b>${esc((first?.text || "Chat").slice(0, 90))}</b><span class="muted">${new Date(c.d).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })} · ${c.msgs.length} messages</span></div><div class="row"><button type="button" class="ghost small" data-copen="${c.id}">Open</button><button type="button" class="ghost small" data-cdel="${c.id}">Delete</button></div></div>`; }).join("");
  box.hidden = false;
});
$("chatList").addEventListener("click", (e) => {
  const o = e.target.closest("[data-copen]"), d = e.target.closest("[data-cdel]");
  if (o) { const c = chatHistory().find((x) => x.id === o.dataset.copen); chat = c.msgs; chatId = c.id; $("chatList").hidden = true; renderChat(); $("log").lastElementChild?.scrollIntoView({ block: "nearest" }); }
  if (d) { local.set("chats:" + ctx().key, chatHistory().filter((x) => x.id !== d.dataset.cdel)); forgetItem("chats", d.dataset.cdel); if (chatId === d.dataset.cdel) chatId = null; d.closest(".file").remove(); renderChatCount(); }
});
const docChip = (d) => `<span class="file">📄 ${esc(d.name || d)}</span>`;
function renderChat() {
  $("hero").hidden = chat.length > 0; $("heroSub").textContent = `${ctx().label}. Ask anything, or add a photo or a PDF.`;
  $("log").innerHTML = chat.map((m, i) => m.role === "user"
    ? `<div class="msg me">${(m.docs || []).map(docChip).join("")}${Array.isArray(m.imgs) ? m.imgs.map((i) => `<img src="${i.url}" alt="Your photo">`).join("") : m.imgs ? `<span style="opacity:.8">[${m.imgs} photo]</span><br>` : ""}${esc(m.text).replace(/\n/g, "<br>")}</div>`
    : `<div class="msg ai md" data-i="${i}">${md(m.text)}${m.text ? calcNote(m.text + "\n") : ""}${srcHTML(m.src)}${m.text && !m.text.startsWith("⚠️") ? `<div class="acts noprint">${speakBtn()}<button type="button" class="ghost small dcq">Double-check</button></div>` : ""}${m.dc ? `<div class="fb md">${md(m.dc)}</div>` : ""}</div>`).join("");
}
async function ask() {
  if (askDocs.some((d) => d.loading)) { $("askDocs").insertAdjacentHTML("beforeend", '<span class="muted">Wait for the file to finish reading…</span>'); return; }
  const text = $("askIn").value.trim(); if (!text && !askImgs.length && !askDocs.length) return;
  const imgs = askImgs.splice(0), docs = askDocs.splice(0); thumbs($("askThumbs"), askImgs); renderDocs(); $("askIn").value = ""; grow();
  chat.push({ role: "user", text: text || (docs.length ? "Please help me with this file." : "Please help me with this question."), imgs, docs }, { role: "assistant", text: "" });
  renderChat(); const out = $("log").lastElementChild; out.innerHTML = '<span class="spin"></span>Thinking…'; out.scrollIntoView({ block: "nearest" });
  busy($("askSend"), true, "…");
  const mode = $("askMode").value;
  const messages = chat.slice(0, -1).map((m) => {
    const docs = (m.docs || []).filter((d) => typeof d === "object");
    const pics = [...(Array.isArray(m.imgs) ? m.imgs : []), ...docs.flatMap((d) => d.imgs || [])];
    const docText = docs.map((d) => d.text ? `<document name="${d.name}" pages="${d.pages}">\n${d.text}\n</document>\n\n` : d.imgs?.length ? `(The file "${d.name}" is a scan: its pages are the attached pictures, in order.)\n\n` : "").join("")
      + (m.docs || []).filter((d) => typeof d === "string").map((n) => `(Earlier I shared the file "${n}", which is no longer attached.)\n\n`).join("");
    const t = docText + m.text;
    return { role: m.role, content: pics.length ? [...imgBlocks(pics), { type: "text", text: t }] : t };
  });
  try {
    let src = [];
    const reply = await streamChat({ system: system(MODES[mode].extra), messages,
      library: $("useLib").checked ? libReq(chat.slice(-4).filter((m) => m.role === "user").map((m) => m.text).join(" "), null, { tips: true }) : null,
      onSources: (s) => { src = s; }, onText: (t) => { out.innerHTML = md(t); } });
    chat[chat.length - 1].text = reply || "(No answer came back. Try again.)"; chat[chat.length - 1].src = src;
    if (mode === "explain") { const sc = scoreOf(reply); if (sc) record(topicOf(reply) || ctx().topic, sc[0], sc[1], "explain"); }
    if (settings.autoSpeak) speak(reply);
    if (settings.doubleCheck && /\\\(|\\\[|\d\s*[=×÷]/.test(reply)) setTimeout(() => $("log").querySelector(`[data-i="${chat.length - 1}"] .dcq`)?.click(), 50);
  } catch (e) { chat[chat.length - 1].text = "⚠️ " + e.message; }
  renderChat(); saveChat(); busy($("askSend"), false); $("log").lastElementChild?.scrollIntoView({ block: "nearest" });
}
$("askSend").addEventListener("click", ask);
$("log").addEventListener("click", async (e) => {
  const sp = e.target.closest(".spk"); if (sp) { toggleSpeak(sp.closest(".msg"), sp); return; }
  const b = e.target.closest(".dcq"); if (!b) return;
  const i = +b.closest(".msg").dataset.i, m = chat[i], qn = chat.slice(0, i).reverse().find((x) => x.role === "user");
  busy(b, true, "Checking…");
  try { m.dc = await secondOpinion(qn?.text || "", m.text, Array.isArray(qn?.imgs) ? qn.imgs : []); } catch (err) { m.dc = "⚠️ " + err.message; }
  renderChat(); saveChat();
});

// ---- Upload files (PDF or text) into the chat ----
let pdfjs = null;
// Some papers hold scanned pictures in formats that need an extra decoder, loaded only when one turns up; without it they're left out of the page.
globalThis[Symbol.for("unpdf.loadImageDecoder")] ||= async (name) => (await import("/vendor/pdfjs-decoders.mjs")).loadDecoder(name);
const loadPdfjs = async () => { if (!pdfjs) { await import("/older.js"); pdfjs = await import("/vendor/pdfjs.mjs"); } return pdfjs; };
// Past-paper questions are shown as pictures cut from the original paper, so powers, fractions, roots, symbols,
// diagrams and tables look exactly as printed. The text copy is only a fallback.
const ppDocs = new Map(), shotCache = new Map();
async function questionShots(q, keepSpace = false) {
  const key = q.rel + "#" + q.num + "#" + q.page + (keepSpace ? "#print" : "");
  if (shotCache.has(key)) return shotCache.get(key);
  const job = (async () => {
    const lib = await loadPdfjs();
    if (!ppDocs.has(q.rel)) ppDocs.set(q.rel, (async () => {
      const r = await fetch("/api/pp/pdf?rel=" + encodeURIComponent(q.rel)); if (!r.ok) throw new Error("paper " + r.status);
      return lib.getDocument({ data: new Uint8Array(await r.arrayBuffer()), isEvalSupported: false, useSystemFonts: false, standardFontDataUrl: "/vendor/standard_fonts/" }).promise;
    })().catch((e) => { ppDocs.delete(q.rel); throw e; }));
    const doc = await ppDocs.get(q.rel), out = [], last = Math.min(doc.numPages, Math.max(q.page, q.endPage || q.page, q.page));
    const totalRe = new RegExp("Total for Question\\s*" + q.num + "\\b|\\[Total:\\s*\\d+\\]", "i"), prevRe = new RegExp("Total for Question\\s*" + (+q.num - 1) + "\\b|\\[Total:\\s*\\d+\\]", "i");
    for (let pg = q.page; pg <= last; pg++) {
      const page = await doc.getPage(pg), vp = page.getViewport({ scale: 2 });
      const cv = document.createElement("canvas"); cv.width = vp.width; cv.height = vp.height;
      const cx = cv.getContext("2d"); cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height);
      await page.render({ canvasContext: cx, viewport: vp }).promise;
      const items = (await page.getTextContent()).items.filter((t) => t.str && t.str.trim()).map((t) => {
        const [x, y] = vp.convertToViewportPoint(t.transform[4], t.transform[5]); return { s: t.str.trim(), x, y, h: Math.abs(t.transform[3]) * 2 || 20 };
      });
      // Leave out the page's printed header and footer (barcodes, page numbers, "turn over").
      let top = vp.height * (pg === q.page ? 0.045 : 0.055), bot = vp.height * 0.94;
      if (pg === q.page) {
        // The question number sits in the margin, below the end of the question before; a 4 inside a fraction doesn't count.
        const before = items.filter((t) => new RegExp("Total for Question\\s*" + (+q.num - 1) + "\\b", "i").test(t.s))[0]?.y ?? 0;
        const nums = items.filter((t) => (t.s === String(q.num) || t.s === q.num + "." || t.s.startsWith(q.num + " ") || t.s.startsWith(q.num + ". ")) && t.x < vp.width * 0.2 && t.y > before).sort((a, b) => a.y - b.y);
        const n = nums.find((t) => t.x < vp.width * 0.13) || nums[0];
        const prev = items.filter((t) => prevRe.test(t.s) && (!n || t.y < n.y)).sort((a, b) => b.y - a.y)[0];
        if (n) top = Math.max(top, n.y - n.h - 14); else if (prev) top = prev.y + 10;
      }
      if (pg === last) {
        const end = items.filter((t) => totalRe.test(t.s) && t.y > top + 20).sort((a, b) => a.y - b.y)[0];
        if (end) bot = Math.min(vp.height, end.y + 14);
        else {   // no printed total (e.g. Cambridge maths): stop where the next question starts
          const nx = String(+q.num + 1), nxt = items.filter((t) => (t.s === nx || t.s.startsWith(nx + " ")) && t.x < vp.width * 0.13 && t.y > top + 30).sort((a, b) => a.y - b.y)[0];
          if (nxt) bot = Math.min(bot, nxt.y - nxt.h - 6);
        }
      }
      // Trim blank space at the bottom, but keep the printed answer lines.
      const inside = items.filter((t) => t.y > top + 4 && t.y < bot - 4 && t.x > vp.width * 0.08 && t.x < vp.width * 0.88 && !/^(DO NOT WRITE|Turn over|\*?P\d{4,}|\d+)$/i.test(t.s));
      if (!inside.length) continue;
      // Leave out pages with nothing to read on them: "BLANK PAGE", and pages of answer lines when they aren't needed.
      if (items.some((t) => /^BLANK PAGE$/i.test(t.s))) continue;
      if (!keepSpace && pg > q.page && !items.some((t) => t.y > top + 4 && t.y < bot - 4 && t.x > vp.width * 0.06 && t.x < vp.width * 0.88 && !/^([\s._…]+|Question \d+ continued|Leave|blank|DO NOT WRITE.*|\*?P\d{4,}.*|\(?Total .*)$/i.test(t.s))) continue;
      // Cut the wide page margins too, so the print is as large as possible.
      const x0 = Math.round(cv.width * 0.045), cw = cv.width - 2 * x0;
      // Cut off empty answer space at the bottom (keep a little margin).
      let h = Math.max(40, Math.round(bot - top));
      if (!keepSpace) try { const px = cx.getImageData(x0, Math.round(top), cw, h).data; let last = 0;
        for (let y = h - 1; y >= 0 && !last; y -= 2) for (let x = 0; x < cw; x += 3) { const i = (y * cw + x) * 4; if (px[i] < 200 || px[i + 1] < 200 || px[i + 2] < 200) { last = y; break; } }
        if (last) h = Math.min(h, Math.max(40, last + 24)); } catch {}
      const c2 = document.createElement("canvas"); c2.width = cw; c2.height = h;
      c2.getContext("2d").drawImage(cv, x0, Math.round(top), cw, h, 0, 0, cw, h);
      if (!keepSpace) try { dropAnswerLines(c2); } catch {}
      out.push({ src: c2.toDataURL("image/png"), w: cw, h: c2.height });
    }
    return out;
  })();
  shotCache.set(key, job); job.catch(() => shotCache.delete(key));
  return job;
}
// Answers are typed on the screen, so long stretches of empty answer lines are closed up. Only rows that are blank or one
// straight line right across are removed: graph paper, tables and diagrams always have something else in them.
function dropAnswerLines(c) {
  const W = c.width, H = c.height, g = c.getContext("2d", { willReadFrequently: true }), px = g.getImageData(0, 0, W, H).data, a = Math.round(W * 0.04), b = Math.round(W * 0.96), B = 26, keep = [];
  const empty = (y) => { const on = new Set(); for (let x = a; x < b; x++) { const i = (y * W + x) * 4; if (px[i] < 215 || px[i + 1] < 215 || px[i + 2] < 215) on.add(Math.floor((x - a) / (b - a) * B)); } return !on.size || on.size >= B * 0.8; };
  let y = 0; while (y < H) { const s = y, e = empty(y); while (y < H && empty(y) === e) y++; if (e && y - s > 120) keep.push([s, s + 24], [y - 24, y]); else keep.push([s, y]); }
  const h = keep.reduce((n, [p, q]) => n + q - p, 0); if (h === H) return;
  const o = document.createElement("canvas"); o.width = W; o.height = h; const ox = o.getContext("2d"); let at = 0;
  for (const [p, q] of keep) { ox.drawImage(c, 0, p, W, q - p, 0, at, W, q - p); at += q - p; }
  c.height = h; g.drawImage(o, 0, 0);
}
// Tap a question (or a page) to see it bigger: on a phone the print of an A4 page is too small to read.
function openZoom(imgs) {
  let d = $("zmDlg"); if (!d) { d = document.createElement("dialog"); d.id = "zmDlg"; d.className = "full"; d.setAttribute("aria-label", "Bigger picture"); document.body.append(d);
    d.innerHTML = '<div class="zmbar"><button type="button" class="ghost small" id="zmX">✕ Close</button><span class="grow"></span><button type="button" class="ghost small" id="zmOut" aria-label="Smaller">−</button><button type="button" class="ghost small" id="zmIn" aria-label="Bigger">+</button></div><div class="zmbox" id="zmBox" tabindex="0"></div>';
    const size = (f) => { const x = $("zmBox"), mid = (x.scrollLeft + x.clientWidth / 2) / x.scrollWidth; d.dataset.w = Math.max(320, Math.min(2200, +d.dataset.w * f)); x.style.setProperty("--w", d.dataset.w + "px"); x.scrollLeft = mid * x.scrollWidth - x.clientWidth / 2; };
    $("zmX").addEventListener("click", () => d.close()); $("zmIn").addEventListener("click", () => size(1.25)); $("zmOut").addEventListener("click", () => size(0.8)); }
  d.dataset.w = Math.max(760, Math.min(1100, innerWidth - 40)); $("zmBox").style.setProperty("--w", d.dataset.w + "px"); $("zmBox").innerHTML = imgs.map((i) => `<img src="${i.src}" alt="${esc(i.alt)}">`).join(""); d.showModal(); $("zmBox").scrollTo(0, 0);
}
document.addEventListener("click", (e) => {
  const bt = e.target.closest?.("[data-zoom]"), im = e.target.closest?.("img.qshot,img.pgimg"); if (!bt && (!im || im.closest("#fCard"))) return;
  openZoom(im ? (im.matches(".pgimg") ? [im] : [...im.parentElement.querySelectorAll("img.qshot")]) : [...$("fCard").querySelectorAll("img.qshot")]);
});
const shotsHTML = (shots, alt) => '<p class="zoomtip phoneonly">Tap the picture to make it bigger.</p>' + shots.map((s) => `<img class="qshot" src="${s.src}" alt="${esc(alt)}" style="aspect-ratio:${s.w}/${s.h}">`).join("");
const MAX_DOC_CHARS = 150000, MAX_SCAN_PAGES = 15;
// Read a PDF or text file so the AI can use it: its text, or pictures of its pages if it's a scan.
async function fileForAI(file, onNote = () => {}) {
  const d = { name: file.name, pages: 1, text: "", imgs: [], note: "" };
  if (/\.pdf$/i.test(file.name) || file.type === "application/pdf") {
    const lib = await loadPdfjs();
    const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, useSystemFonts: true }).promise;
    d.pages = doc.numPages; const parts = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const tc = await (await doc.getPage(i)).getTextContent();
      parts.push(`--- Page ${i} ---\n` + tc.items.map((x) => (x.str || "") + (x.hasEOL ? "\n" : " ")).join("").replace(/[ \t]+/g, " ").trim());
      onNote(`reading page ${i} of ${doc.numPages}…`);
    }
    const text = parts.join("\n\n"), real = text.replace(/--- Page \d+ ---/g, "").replace(/\s/g, "").length;
    if (real < 40 * doc.numPages) {
      const n = Math.min(doc.numPages, MAX_SCAN_PAGES);
      for (let i = 1; i <= n; i++) {
        onNote(`scanned PDF, turning page ${i} of ${n} into a picture…`);
        const pg = await doc.getPage(i), v1 = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: Math.min(2, 1400 / v1.width) });
        const c = document.createElement("canvas"); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
        await pg.render({ canvasContext: c.getContext("2d"), viewport: vp, canvas: c }).promise;
        const url = c.toDataURL("image/jpeg", 0.75); d.imgs.push({ url, media_type: "image/jpeg", data: url.split(",")[1] });
      }
      d.note = `scanned, ${n} page${n > 1 ? "s" : ""} read as pictures` + (doc.numPages > n ? ` (only the first ${n} of ${doc.numPages})` : "");
    } else {
      d.text = text.length > MAX_DOC_CHARS ? text.slice(0, MAX_DOC_CHARS) + "\n[…the rest of the file was cut to fit]" : text;
      d.note = `${doc.numPages} page${doc.numPages > 1 ? "s" : ""}` + (text.length > MAX_DOC_CHARS ? ", very long so only the start is used" : "");
    }
  } else {
    const text = await file.text();
    d.text = text.slice(0, MAX_DOC_CHARS); d.note = `${Math.round(text.length / 1000) || 1}k characters`;
  }
  return d;
}
async function readDoc(file) {
  const d = { name: file.name, pages: 1, text: "", imgs: [], file, loading: true, note: "" };
  askDocs.push(d); renderDocs();
  try { Object.assign(d, await fileForAI(file, (n) => { d.note = n; renderDocs(); })); }
  catch (e) { askDocs.splice(askDocs.indexOf(d), 1); renderDocs(); $("askDocs").insertAdjacentHTML("beforeend", `<span class="err">Couldn't read ${esc(file.name)}: ${esc(e.message)}</span>`); return; }
  d.loading = false; renderDocs();
}
function renderDocs() {
  $("askDocs").innerHTML = askDocs.map((d, n) => `<span class="doc">📄 <b title="${esc(d.name)}">${esc(d.name)}</b> <span class="muted">${d.loading ? '<span class="spin"></span>' : ""}${esc(d.note)}</span>
    ${!d.loading && /\.pdf$/i.test(d.name) ? `<button type="button" class="ghost" data-save="${n}" title="Keep it in your Library so the tutor can use it in every tab">Save to Library</button>` : ""}
    <button type="button" class="ghost" data-del="${n}" aria-label="Remove file">×</button></span>`).join("");
}
$("askDocs").addEventListener("click", async (e) => {
  const del = e.target.closest("[data-del]"), save = e.target.closest("[data-save]");
  if (del) { askDocs.splice(+del.dataset.del, 1); renderDocs(); }
  if (save) {
    const d = askDocs[+save.dataset.save]; save.disabled = true; save.textContent = "Saving…";
    const r = await fetch("/api/library/upload?name=" + encodeURIComponent(d.name), { method: "POST", body: d.file }).catch(() => null);
    save.textContent = r?.ok ? "Saved to Library ✓" : "Couldn't save";
    if (r?.ok) libFiles = [];
  }
});
$("askUpload").addEventListener("click", () => $("askDocFile").click());
$("askDocFile").addEventListener("change", (e) => { for (const f of e.target.files) readDoc(f); e.target.value = ""; });
// Drag and drop files onto the message box.
const composer = document.querySelector("#p-ask .composer");
composer.addEventListener("dragover", (e) => { e.preventDefault(); composer.classList.add("drop"); });
composer.addEventListener("dragleave", () => composer.classList.remove("drop"));
composer.addEventListener("drop", async (e) => {
  e.preventDefault(); composer.classList.remove("drop");
  const fs = [...e.dataTransfer.files], pics = fs.filter((f) => f.type.startsWith("image/"));
  if (pics.length) { askImgs.push(...await readImages(pics)); thumbs($("askThumbs"), askImgs); }
  fs.filter((f) => !f.type.startsWith("image/")).forEach(readDoc);
});
$("askIn").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ask(); } });
$("askPhoto").addEventListener("click", () => $("askFile").click());
$("askFile").addEventListener("change", async (e) => { askImgs.push(...await readImages(e.target.files)); e.target.value = ""; thumbs($("askThumbs"), askImgs); });
$("askIn").addEventListener("paste", async (e) => { const f = [...e.clipboardData.files].filter((x) => x.type.startsWith("image/")); if (f.length) { askImgs.push(...await readImages(f)); thumbs($("askThumbs"), askImgs); } });
$("askClear").addEventListener("click", () => { chat = []; chatId = null; askDocs = []; renderDocs(); renderChat(); renderChatCount(); show("ask"); closeSide(); $("askIn").focus(); });
// The message box grows with what you type.
const grow = () => { const t = $("askIn"); t.style.height = "auto"; t.style.height = Math.min(220, t.scrollHeight) + "px"; };
$("askIn").addEventListener("input", grow);

// ================= Quiz engine (used by Quiz me and By topic) =================
const QUIZ_SCHEMA = { type: "object", additionalProperties: false, required: ["questions"], properties: { questions: { type: "array", items: {
  type: "object", additionalProperties: false, required: ["kind", "question", "options", "correct", "marks", "markScheme", "explanation", "topic", "source"],
  properties: { kind: { type: "string", enum: ["mcq", "written"] }, question: { type: "string" }, options: { type: "array", items: { type: "string" } },
    correct: { type: "integer" }, marks: { type: "integer" }, markScheme: { type: "string" }, explanation: { type: "string" },
    topic: { type: "string" }, source: { type: "string" } } } } } };
const QUIZ_RULES = `For multiple choice: kind "mcq", exactly 4 options, correct is the 0-based index, marks 1. For written: kind "written", options [], correct -1, marks 1-8.
markScheme: the marking points as the examiner lists them, one per line, with (1) per mark, M/A/B marks for maths where the board uses them. explanation: a short, clear explanation of the right answer.
topic: the syllabus topic the question tests, in the syllabus's own words (short). source: the real paper and question number it comes from (e.g. "June 2023 Paper 42 Q3"), or "" if you wrote it.
Include any data, values or a text description of a diagram the student needs inside the question. If it mentions a table (for example "which row of the table"), write the whole table in the question as a Markdown table.`;
function makeQuiz(box, { onDone, onAnswer } = {}) {
  let qs = [];
  const render = () => {
    const got = qs.reduce((a, q) => a + (q.got ?? 0), 0), max = qs.reduce((a, q) => a + q.marks, 0), done = qs.filter((q) => q.got != null).length;
    box.innerHTML = (qs.length ? `<div style="margin:18px 0"><div class="score">${got} / ${max}</div><div class="muted">${done} of ${qs.length} questions answered</div></div>` : "") +
      qs.map((q, i) => `<div class="q" data-i="${i}"><h4>Question ${i + 1} · ${q.marks} mark${q.marks > 1 ? "s" : ""}${q.topic ? " · " + esc(q.topic) : ""}${q.source ? ` · <span class="tag">Real past-paper question: ${esc(q.source)}</span>` : ' · <span class="tag">AI-written question</span>'}</h4>${q.raw ? `<div class="rawq">${esc(q.question)}</div><p class="muted"><a href="${fileURL(q.rel, q.page)}" target="_blank" rel="noopener">Open the original question (page ${q.page})</a>: use it for diagrams, graphs and exact symbols.</p>` : `<div class="md">${md(q.question)}</div>`}
      ${q.kind === "mcq" ? q.options.map((o, j) => `<button type="button" class="opt ${q.pick != null ? (j === q.correct ? "right" : j === q.pick ? "wrong" : "") : ""}" data-j="${j}" ${q.pick != null ? "disabled" : ""}>${String.fromCharCode(65 + j)}. ${mdInline(o)}</button>`).join("")
        : `<textarea data-a="${i}" placeholder="Write your answer as you would in the exam" ${q.got != null ? "disabled" : ""}>${esc(q.answer || "")}</textarea><div class="row" style="margin-top:8px"><button type="button" class="markq" ${q.got != null ? "disabled" : ""}>Mark my answer</button><button type="button" class="ghost showms">Show mark scheme</button><button type="button" class="ghost modelq">Compare with a model answer</button>${q.got == null ? `<button type="button" class="ghost penq">${PEN_BTN}</button>` : ""}</div>`}
      ${q.fb ? `<div class="fb md">${md(q.fb)}</div>` : ""}${q.model ? `<div class="fb">${q.model}</div>` : ""}</div>`).join("");
  };
  const finish = (q) => {
    if (q.kind === "mcq" && q.w) fetch("/api/work", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ w: q.w, i: q.wi }) }).catch(() => {});
    record(q.topic || ctx().topic, q.got, q.marks, "quiz");
    if (q.got < q.marks) addMistake({ ...q, answer: q.kind === "mcq" ? q.options[q.pick] : q.answer }); else if (q.mid) fixMistake(q.mid);
    onAnswer?.(q);
    if (q.got < q.marks) addCard(q.question + (q.kind === "mcq" ? "\n\n" + q.options.map((o, j) => `${String.fromCharCode(65 + j)}. ${o}`).join("\n") : ""), (q.kind === "mcq" ? `**${String.fromCharCode(65 + q.correct)}**. ` : "") + q.markScheme + "\n\n" + q.explanation, "missed");
    if (qs.every((x) => x.got != null)) onDone?.(qs);
  };
  box.addEventListener("click", async (e) => {
    const card = e.target.closest(".q"); if (!card) return; const q = qs[+card.dataset.i];
    const opt = e.target.closest(".opt");
    if (opt && q.pick == null) { q.pick = +opt.dataset.j; q.got = q.pick === q.correct ? q.marks : 0;
      q.fb = (q.got ? "**Correct.** " : `**Not quite.** The answer is ${String.fromCharCode(65 + q.correct)}. `) + q.explanation; finish(q); render(); return; }
    const ta = card.querySelector("textarea"); if (ta) q.answer = ta.value;
    const pb = e.target.closest(".penq"); if (pb) { penToText(ta, q.raw ? esc(q.question) : md(q.question), pb, (t) => { q.answer = (q.answer?.trim() ? q.answer.trim() + "\n" : "") + t; render(); }); return; }
    if (e.target.closest(".showms")) { q.fb = "**Mark scheme**\n\n" + q.markScheme + "\n\n" + q.explanation; render(); return; }
    const mb2 = e.target.closest(".modelq");
    if (mb2) { busy(mb2, true, "Writing a model answer…"); try { q.model = await modelAnswerHTML({ question: q.question, marks: q.marks, markScheme: q.markScheme, answer: q.answer }); } catch (err) { q.model = `<p class="err">${esc(err.message)}</p>`; } render(); return; }
    const mb = e.target.closest(".markq"); if (!mb || !q.answer?.trim()) return;
    busy(mb, true, "Marking…");
    try {
      const fb = await streamChat({ work: { a: q.answer }, effort: "high", library: libReq(q.question, ["Mark scheme", "Examiner report"], { tips: true }), system: system(EXAMINER), messages: [{ role: "user", content:
        `Question (${q.marks} marks):\n${q.question}\n\nMark scheme:\n${q.markScheme}\n\nStudent answer:\n${q.answer}\n\nMark this answer against the mark scheme. Start with exactly "Score: X/${q.marks}" on its own line. Then list which marking points were awarded and which were missed, and finish with a model full-mark answer.` }],
        onText: (t) => { card.querySelector(".fb")?.remove(); card.insertAdjacentHTML("beforeend", `<div class="fb md">${md(t)}</div>`); } });
      const sc = scoreOf(fb); q.fb = fb;
      card.querySelector(".fb")?.insertAdjacentHTML("beforeend", '<p class="muted"><span class="spin"></span>Checking: a second examiner is marking this too…</p>');
      const dc = await checkMark({ question: q.question, markScheme: q.markScheme, answer: q.answer, marks: q.marks, got: sc ? sc[0] : 0, first: fb });
      q.got = dc.got; q.fb = fb + "\n\n" + dc.note + (dc.changed ? `\n\n**Final mark: ${dc.got}/${q.marks}**` : "");
      finish(q);
    } catch (err) { q.fb = "⚠️ " + err.message; }
    render();
  });
  return { set(list) { qs = list || []; render(); }, get: () => qs, render };
}

const quiz = makeQuiz($("quizBox"), { onDone: () => quizDone(), onAnswer: (q) => { moveLevel("quiz", q.got / q.marks); } });
let quizFile = null;
$("qGo").addEventListener("click", async () => {
  const n = +$("qNum").value, type = $("qType").value, topic = $("qTopic").value.trim() || ctx().topic;
  $("qErr").textContent = ""; busy($("qGo"), true, "Writing questions…");
  const lib = $("qLib").checked, fromFile = lib ? quizFile : null;
  try {
    const d = await getQuestions({ work: { quiz: 1 }, system: system(), schema: QUIZ_SCHEMA, fromFile, library: lib && !fromFile ? libReq(topic || ctx().subject + " exam question", ["Question paper", "Mark scheme", "Specimen paper", "Specimen mark scheme"], { k: 10 }) : null, prompt:
      `Write ${n} exam-style questions ${topic ? `on "${topic}"` : "covering a spread of the whole syllabus"} at ${$("qDiff").value === "me" ? quizLevel() : $("qDiff").value + " level,"} in the style of real ${ctx().board} ${ctx().level} ${ctx().subject} papers.
Question types: ${type === "mcq" ? "all multiple choice" : type === "written" ? "all written (short answer, calculation, explain/describe)" : "about half multiple choice and half written"}.
If past-paper excerpts are given, prefer reusing those real questions (with their real mark schemes) over writing new ones.
${QUIZ_RULES}` });
    quiz.set(d.questions); quizMeta = null; friendQuiz = null; $("qShare").disabled = false; $("qShareBox").innerHTML = "";
  } catch (e) { $("qErr").textContent = e.message; }
  busy($("qGo"), false);
});
$("qTopic").addEventListener("input", () => { quizFile = null; $("qFrom").textContent = ""; });

// ================= Mock exam =================
const MOCK_RESULT = { type: "object", additionalProperties: false, required: ["questions", "total", "max", "grade", "gradeNote", "summary", "tips"], properties: {
  questions: { type: "array", items: { type: "object", additionalProperties: false, required: ["number", "topic", "awarded", "max", "feedback"],
    properties: { number: { type: "string" }, topic: { type: "string" }, awarded: { type: "number" }, max: { type: "number" }, feedback: { type: "string" } } } },
  total: { type: "number" }, max: { type: "number" }, grade: { type: "string" }, gradeNote: { type: "string" }, summary: { type: "string" }, tips: { type: "array", items: { type: "string" } } } };
let mock = null, mockTick = null;
function paperFiles(p) {
  const re = new RegExp(p.m, "i");
  return libFiles.filter((f) => re.test(f.name)).sort((a, b) => (b.year || 0) - (a.year || 0) || b.name.localeCompare(a.name));
}
async function renderMockSetup() {
  if (!libFiles.length) await loadLibFiles();
  const ps = papers();
  $("mkPaper").innerHTML = ps.length ? ps.map((p, i) => `<option value="${i}">${esc(p.p)} · ${fmtMin(p.min)} · ${p.marks} marks</option>`).join("") : '<option value="-1">Pick one of your subjects above to get its papers</option>';
  const keep = local.get("mkPaper:" + ctx().key, 0); if (ps[keep]) $("mkPaper").value = keep;
  renderMockSources();
}
const fmtOf = (p) => (window.paperFormat ? window.paperFormat(ctx().key, p) : { mcq: 0, calc: true, aids: "", structure: "", ai: true });
function renderMockSources() {
  const p = papers()[+$("mkPaper").value];
  if (!p) { $("mkSource").innerHTML = ""; $("mkInfo").textContent = ""; $("mkGo").disabled = true; return; }
  const fs = paperFiles(p), f = fmtOf(p);
  $("mkSource").innerHTML = (f.ai ? `<option value="ai">AI exam: brand-new, harder questions in the official format</option>` : "") +
    (f.ai ? `<option value="mixed">Mix of questions from past papers${fs.length ? "" : " (from the board's website)"}</option>` : "") +
    fs.map((x) => `<option value="${esc(x.rel)}">Real paper: ${esc(x.session ? x.session + " " : "")}${x.year || ""} · ${esc(x.name)}</option>`).join("");
  $("mkSource").value = fs.length ? fs[0].rel : f.ai ? "ai" : "";
  $("mkGo").disabled = !$("mkSource").value;
  $("mkInfo").innerHTML = `<b>Official format</b> · ${fmtMin(p.min)} · ${p.marks} marks<br>${esc(f.structure)}<br>${f.calc ? "Calculator allowed." : "<b>No calculator.</b>"} ${esc(f.aids)}` +
    `<br><span class="muted">${fs.length ? `${fs.length} real paper${fs.length > 1 ? "s" : ""} for this in your Library.` : "A mix of past-paper questions is fetched from the board's public website when you start. Cambridge only publishes its latest exam series publicly, so Cambridge mixes come from fewer papers."}${f.ai ? "" : " An AI exam can't stand in for this paper (it needs a recording or files), so use a real paper."}</span>`;
}
// ---- AI exam: a brand-new paper with the official structure, built in parts ----
const BLUEPRINT = { type: "object", additionalProperties: false, required: ["items"], properties: { items: { type: "array", items: { type: "object", additionalProperties: false, required: ["number", "kind", "marks", "topic", "idea"],
  properties: { number: { type: "string" }, kind: { type: "string", enum: ["mcq", "written"] }, marks: { type: "integer" }, topic: { type: "string" }, idea: { type: "string" } } } } } };
const MOCKQ = { type: "object", additionalProperties: false, required: ["questions"], properties: { questions: { type: "array", items: { type: "object", additionalProperties: false,
  required: ["number", "kind", "question", "options", "correct", "marks", "markScheme", "topic"],
  properties: { number: { type: "string" }, kind: { type: "string", enum: ["mcq", "written"] }, question: { type: "string" }, options: { type: "array", items: { type: "string" } }, correct: { type: "integer" }, marks: { type: "integer" }, markScheme: { type: "string" }, topic: { type: "string" } } } } } };
const HARDER = `Write ORIGINAL questions: never copy or lightly reword past-paper questions. Make them more developed and demanding than typical past-paper questions: multi-step reasoning, unfamiliar but realistic contexts, data, tables or graphs to interpret, application, analysis and evaluation. But stay strictly inside this syllabus, this paper's content and tier, and use the board's real layout, command words and marks per part, so a student could meet them in the real exam.`;
// ---- Mix of real past-paper questions: whole questions from many different papers, picked without AI so it starts fast ----
async function buildMixedExam(p, progress) {
  const c = ctx(), t0 = Date.now();
  progress("Getting past papers (about 10 to 30 seconds the first time)…");
  const tick = setInterval(() => progress(`Getting past papers… ${Math.round((Date.now() - t0) / 1000)} s`), 1000);
  let r, j;
  try { r = await fetch("/api/mix", { method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(150000), body: JSON.stringify({ code: c.code, m: p.m, target: p.marks, papers: 8, mcq: fmtOf(p).mcq, seen: seenList(), prefer: prefVersion() }) }); j = await r.json().catch(() => ({})); }
  catch { throw new Error("Getting the past papers took too long. Press Start again to retry."); }
  finally { clearInterval(tick); }
  if (!r.ok) throw new Error((j.error || "Couldn't get past papers.") + " Press Start again to retry.");
  if (!j.questions?.length) throw new Error(j.reason === "split" ? "These past papers are laid out in a way the app can't split into questions (for example multiple-choice papers). Try a real whole paper or an AI exam." : "No public past papers with mark schemes were found for this paper. Try an AI exam.");
  const qs = j.questions.map((q, i) => ({ number: String(i + 1), kind: "written", question: q.text, raw: true, marks: q.marks, markScheme: "", topic: "", explanation: "", options: [], correct: -1,
    source: q.label || `${q.name.replace(/\.pdf$/i, "")} Q${q.num}`, rel: q.rel, num: q.num, page: q.page, endPage: q.endPage || q.page }));
  j.questions.forEach((q) => markSeen(q.id || q.name + "#" + q.num));
  const rep = j.repeats ? ` ${j.repeats} question${j.repeats > 1 ? "s" : ""} you've had before ${j.repeats > 1 ? "were" : "was"} used, because you've done all the other public ones for this paper.` : "";
  return { qs, from: j.papers, note: (j.total === p.marks ? "" : `It came to ${j.total} marks instead of ${p.marks}, so the score is out of ${j.total}.`) + rep };
}
async function buildAIExam(p, progress) {
  const f = fmtOf(p), c = ctx();
  const about = `Paper: ${c.board} ${c.level} ${c.subject}${c.code ? " (" + c.code + ")" : ""}, "${p.p}". Official format: ${f.structure} Time ${fmtMin(p.min)}, ${p.marks} marks in total. ${f.calc ? "Calculator allowed." : "No calculator allowed."} ${f.aids}`;
  progress("Planning the paper…");
  const bp = await getJSON({ system: system(), schema: BLUEPRINT, effort: "high", prompt:
    `${about}\n\nPlan one complete new exam paper. List every question part in order as one item: number like "1", "2(a)", "2(b)(i)"; kind; marks; the syllabus topic; and a one-line idea for the question.
${f.mcq ? `The first ${f.mcq} items are the multiple-choice questions, numbered 1 to ${f.mcq}, 1 mark each, each on a different point of the syllabus.` : "There are no multiple-choice questions."}
The marks of all items must add up to exactly ${p.marks}. Cover the syllabus the way the real paper does, with harder parts later in each question. ${HARDER}` });
  let items = (bp.items || []).filter((x) => x.marks > 0);
  if (f.mcq) { const m = items.filter((x) => x.kind === "mcq").slice(0, f.mcq); items = [...m, ...items.filter((x) => x.kind !== "mcq")]; m.forEach((x) => (x.marks = 1)); }
  // Make the marks add up to the official total: trim from the end, or add to the last written part.
  let sum = items.reduce((a, x) => a + x.marks, 0);
  for (let i = items.length - 1; sum > p.marks && i >= 0; i--) { if (items[i].kind === "mcq") continue; const cut = Math.min(items[i].marks, sum - p.marks); items[i].marks -= cut; sum -= cut; }
  items = items.filter((x) => x.marks > 0);
  const lastW = [...items].reverse().find((x) => x.kind !== "mcq");
  if (sum < p.marks && lastW) lastW.marks += p.marks - sum;
  if (!items.length) throw new Error("Couldn't plan the paper. Try again.");
  // Split into parts the free AI can write in one go: 10 multiple-choice questions, or whole questions up to about 22 marks.
  const chunks = [], mcqs = items.filter((x) => x.kind === "mcq"), groups = new Map();
  for (let i = 0; i < mcqs.length; i += 10) chunks.push(mcqs.slice(i, i + 10));
  for (const it of items.filter((x) => x.kind !== "mcq")) { const k = (it.number.match(/^\d+/) || [it.number])[0]; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(it); }
  let cur = [], cm = 0;
  for (const g of groups.values()) { const gm = g.reduce((a, x) => a + x.marks, 0); if (cur.length && cm + gm > 22) { chunks.push(cur); cur = []; cm = 0; } cur.push(...g); cm += gm; }
  if (cur.length) chunks.push(cur);
  let done = 0; progress(`Writing the questions… part 1 of ${chunks.length}`);
  const write = async (ch) => {
    const d = await getQuestions({ system: system(), schema: MOCKQ, effort: "high", prompt:
      `${about}\n\nWrite these question parts of a new exam paper, exactly as planned (same numbers, kinds, marks and topics). Parts sharing a question number belong to one question: put the shared stem, data or diagram in the first part.
${ch.map((x) => `- ${x.number} [${x.kind}, ${x.marks} mark${x.marks > 1 ? "s" : ""}] ${x.topic}: ${x.idea}`).join("\n")}
${HARDER}
For multiple choice: exactly 4 options, correct is the 0-based index, with believable wrong options based on common misconceptions. For written parts: options [], correct -1.
markScheme: the official-style mark scheme for the part, one marking point per line with its mark, including accept / reject notes and M/A/B marks where the board uses them. For levels-marked writing, give the level descriptors.
Put any data, tables (as Markdown tables) or a description of diagrams inside the question. Draw graphs with a \`\`\`graph block or simple diagrams with an \`\`\`svg block if needed.` });
    progress(`Writing the questions… ${++done} of ${chunks.length} parts done`);
    const byNum = new Map((d.questions || []).map((q) => [q.number, q]));
    return ch.map((x, i) => { const q = byNum.get(x.number) || d.questions?.[i]; if (!q) return null;
      return { ...q, number: x.number, kind: x.kind, marks: x.marks, topic: q.topic || x.topic, options: x.kind === "mcq" ? (q.options || []).slice(0, 4) : [], correct: x.kind === "mcq" ? q.correct : -1, explanation: "", source: "AI exam" }; });
  };
  const out = []; for (let i = 0; i < chunks.length; i += 3) out.push(...(await Promise.all(chunks.slice(i, i + 3).map(write))).flat());
  const qs = out.filter((q) => q && q.question && (q.kind !== "mcq" || (q.options.length === 4 && q.correct >= 0 && q.correct < 4)));
  const got = qs.reduce((a, q) => a + q.marks, 0);
  if (got < p.marks * 0.9) throw new Error(`Only ${got} of the ${p.marks} marks could be written (the AI may be busy). Try again.`);
  return { qs, note: got === p.marks ? "" : `This AI exam came out at ${got} marks instead of ${p.marks}; the score is out of ${got}.` };
}
$("mkPaper").addEventListener("change", () => { local.set("mkPaper:" + ctx().key, +$("mkPaper").value); renderMockSources(); });
function timerHTML() { return `<div class="timer" id="mkTimer"><div><div style="font-size:14px">${esc(mock.p.p)}</div><b id="mkClock"></b></div><div class="row"><button type="button" id="mkFinish">Finish and mark</button></div></div>`; }
function tick() {
  if (!mock) return;
  const left = Math.max(0, mock.end - Date.now()), m = Math.floor(left / 60000), s = Math.floor(left / 1000) % 60;
  const el = $("mkClock"); if (el) el.textContent = `${Math.floor(m / 60) ? Math.floor(m / 60) + ":" + String(m % 60).padStart(2, "0") : m}:${String(s).padStart(2, "0")} left`;
  $("mkTimer")?.classList.toggle("low", left < 5 * 60000);
  if (left <= 0 && !mock.marking) { mock.timeUp = true; finishMock(); }
}
$("mkGo").addEventListener("click", async () => {
  const p = papers()[+$("mkPaper").value]; if (!p) return;
  const src = $("mkSource").value; $("mkErr").textContent = "";
  mock = { p, src, imgs: [], start: Date.now() };
  if (src === "ai") {
    busy($("mkGo"), true, "Writing your exam…");
    try { const r = await buildAIExam(p, (t) => { $("mkGo").innerHTML = `<span class="spin"></span>${esc(t)}`; }); mock.qs = r.qs; mock.note = r.note; }
    catch (e) { $("mkErr").textContent = e.message; busy($("mkGo"), false); mock = null; return; }
    busy($("mkGo"), false);
  } else if (src !== "mixed") {
    try { mock.ms = (await (await fetch("/api/library/ms?rel=" + encodeURIComponent(src))).json()).ms || ""; } catch { mock.ms = ""; }
  } else if (src === "mixed") {
    busy($("mkGo"), true, "Getting past papers…");
    try { const r = await buildMixedExam(p, (t) => { $("mkGo").innerHTML = `<span class="spin"></span>${esc(t)}`; }); mock.qs = r.qs; mock.note = r.note; mock.from = r.from; }
    catch (e) { $("mkErr").textContent = e.message; busy($("mkGo"), false); mock = null; return; }
    busy($("mkGo"), false);
  }
  if (mock.qs) return offerMockWay();
  startMockClock();
});
function startMockClock() {
  mock.start = Date.now(); mock.end = Date.now() + mock.p.min * 60000;
  $("mockSetup").style.display = "none"; renderMockRun();
  clearInterval(mockTick); mockTick = setInterval(tick, 1000); tick();
}
// The exam is ready: sit it here against the clock, or download it as a PDF and sit it on paper.
function offerMockWay() {
  const total = mock.qs.reduce((a, q) => a + q.marks, 0);
  $("mockSetup").style.display = "none";
  $("mockRun").innerHTML = mockLabel() + `<div class="box"><h3 style="margin-top:0">Your exam is ready</h3><p>${mock.qs.length} questions · ${total} marks · ${fmtMin(mock.p.min)}</p>
    <div class="row"><button type="button" id="mkHere">Start the timer and do it here</button><button type="button" class="ghost" id="mkPdf">Download as PDF to do on paper</button><button type="button" class="ghost" id="mkBack">Back</button></div></div>`;
  $("mkHere").addEventListener("click", startMockClock);
  $("mkBack").addEventListener("click", () => { mock = null; $("mockRun").innerHTML = ""; $("mockSetup").style.display = ""; renderMockSetup(); });
  $("mkPdf").addEventListener("click", () => {
    const id = rid(), list = local.get("pendingMocks", []).filter((x) => Date.now() - x.d < 60 * DAY);
    list.unshift({ id, d: Date.now(), k: ctx().key, label: ctx().label, p: mock.p, src: mock.src, from: mock.from, note: mock.note, qs: mock.qs.map(({ answer, pick, ...q }) => q) });
    local.set("pendingMocks", list.slice(0, 12));
    printExam(mock, id);
    $("mockRun").innerHTML = mockLabel() + `<div class="box"><b>Your exam opened in a new tab.</b> Choose "Save as PDF" (or print it), then sit it in ${fmtMin(mock.p.min)} with no notes.
      <p>When you finish, come back to <b>Mock exam</b>, press <b>Mark a paper I did on paper</b>, and upload photos or a PDF of your answers. It's marked strictly, like here.</p><button type="button" id="mkBack2">Done</button></div>`;
    $("mkBack2").addEventListener("click", () => { mock = null; $("mockRun").innerHTML = ""; $("mockSetup").style.display = ""; renderMockSetup(); });
  });
}
// A printable exam: Study mate AI's own look (not a board's), cover page, questions with marks and answer lines. No mark scheme.
async function printExam(m, id) {
  const w = window.open("", "_blank"); if (!w) { toast("Allow pop-ups for this page to download the exam."); return; }
  w.document.write('<p style="font:16px sans-serif;padding:24px">Preparing your exam… this can take a few seconds.</p>');
  const shots = [];
  // KaTeX's styles go inline (fonts with full addresses) so maths prints properly without waiting for another file.
  const katexCss = await fetch("/vendor/katex/katex.min.css").then((r) => r.text()).then((t) => t.replace(/url\((['"]?)fonts\//g, `url($1${location.origin}/vendor/katex/fonts/`)).catch(() => "");
  for (const q of m.qs) shots.push(q.raw ? await questionShots(q, true).catch(() => null) : null);
  const f = fmtOf(m.p), total = m.qs.reduce((a, q) => a + q.marks, 0), c = ctx();
  const lines = (n) => Array.from({ length: Math.min(24, Math.max(2, n * 2)) }, () => '<div class="ln"></div>').join("");
  const body = m.qs.map((q, i) => shots[i]?.length ? `<section class="q"><div class="keep"><div class="qh"><b>Question ${i + 1}</b><span class="src">${esc(q.source)}</span><span class="mk">[${q.marks} mark${q.marks > 1 ? "s" : ""}]</span></div>${shotsHTML(shots[i].slice(0, 1), "Question " + (i + 1))}</div>${shotsHTML(shots[i].slice(1), "Question " + (i + 1))}</section>` : `<section class="q"><div class="qh"><b>Question ${i + 1}</b>${q.source && q.source !== "AI exam" ? `<span class="src">${esc(q.source)}</span>` : ""}<span class="mk">[${q.marks} mark${q.marks > 1 ? "s" : ""}]</span></div>
    ${q.raw ? `<div class="raw">${esc(q.question)}</div><p class="note">Diagrams, graphs and exact symbols: see the original question, page ${q.page}, at ${esc(location.origin + fileURL(q.rel, q.page))}</p>` : `<div class="md">${md(q.question)}</div>`}
    ${q.kind === "mcq" ? `<ol type="A" class="opts">${q.options.map((o) => `<li>${mdInline(o)}</li>`).join("")}</ol><p>Answer: ______</p>` : lines(q.marks)}</section>`).join("");
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Practice exam: ${esc(c.label)}, ${esc(m.p.p)}</title><style>${katexCss}</style>
<style>@page{size:A4;margin:10mm 9mm}body{font:12pt/1.5 "Segoe UI",Arial,sans-serif;color:#111;max-width:800px;margin:auto;padding:16px}@media print{body{max-width:none;padding:0}}
.cover{border:2px solid #111;border-radius:12px;padding:28px;margin-bottom:24px;page-break-after:always}.cover h1{margin:0 0 4px;font-size:22pt}.cover .brand{font-size:10pt;letter-spacing:.08em;text-transform:uppercase;color:#555}
.cover table{border-collapse:collapse;margin:16px 0}.cover td{padding:6px 14px 6px 0;font-size:12pt}.cover .who{margin-top:20px}.cover .who div{border-bottom:1px solid #111;height:28px;margin:6px 0 14px}
.q{margin:0 0 18px;page-break-inside:auto}.qh{display:flex;gap:10px;align-items:baseline;border-bottom:1px solid #999;padding-bottom:4px;margin-bottom:8px}.qh .src{color:#555;font-size:10pt}.qh .mk{margin-left:auto;font-weight:600}
.raw{white-space:pre-wrap}img.qshot{display:block;width:100%;height:auto;margin:0 0 6px;break-inside:avoid;page-break-inside:avoid}.keep{break-inside:avoid;page-break-inside:avoid}.qh{break-after:avoid;page-break-after:avoid}.note{font-size:9pt;color:#555;overflow-wrap:anywhere}.ln{border-bottom:1px dotted #888;height:26px}.opts li{margin:2px 0}
table{border-collapse:collapse}td,th{border:1px solid #999;padding:4px 8px}.figure svg{max-width:420px}.foot{margin-top:24px;font-size:9pt;color:#555;text-align:center}
@media print{.noprint{display:none}}</style></head><body>
<div class="cover"><div class="brand">Study mate AI · practice exam</div><h1>${esc(c.label)}</h1><div style="font-size:14pt">${esc(m.p.p)}</div>
<table><tr><td>Time</td><td><b>${fmtMin(m.p.min)}</b></td></tr><tr><td>Total marks</td><td><b>${total}</b></td></tr><tr><td>Calculator</td><td>${f.calc ? "Allowed" : "<b>Not allowed</b>"}</td></tr>${f.aids ? `<tr><td>Provided</td><td>${esc(f.aids)}</td></tr>` : ""}</table>
<p><b>Instructions:</b> Answer all questions. Show your working. Write your answers in the spaces provided. The marks for each question are shown in brackets.</p>
<p style="font-size:10pt;color:#555">${m.src === "ai" ? "New questions written by Study mate AI in the format of this paper." : "Questions taken from past papers, with their sources shown. © the exam board; for private practice only."} Mock code: ${id}</p>
<div class="who">Name<div></div>Date<div></div></div><button class="noprint" onclick="print()">Print or save as PDF</button></div>
${body}<div class="foot">End of practice exam · Study mate AI · not an official exam paper</div></body></html>`;
  w.document.open(); w.document.write(html); w.document.close();
  const ready = () => Promise.all([...w.document.images].map((i) => i.complete || new Promise((r) => (i.onload = i.onerror = r)))).then(() => w.document.fonts?.ready);
  setTimeout(() => ready().then(() => w.print()), 300);
}
// Mark a mock done on paper: pick it, upload photos or a PDF of the answers.
$("mkPendBtn").addEventListener("click", () => {
  const list = local.get("pendingMocks", []).filter((x) => x.k === ctx().key);
  $("mkPend").innerHTML = list.length ? `<div class="files" style="margin-top:8px">${list.map((x) => `<div class="file"><div><b>${esc(x.p.p)}</b><div class="muted">${x.src === "ai" ? "AI exam" : "Past-paper mix"} · ${new Date(x.d).toLocaleString()} · code ${esc(x.id)}</div></div>
    <div class="row"><button type="button" class="small" data-up="${esc(x.id)}">Upload my answers</button><button type="button" class="ghost small" data-rp="${esc(x.id)}">Download again</button><button type="button" class="ghost small" data-del="${esc(x.id)}">Remove</button></div></div>`).join("")}</div>
    <input type="file" id="mkAnsFile" accept="image/png,image/jpeg,image/webp,application/pdf" multiple hidden>`
    : '<p class="muted">No downloaded exams for this subject yet. Build an AI exam or a past-paper mix and choose "Download as PDF".</p>';
});
let pendPick = null;
$("mkPend").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  const list = local.get("pendingMocks", []), x = list.find((y) => y.id === (b.dataset.up || b.dataset.rp || b.dataset.del)); if (!x) return;
  if (b.dataset.del) { local.set("pendingMocks", list.filter((y) => y !== x)); $("mkPendBtn").click(); return; }
  if (b.dataset.rp) { printExam({ ...x }, x.id); return; }
  pendPick = x; $("mkAnsFile").value = ""; $("mkAnsFile").click();
});
$("mkPend").addEventListener("change", async (e) => {
  if (e.target.id !== "mkAnsFile" || !pendPick) return;
  const imgs = [], texts = []; $("mkErr").textContent = "";
  for (const file of e.target.files) {
    if (/^image\//.test(file.type)) imgs.push(...await readImages([file]));
    else { const d = await fileForAI(file); if (d.imgs?.length) imgs.push(...d.imgs); if (d.text) texts.push(d.text); }
  }
  if (!imgs.length && !texts.length) { $("mkErr").textContent = "Couldn't read those files."; return; }
  const x = pendPick; pendPick = null;
  mock = { p: x.p, src: x.src, qs: x.qs, from: x.from, note: x.note, imgs: imgs.slice(0, 15), start: Date.now(), paper: true, paperText: texts.join("\n\n").slice(0, 60000), pendId: x.id };
  $("mockSetup").style.display = "none"; $("mockRun").innerHTML = mockLabel();
  finishMock();
});
function mockLabel() {
  if (mock.src === "ai") return `<div class="box"><b>AI exam</b>: brand-new questions written by AI in the official format of ${esc(mock.p.p)}. Its mark scheme is AI-written too, so marking follows that scheme, not an official one.${mock.note ? " " + esc(mock.note) : ""}</div>`;
  if (mock.src === "mixed") return `<div class="box"><b>Mix of questions from ${(mock.from || []).length} past paper${(mock.from || []).length === 1 ? "" : "s"}</b>. Each question shows where it came from and is marked against that paper's official mark scheme.${mock.note ? " " + esc(mock.note) : ""}</div>`;
  return `<div class="box"><b>Real past paper</b>. ${mock.ms ? `Marked against its official mark scheme (${esc(mock.ms.split("/").pop())}).` : "No official mark scheme for it is in your Library, so marking follows the board's usual standards. Get the mark scheme in Library for exact marking."}</div>`;
}
function renderMockRun() {
  const box = $("mockRun");
  if (!mock.qs) {
    box.innerHTML = timerHTML() + mockLabel() + `<p class="muted">Work through the paper below (or print it). Write your answers in the box with question numbers, like "1(a) …", or photograph your answer sheets. For multiple choice just write "1 B, 2 D, …".</p>
      <iframe class="pdf" src="${fileURL(mock.src)}" title="Question paper"></iframe>
      <label style="margin-top:12px">Your answers<textarea id="mkAns" style="min-height:220px" placeholder="1(a) …&#10;1(b) …"></textarea></label>
      <div class="row" style="margin-top:8px"><button class="ghost" id="mkPen" type="button">${PEN_BTN}</button><button class="ghost" id="mkPhoto" type="button">Add photos of my answers</button></div><div class="thumbs" id="mkThumbs" style="margin-top:8px"></div>
      <input type="file" id="mkFile" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden>`;
    $("mkPhoto").addEventListener("click", () => $("mkFile").click()); $("mkPen").addEventListener("click", () => penInto(mock.imgs, $("mkThumbs")));
    $("mkFile").addEventListener("change", async (e) => { mock.imgs.push(...await readImages(e.target.files)); e.target.value = ""; thumbs($("mkThumbs"), mock.imgs); });
  } else {
    box.innerHTML = timerHTML() + mockLabel() + mock.qs.map((q, i) => `<div class="q"><h4>Question ${esc(q.number || String(i + 1))} · ${q.marks} mark${q.marks > 1 ? "s" : ""}${q.source && q.source !== "AI exam" ? " · " + esc(q.source) : ""}</h4>${q.raw ? `<div class="qshots" data-shot="${i}"><div class="rawq">${esc(q.question)}</div><p class="muted">Loading the original question…</p></div>` : `<div class="md">${md(q.question)}</div>`}
      ${q.kind === "mcq" ? q.options.map((o, j) => `<button type="button" class="opt mkopt" data-i="${i}" data-j="${j}">${String.fromCharCode(65 + j)}. ${mdInline(o)}</button>`).join("") : `<textarea class="mkw" data-i="${i}" placeholder="Your answer"></textarea><button type="button" class="ghost small mkpen" data-i="${i}" style="margin-top:6px">${PEN_BTN}</button>`}</div>`).join("");
    box.querySelectorAll("[data-shot]").forEach(async (el) => {
      const q = mock.qs[+el.dataset.shot];
      try { el.innerHTML = shotsHTML(await questionShots(q), "Question " + (+el.dataset.shot + 1)); }
      catch { el.querySelector(".muted").innerHTML = `Couldn't load the picture of this question. <a href="${fileURL(q.rel, q.page)}" target="_blank" rel="noopener">Open the original (page ${q.page})</a>`; }
    });
    box.querySelectorAll(".mkpen").forEach((b) => b.addEventListener("click", () => { const q = mock.qs[+b.dataset.i]; penToText(box.querySelector(`.mkw[data-i="${b.dataset.i}"]`), q.raw ? box.querySelector(`[data-shot="${b.dataset.i}"]`).innerHTML : md(q.question), b); }));
    box.querySelectorAll(".mkopt").forEach((b) => b.addEventListener("click", () => { const q = mock.qs[+b.dataset.i]; q.pick = +b.dataset.j;
      box.querySelectorAll(`.mkopt[data-i="${b.dataset.i}"]`).forEach((x) => x.classList.toggle("sel", x === b)); }));
  }
  $("mkFinish").addEventListener("click", () => finishMock());
}
async function finishMock() {
  if (!mock || mock.marking) return; mock.marking = true; clearInterval(mockTick);
  const used = Math.round((Date.now() - mock.start) / 60000), p = mock.p;
  const box = $("mockRun");
  let prompt, fromFile = null, images = [];
  if (!mock.qs) {
    const ans = $("mkAns")?.value || ""; images = mock.imgs; fromFile = mock.src;
    prompt = `The student sat "${p.p}" (${p.marks} marks, ${fmtMin(p.min)}) from the paper provided, in ${used} minutes${mock.timeUp ? " (time ran out)" : ""}.
Their answers are below${images.length ? " and in the attached photos of their answer sheets" : ""}:\n${ans || "(see photos)"}\n
Mark every question on the paper strictly against the provided mark scheme (unanswered questions get 0). One entry per question part where practical, with the topic it tests and short feedback naming the marking points missed.
total = marks awarded; max = ${p.marks}. Grade: estimate the grade this score would get. If grade thresholds are given in the excerpts, use them and say so in gradeNote; otherwise give a rough estimate from typical boundaries for this paper and say it is approximate.
summary: 2-3 sentences on strengths and what to fix. tips: up to 4 examiner tips, using the examiner report excerpts when given.`;
  } else {
    box.querySelectorAll(".mkw").forEach((t) => { mock.qs[+t.dataset.i].answer = t.value; });
    if (mock.paper) { images = mock.imgs; mock.qs.forEach((q) => (q.answer = "(written on paper: see the photos" + (mock.paperText ? " and the answer text below" : "") + ")")); }
    prompt = `The student sat a mock of "${p.p}" (${p.marks} marks) in ${used} minutes${mock.timeUp ? " (time ran out)" : ""}. Mark each question strictly against its mark scheme.\n\n` +
      mock.qs.map((q, i) => `Question ${q.number || i + 1} (${q.marks} marks, topic: ${q.topic})\n${q.question}\n${q.kind === "mcq" ? `Options: ${q.options.map((o, j) => String.fromCharCode(65 + j) + ". " + o).join(" | ")}\nCorrect: ${String.fromCharCode(65 + q.correct)}\nStudent chose: ${q.pick != null ? String.fromCharCode(65 + q.pick) : "(no answer)"}` : `${q.raw ? `Source: ${q.source}. Mark scheme: the official mark scheme extract for paper ${q.rel.split("/").pop()} question ${q.num} (provided).` : `Mark scheme:\n${q.markScheme}`}\nStudent answer:\n${q.answer || "(no answer)"}`}`).join("\n\n") +
      (mock.paper ? `\n\nThe student sat this on paper. Their answers are in the attached photos${mock.paperText ? " and in this text from their answer PDF:\n" + mock.paperText : ""}. Match each answer to its question number (questions are numbered 1, 2, 3… as printed).` : "") +
      `\n\nOne entry per question, using the question numbers exactly as given above. total = marks awarded; max = ${mock.qs.reduce((a, q) => a + q.marks, 0)}. Grade: estimate the grade, using grade thresholds from the excerpts if given (say so in gradeNote), otherwise a rough estimate that you label approximate. summary: 2-3 sentences. tips: up to 4 examiner tips, using examiner report excerpts when given.`;
  }
  box.querySelector("#mkTimer")?.remove();
  box.insertAdjacentHTML("afterbegin", '<div class="box" id="mkMarking"><span class="spin"></span>Marking your paper like an examiner… this can take a minute.</div>');
  try {
    let msq;
    if (mock.qs?.some((q) => q.raw)) {   // mix of real questions: make sure their official mark schemes have loaded
      const raw = mock.qs.filter((q) => q.raw);
      await fetch("/api/mix/ms", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rels: [...new Set(raw.map((q) => q.rel))] }) }).catch(() => {});
      msq = raw.map((q) => ({ rel: q.rel, num: q.num }));
    }
    const args = { system: system(EXAMINER), effort: "high", fromFile, images, msq,
      library: libReq(`${p.p} grade thresholds boundaries examiner report common errors`, ["Grade thresholds", "Examiner report"], { k: 6 }), prompt };
    const r = await getJSON({ ...args, schema: MOCK_RESULT, work: {} });
    // MCQ with a known answer is marked by the app, not the AI.
    if (mock.qs) for (const q of r.questions) { const src = mock.qs.find((x, i) => String(x.number || i + 1) === String(q.number)); if (src?.kind === "mcq" && src.pick != null && src.correct != null && !mock.paper) q.awarded = src.pick === src.correct ? src.marks : 0; }
    // The app adds up the marks itself, and nothing can score more than it is worth.
    for (const q of r.questions) { const src = mock.qs?.find((x, i) => String(x.number || i + 1) === String(q.number)); if (src) q.max = src.marks; q.awarded = clampMark(q.awarded, q.max); }
    r.max = Math.max(mock.qs ? mock.qs.reduce((a, q) => a + q.marks, 0) : p.marks, r.questions.reduce((a, q) => a + q.awarded, 0));
    r.total = r.questions.reduce((a, q) => a + q.awarded, 0);
    const view = (dc) => { const pct = r.max ? Math.round((r.total / r.max) * 100) : 0; box.innerHTML = mockLabel() + `<div class="box"><div class="score">${r.total} / ${r.max}</div><p><b>${pct}%</b> · estimated grade <b>${esc(r.grade)}</b> · time used ${used} of ${p.min} min</p>
      ${dcPaperHTML(dc)}<p class="muted">${esc(r.gradeNote)}</p><div class="md">${md(r.summary)}</div>
      ${r.tips.length ? `<h3>Examiner tips</h3><ul>${r.tips.map((t) => `<li>${mdInline(t)}</li>`).join("")}</ul>` : ""}
      ${fromFile ? `<p><a href="${fileURL(fromFile)}" target="_blank" rel="noopener">Open the paper</a></p>` : ""}</div>
      <h3>Question by question</h3>${r.questions.map((q) => `<div class="q"><h4>${esc(q.number)} · ${esc(q.topic)} · <b>${q.awarded}/${q.max}</b></h4><div class="md">${md(q.feedback)}</div>${q.dc ? `<p class="muted small">Double check: ${mdInline(q.dc)}</p>` : ""}</div>`).join("")}
      ${dc ? '<button type="button" id="mkAgain">Sit another paper</button>' : ""}`; };
    view(null);
    const dc = await checkPaper(args, r);
    const pct = r.max ? Math.round((r.total / r.max) * 100) : 0;
    for (const q of r.questions) { record(q.topic, q.awarded, q.max, "mock"); if (q.awarded < q.max && mock.qs) { const src = mock.qs.find((x, i) => String(x.number || i + 1) === String(q.number)); if (src) { missedCard(src, mock.qs, q.feedback); addMistake({ ...src, question: withStem(src, mock.qs), answer: src.kind === "mcq" ? src.options[src.pick] : src.answer, why: q.feedback }); } } }
    if (mock.pendId) local.set("pendingMocks", local.get("pendingMocks", []).filter((y) => y.id !== mock.pendId));
    saved.progress.push({ k: ctx().key, t: "MOCK: " + p.p, s: r.total, m: r.max, src: "mockpaper", d: Date.now(), g: r.grade, dc: dc.checked ? 1 : 0 }); persist("progress");
    view(dc); void pct;
  } catch (e) {
    $("mkMarking")?.remove(); $("mkErr").textContent = "Marking failed: " + e.message + ". Your answers are still here, so you can try again.";
    box.insertAdjacentHTML("afterbegin", '<button type="button" id="mkRetry">Try marking again</button>');
    $("mkRetry").addEventListener("click", () => { $("mkRetry").remove(); mock.marking = false; finishMock(); });
    return;
  }
  $("mkAgain").addEventListener("click", () => { mock = null; $("mockRun").innerHTML = ""; $("mockSetup").style.display = ""; renderMockSetup(); });
}
onShow.mock = () => { if (!mock) renderMockSetup(); };

// ================= By topic =================
// Every open past-paper question on a topic, from the ready-made question index. Each one is shown as a picture of the
// printed question, cut out of the board's own PDF as it scrolls into view.
const TP_STEP = 5;
let tp = null;   // { q, all, list, shown }
const tpEye = new IntersectionObserver((es) => es.forEach((e) => { if (!e.isIntersecting) return; tpEye.unobserve(e.target); tpShot(e.target); }), { rootMargin: "500px" });
function tpShot(el) {
  const q = tp?.list[+el.dataset.i]; if (!q) return;
  questionShots(q).then((s) => { if (!s.length) throw new Error("empty"); el.innerHTML = shotsHTML(s, q.label); })
    .catch(() => { el.innerHTML = `<p class="muted">Couldn't load the picture. <a href="${fileURL(q.rel, q.page)}" target="_blank" rel="noopener">Open the original paper (page ${q.page})</a></p>`; });
}
// Before a search: the syllabus's own topics as buttons.
function tpTopics() {
  if (tp) return; const l = getTopics() || [];
  $("tpHits").innerHTML = l.length ? `<div class="tpchips">${l.map((t) => `<button type="button" class="ghost small" data-tt="${esc(t.name)}">${esc(t.name)}</button>`).join("")}</div>` : "";
}
onShow.topic = tpTopics;
function tpReset() { tpEye.disconnect(); tp = null; tpTopics(); $("tpErr").textContent = ""; $("tpBar").hidden = true; }
async function tpFind() {
  const q = $("tpQ").value.trim(); if (!q) { $("tpErr").textContent = "Pick a topic or type one first."; return; }
  tpReset(); busy($("tpGo"), true, "Finding questions…"); const key = ctx().key;
  try {
    const r = await fetch("/api/pp/topic", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: ctx().code, m: allPattern(), q, prefer: prefVersion() }) }), j = await r.json(); if (!r.ok) throw new Error(j.error);
    if (key !== ctx().key) return;
    if (!j.indexed) throw new Error("There's no list of past-paper questions for this subject yet. Use Practice instead.");
    if (!j.items.length) { $("tpHits").innerHTML = `<p class="muted">No open past-paper question matches "${esc(q)}". Pick a topic from the list, or try one key word.</p>`; return; }
    tp = { q, all: j.items, list: [], shown: 0 };
    $("tpYear").innerHTML = '<option value="">All years</option>' + [...new Set(j.items.map((x) => x.year))].sort((a, b) => b - a).map((y) => `<option value="${y}">${y}</option>`).join("");
    $("tpKind").value = ""; $("tpKind").parentElement.hidden = new Set(j.items.map((x) => x.mcq)).size < 2; $("tpBar").hidden = false; tpDraw();
  } catch (e) { $("tpErr").textContent = e.message; }
  finally { busy($("tpGo"), false); }
}
function tpDraw() {
  tpEye.disconnect(); const y = $("tpYear").value, k = $("tpKind").value;
  tp.list = tp.all.filter((q) => (!y || q.year === +y) && (!k || q.mcq === (k === "m"))); tp.shown = 0;
  const ys = tp.list.map((q) => q.year), lo = Math.min(...ys), hi = Math.max(...ys);
  $("tpHits").innerHTML = tp.list.length ? `<p class="muted">${tp.list.length} question${tp.list.length > 1 ? "s" : ""} on ${esc(tp.q)}, ${lo === hi ? "from " + lo : `from ${lo} to ${hi}`}. The ones mostly about this topic come first.</p><div id="tpList"></div><div class="row"><button type="button" class="ghost" id="tpMore">Show more</button></div>` : '<p class="muted">None for these choices. Try another year or type.</p>';
  $("tpPractise").disabled = $("tpPdf").disabled = !tp.list.length; if (tp.list.length) tpMore();
}
function tpMore() {
  const from = tp.shown, next = tp.list.slice(from, from + TP_STEP); tp.shown += next.length;
  $("tpList").insertAdjacentHTML("beforeend", next.map((q, i) => `<div class="tile q tpq"><div class="cardhead"><span><b>${esc(q.label)}</b> <span class="muted">${q.marks} mark${q.marks > 1 ? "s" : ""}</span></span><a class="small" href="${fileURL(q.rel, q.page)}" target="_blank" rel="noopener">Open the paper</a></div>
    <div class="shot" data-i="${from + i}"><p class="muted"><span class="spin"></span>Loading the question as printed…</p></div>
    <div class="row"><button type="button" class="ghost small" data-ms="${from + i}">Show the mark scheme</button></div><div class="msout"></div></div>`).join(""));
  $("tpList").querySelectorAll(".shot:not([data-on])").forEach((el) => { el.dataset.on = 1; tpEye.observe(el); });
  $("tpMore").hidden = tp.shown >= tp.list.length;
}
$("tpGo").addEventListener("click", tpFind);
$("tpQ").addEventListener("keydown", (e) => { if (e.key === "Enter") tpFind(); });
$("tpQ").addEventListener("change", () => { if ((getTopics() || []).some((t) => t.name === $("tpQ").value.trim())) tpFind(); });   // picked from the list
$("tpYear").addEventListener("change", () => tp && tpDraw()); $("tpKind").addEventListener("change", () => tp && tpDraw());
$("tpHits").addEventListener("click", async (e) => {
  if (e.target.id === "tpMore") return tpMore();
  const tt = e.target.closest("[data-tt]"); if (tt) { $("tpQ").value = tt.dataset.tt; return tpFind(); }
  const b = e.target.closest("[data-ms]"); if (!b || !tp) return; const q = tp.list[+b.dataset.ms], out = b.closest(".tpq").querySelector(".msout");
  if (out.innerHTML) { out.innerHTML = ""; b.textContent = "Show the mark scheme"; return; }
  busy(b, true, "Getting the mark scheme…"); try { out.innerHTML = msBlock(await ppOfficial(q)); busy(b, false); b.textContent = "Hide the mark scheme"; out.querySelector("details").open = true; } catch (err) { busy(b, false); out.innerHTML = `<p class="err">${esc(err.message)}</p>`; }
});
// The questions on screen, as a printable paper (the browser's "Save as PDF").
$("tpPdf").addEventListener("click", async () => {
  const w = window.open("", "_blank"); if (!w) { toast("Allow pop-ups for this page to save the PDF."); return; }
  w.document.write('<p style="font:16px sans-serif;padding:24px">Preparing your questions… this can take a few seconds.</p>');
  const list = tp.list.slice(0, Math.max(tp.shown, 10)), shots = []; busy($("tpPdf"), true, "Preparing…");
  for (const q of list) shots.push(await questionShots(q, true).catch(() => null));
  busy($("tpPdf"), false); if (w.closed) return;
  const body = list.map((q, i) => `<section><div class="qh"><b>${i + 1}</b><span>${esc(q.label)}</span><span class="mk">[${q.marks} mark${q.marks > 1 ? "s" : ""}]</span></div>${shots[i]?.length ? shotsHTML(shots[i], q.label) : `<p>See the original paper, page ${q.page}: ${esc(location.origin + fileURL(q.rel, q.page))}</p>`}</section>`).join("");
  w.document.open(); w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(tp?.q || "Topic")} questions, ${esc(ctx().label)}</title><style>@page{size:A4;margin:10mm 9mm}body{font:12pt/1.5 "Segoe UI",Arial,sans-serif;color:#111;max-width:800px;margin:auto;padding:16px}@media print{body{max-width:none;padding:0}.noprint{display:none}}h1{font-size:18pt;margin:0}section{margin:0 0 20px}.qh{display:flex;gap:10px;border-bottom:1px solid #999;margin:0 0 8px;break-after:avoid}.mk{margin-left:auto;font-weight:600}img{display:block;width:100%;height:auto;break-inside:avoid}section:first-of-type .qh+img{width:auto;max-width:100%;max-height:232mm}</style></head><body>
<h1>${esc(tp?.q || "")}</h1><p>${esc(ctx().label)} · ${list.length} past-paper questions. © the exam board; for private practice only. <button class="noprint" onclick="print()">Print or save as PDF</button></p>${body}</body></html>`); w.document.close();
  Promise.all([...w.document.images].map((i) => i.complete || new Promise((r) => (i.onload = i.onerror = r)))).then(() => setTimeout(() => w.print(), 300));
});
// Answer these questions one at a time in Practice, marked with the official mark scheme.
$("tpPractise").addEventListener("click", async () => {
  if (!tp) return; const seen = new Set(seenList()), pick = [...tp.list.filter((q) => !seen.has(q.id)), ...tp.list.filter((q) => seen.has(q.id))].slice(0, 10);
  busy($("tpPractise"), true, "Getting questions…"); $("tpErr").textContent = "";
  try {
    const r = await fetch("/api/pp/practice", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: ctx().code, m: allPattern(), ids: pick.map((q) => q.id) }) }), j = await r.json(); if (!r.ok) throw new Error(j.error);
    const qs = pick.map((p) => j.questions.find((q) => q.id === p.id)).filter(Boolean); if (!qs.length) throw new Error("Couldn't load these questions. Try again in a minute.");
    if (run) ppReset(); show("pp");
    run = { n: qs.length, qs: qs.map((q) => ({ ...q, raw: true })), i: 0, res: [], deferred: false, examMode: false, end: 0, timed: false, t: null, repeat: false, adapt: false, pool: [], passed: [] };
    $("ppSetup").hidden = true; $("ppLead").textContent = "Practice session: " + tp.q; renderPP();
  } catch (e) { $("tpErr").textContent = e.message; }
  busy($("tpPractise"), false);
});

// ================= Mark my work =================
let mImgs = [], mSrc = [], mLast = null;
$("mOut").addEventListener("click", async (e) => {
  const b = e.target.closest("#mModel"); if (!b || !mLast) return; busy(b, true, "Writing a model answer…");
  try { $("mModelOut").innerHTML = await modelAnswerHTML({ question: mLast.question || "(the question is in the photos)", marks: mLast.marks, markScheme: "", answer: mLast.answer || "(my answer is in the photos)", images: mLast.imgs }); }
  catch (err) { $("mModelOut").innerHTML = `<p class="err">${esc(err.message)}</p>`; }
  busy(b, false);
});
$("mPhoto").addEventListener("click", () => $("mFile").click());
$("mFile").addEventListener("change", async (e) => { mImgs.push(...await readImages(e.target.files)); e.target.value = ""; thumbs($("mThumbs"), mImgs); });
$("mGo").addEventListener("click", async () => {
  const q = $("mQ").value.trim(), a = $("mA").value.trim(), marks = +$("mMarks").value || 6;
  $("mErr").textContent = ""; if (!a && !mImgs.length) { $("mErr").textContent = "Add your answer or a photo of it."; return; }
  const fresh = mImgs.filter((i) => !i.read); if (fresh.length) {   // read the handwriting first, so the student can fix anything misread
    busy($("mGo"), true, "Reading your handwriting…");
    try { const t = await readHandwriting(fresh); fresh.forEach((i) => (i.read = true)); $("mA").value = (a ? a + "\n" : "") + t;
      const out = $("mOut"); out.style.display = "block"; out.innerHTML = "<p><b>Check what we read from your writing</b> in the answer box. Fix anything we got wrong, then press <b>Mark it</b> again.</p>"; }
    catch (e) { $("mErr").textContent = e.message; }
    busy($("mGo"), false); return;
  }
  const out = $("mOut"); out.style.display = "block"; out.innerHTML = '<span class="spin"></span>Marking like an examiner…'; mSrc = [];
  busy($("mGo"), true, "Marking…");
  const text = `${q ? `Question (${marks} marks):\n${q}` : `The question is in the photo(s). It is worth ${marks} marks.`}\n\n${a ? `My answer:\n${a}` : "My answer is in the photo(s)."}
\nMark my work exactly as a ${ctx().board} examiner would. If there is handwritten working, read it carefully and go through it line by line.
Start with "Score: X/${marks}" on its own line. Then:
1. Line-by-line marking: quote or describe each line of my working and the mark it earns, using the board's mark types (M1 method, A1 accuracy, B1 independent, or the marking points for science and essays), including follow-through and where I lost marks.
2. A model full-mark answer.
3. One clear fix: quote my own words in quotation marks and say exactly what would have earned the next mark. For long answers marked by levels, say which level I reached.
End with a line "Topic: <syllabus topic>".`;
  try {
    const t = await streamChat({ work: { a }, effort: "high", library: q ? libReq(q, ["Mark scheme", "Examiner report", "Question paper"], { tips: true }) : null, onSources: (s) => { mSrc = s; }, system: system(EXAMINER),
      messages: [{ role: "user", content: mImgs.length ? [...imgBlocks(mImgs), { type: "text", text }] : text }], onText: (t) => { out.innerHTML = md(t) + srcHTML(mSrc); } });
    out.insertAdjacentHTML("beforeend", calcNote(t + "\n"));
    mLast = { question: q, answer: a, marks, imgs: mImgs.slice(), text: t };
    $("mOut").insertAdjacentHTML("beforeend", `<div class="row noprint" style="margin-top:10px"><button type="button" class="ghost small" id="mModel">Compare with a model answer</button>${speakBtn()}</div><div id="mModelOut"></div>`);
    let sc = scoreOf(t);
    if (sc) { $("mOut").insertAdjacentHTML("beforeend", '<p class="muted" id="mDC"><span class="spin"></span>Checking: a second examiner is marking this too…</p>');
      const dc = await checkMark({ question: q || "(in the photos)", markScheme: "", answer: a || "(in the photos)", marks: sc[1], got: sc[0], images: mImgs, first: t });
      $("mDC").outerHTML = `<div class="md">${md(dc.note + (dc.changed ? `\n\n**Final mark: ${dc.got}/${sc[1]}**` : ""))}</div>`; sc = [dc.got, sc[1]]; }
    if (sc) { record(topicOf(t) || ctx().topic, sc[0], sc[1], "mark"); if (sc[0] < sc[1]) addMistake({ question: q || "(question in your photo)", answer: a || "(answer in your photo)", marks, got: sc[0], markScheme: (t.split(/model full-mark answer/i)[1] || "").slice(0, 1500), topic: topicOf(t) || ctx().topic, kind: q ? "written" : "photo", options: [], explanation: "" }); if (sc[0] < sc[1] && q) addCard(q, "Model answer and marking points: see your marked answer.\n\n" + t.split(/model full-mark answer/i)[1]?.slice(0, 1200) || "", "missed"); }
  } catch (e) { out.style.display = "none"; $("mErr").textContent = e.message; }
  busy($("mGo"), false);
});

// ================= Flashcards with spaced repetition =================
const BOX_DAYS = [0, 1, 3, 7, 14, 30, 60, 120];
const CARD_SCHEMA = { type: "object", additionalProperties: false, required: ["cards"], properties: { cards: { type: "array", items: {
  type: "object", additionalProperties: false, required: ["front", "back"], properties: { front: { type: "string" }, back: { type: "string" } } } } } };
let review = [], ri = 0, flip = false;
const myCards = () => saved.deck.filter((c) => c.k === ctx().key);
function renderDeck() {
  const cards = myCards(), due = cards.filter((c) => c.due <= Date.now());
  $("deckStats").innerHTML = `<div><b>${due.length}</b>due now</div><div><b>${cards.length}</b>cards for this subject</div><div><b>${cards.filter((c) => c.box >= 4).length}</b>well learnt</div><div><b>${cards.filter((c) => c.origin === "missed").length}</b>from questions you missed</div>`;
  $("fReview").disabled = !due.length; $("fReview").textContent = due.length ? `Review ${due.length} due card${due.length > 1 ? "s" : ""}` : "Nothing due right now";
}
// A later part of an exam question, like 2(b), needs the start of question 2, where the shared text, table or diagram is.
function withStem(q, all) {
  const n = (String(q.number || "").match(/^\d+(?=\s*[(a-z])/i) || [])[0], first = n && all.find((x) => (String(x.number || "").match(/^\d+/) || [])[0] === n);
  return !first || first === q || q.raw || q.kind === "mcq" ? q.question : `**Question ${n} starts:** ${first.question}\n\n**Part ${q.number}:** ${q.question}`;
}
// A question missed in a mock, kept with everything it needs: its start, its options, or where to find its picture.
function missedCard(q, all, feedback) {
  const extra = q.kind === "mcq" && q.options?.length ? { options: q.options, correct: q.correct } : q.raw ? { shot: { rel: q.rel, num: q.num, page: q.page, endPage: q.endPage }, source: q.source } : {};
  addCard(withStem(q, all), [q.markScheme, q.explanation, !q.markScheme && !q.explanation ? feedback : ""].filter(Boolean).join("\n\n"), "missed", extra);
}
// Cards saved before 3.17.1 lost their options, but the mistake notebook kept them.
function cardExtras(c) {
  if (c.options || c.shot || c.origin !== "missed") return c;
  const m = saved.mistakes.find((x) => x.k === c.k && x.question === c.front && x.kind === "mcq" && x.options?.length);
  return m ? { ...c, options: m.options, correct: m.correct } : c;
}
// Older cards from real papers kept only the words. The mistake notebook knows the exam session and question number, so the
// question can be found again: it must match word for word. What's found is saved on the card.
const sameWords = (t, num) => String(t || "").replace(new RegExp(`^\\s*${num}\\s+`), "").replace(/[^a-z]/gi, "").slice(0, 300);   // letters only: powers and units are tidied when shown
async function findShot(c) {
  if (c.shot || c.options || c.origin !== "missed" || c.noShot) return null;
  const m = saved.mistakes.find((x) => x.k === c.k && x.question === c.front && x.kind !== "mcq"), [, label, num] = String(m?.source || "").match(/^(.*\d{4}.*), Q(\d+)$/) || []; if (!label) return null;
  const code = ctx().code, all = [];
  for (const pat of new Set(papers().map((p) => p.m).filter(Boolean))) { const r = await fetch(`/api/pp/papers?code=${encodeURIComponent(code)}&m=${encodeURIComponent(pat)}`); if (r.ok) all.push(...(await r.json()).papers.filter((x) => x.label === label)); }
  for (const name of new Set(all.map((x) => x.name))) {
    const r = await fetch("/api/pp/question", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, name, num }) }); if (!r.ok) continue;
    const q = await r.json(); if (sameWords(q.text, num) !== sameWords(c.front, num)) continue;
    Object.assign(c, { shot: { rel: q.rel, num: q.num, page: q.page, endPage: q.endPage }, source: m.source }); persist("deck"); return c.shot;
  }
  if (all.length) { c.noShot = 1; persist("deck"); }
  return null;
}
const cardOpts = (c) => (c.options ? `<div class="copts">${c.options.map((o, j) => `<div><b>${String.fromCharCode(65 + j)}.</b> ${mdInline(o)}</div>`).join("")}</div>` : "");
const cardBack = (c) => (c.options && c.correct >= 0 ? `**${String.fromCharCode(65 + c.correct)}**. ${c.options[c.correct] ?? ""}\n\n` : "") + (c.back || "").trim();
const lacksFigure = (c) => c.origin === "missed" && !c.options && !c.shot && !/\|\s*:?-{2,}|```(graph|svg)|\n\s*A\. /.test(c.front) &&
  /\b(rows?|columns?) (of|in) the table|\b(shown|in|from|using|on) the (table|diagram|graph|figure|circuit)\b|\b(table|diagram|graph|figure|circuit)\b[^.?]{0,25}\b(shows?|shown|below|above)\b/i.test(c.front);
// The picture (or mark scheme) of a real past-paper question. The online app forgets papers after a while, so it may have to load the paper again.
async function withPaper(shot, get) {
  try { return await get(); }
  catch (e) {
    const [, code, name] = String(shot.rel).match(/^Online\/([^/]+)\/(.+)$/) || []; if (!name) throw e;
    const r = await fetch("/api/pp/pair", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, name }) }); if (!r.ok) throw e;
    return get();
  }
}
function renderCard() {
  $("fNote").innerHTML = "";
  if (ri >= review.length) { $("fBox").style.display = "block"; $("fCard").className = "card"; $("fCard").textContent = "All done for now! Cards come back when they're due."; $("fPos").textContent = ""; $("fBtns").style.visibility = "hidden"; renderDeck(); return; }
  $("fBox").style.display = "block"; $("fBtns").style.visibility = flip ? "visible" : "hidden"; const c = cardExtras(review[ri]);
  $("fCard").className = "card md" + (flip ? " back" : "");
  $("fCard").innerHTML = flip ? `<div>${md(cardBack(c) || "No answer was saved with this question.")}</div>` : c.shot ? `<div><div class="rawq" style="text-align:left">${esc(c.front)}</div></div>` : `<div>${md(c.front)}${cardOpts(c)}</div>`;
  const was = review[ri];
  if (!flip && !c.shot) findShot(was).then((s) => { if (s && review[ri] === was && !flip) renderCard(); }).catch(() => {});
  if (c.shot && flip) {   // the official mark scheme, straight from the paper's own
    const at = ri, q = { ...c.shot }; $("fNote").textContent = "Getting the official mark scheme…";
    withPaper(c.shot, () => ppOfficial(q)).then((a) => { if (ri !== at || !flip) return; $("fNote").textContent = a.ms ? "Official mark scheme · " + (c.source || "") : "The official mark scheme for this question couldn't be found.";
      if (a.ms) $("fCard").innerHTML = `<div style="text-align:left">${a.letter ? `<p><b>Answer: ${esc(a.letter)}</b></p>` : ""}${c.back.trim() ? md(c.back.trim()) : ""}<div class="rawq">${esc(a.ms)}</div></div>`; })
      .catch(() => { if (ri === at && flip) $("fNote").textContent = "Couldn't get the official mark scheme just now."; });
  } else if (c.shot && !flip) {
    const at = ri, here = () => ri === at && !flip && review[ri]?.id === c.id;
    $("fNote").textContent = "Loading the question as printed…";
    withPaper(c.shot, () => questionShots(c.shot)).then((s) => { if (!here()) return; if (s.length) $("fCard").innerHTML = `<div>${shotsHTML(s, "Question from " + (c.source || "a past paper"))}</div>`; $("fNote").innerHTML = `<span style="flex:1">${esc(c.source || "")}</span>${s.length ? '<button type="button" class="ghost small" data-zoom>Make it bigger</button>' : ""}`; })
      .catch(() => { if (here()) $("fNote").textContent = `Couldn't load the picture of this question, so this is its text only.${c.source ? " It's from " + c.source + "." : ""}`; });
  } else if (!flip && lacksFigure(c)) $("fNote").innerHTML = `<span style="flex:1">This question mentions a table or picture that wasn't saved with it. If you can't answer it without that, remove the card.</span><button type="button" class="ghost small" id="fDrop">Remove card</button>`;
  $("fPos").textContent = `Card ${ri + 1} of ${review.length}` + (flip ? "" : " · tap the card (or press space) to see the answer");
}
function grade(how) {
  const c = review[ri]; if (!c || !flip) return;
  if (how === "again") { c.box = 0; c.due = Date.now() + 10 * 60000; review.push(c); }
  else if (how === "hard") { c.box = Math.max(1, c.box); c.due = Date.now() + Math.max(1, BOX_DAYS[c.box] / 2) * DAY; }
  else { c.box = Math.min(BOX_DAYS.length - 1, c.box + 1); c.due = Date.now() + BOX_DAYS[c.box] * DAY; record("Flashcards", 1, 1, "cards"); }
  if (how !== "got") record("Flashcards", 0, 1, "cards");
  persist("deck"); ri++; flip = false; renderCard();
}
$("fNote").addEventListener("click", (e) => { if (e.target.id !== "fDrop") return; const id = review[ri].id; saved.deck = saved.deck.filter((c) => c.id !== id); review = [...review.slice(0, ri), ...review.slice(ri).filter((c) => c.id !== id)]; persist("deck"); renderDeck(); renderCard(); });
$("fReview").addEventListener("click", () => { review = myCards().filter((c) => c.due <= Date.now()).sort((a, b) => a.due - b.due); ri = 0; flip = false; $("fList").innerHTML = ""; renderCard(); });
$("fCard").addEventListener("click", () => { if (ri < review.length) { flip = !flip; renderCard(); } });
$("fAgain").addEventListener("click", () => grade("again")); $("fHard").addEventListener("click", () => grade("hard")); $("fGot").addEventListener("click", () => grade("got"));
document.addEventListener("keydown", (e) => { if (!$("p-cards").classList.contains("on") || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) || $("fBox").style.display === "none" || document.activeElement.id === "fDrop") return;
  if (e.key === " ") { e.preventDefault(); $("fCard").click(); } if (flip && e.key === "1") grade("again"); if (flip && e.key === "2") grade("hard"); if (flip && e.key === "3") grade("got"); });
// Shortens text without cutting a formula in half.
const clip = (t, n) => { if (t.length <= n) return t; let s = t.slice(0, n); for (const [o, c] of [["\\(", "\\)"], ["\\[", "\\]"]]) if (s.lastIndexOf(o) > s.lastIndexOf(c)) s = s.slice(0, s.lastIndexOf(o)); return s.replace(/\n\s*\|[\s\S]*$/, "").trimEnd() + "…"; };
$("fManage").addEventListener("click", () => {
  const cards = myCards().sort((a, b) => a.due - b.due);
  $("fList").innerHTML = cards.length ? cards.map((c) => `<div class="file"><div class="md" style="flex:1">${md(clip(c.front, 220))}<span class="muted">Next: ${c.due <= Date.now() ? "now" : new Date(c.due).toLocaleDateString()} · level ${c.box}</span></div><button class="ghost small" type="button" data-del="${c.id}">Delete</button></div>`).join("") : '<p class="muted">No cards yet for this subject.</p>';
});
$("fList").addEventListener("click", (e) => { const b = e.target.closest("[data-del]"); if (!b) return; saved.deck = saved.deck.filter((c) => c.id !== b.dataset.del); persist("deck"); b.closest(".file").remove(); renderDeck(); });
// Adds what the AI wrote. If it wrote too few, or didn't answer, the app's own revision notes fill the gap (no AI request).
async function fillDeck(cards, want, topic) {
  let ai = 0, own = 0;
  for (const c of cards) if (c.front && c.back && addCard(c.front, c.back)) ai++;
  if (ai < want) for (const [f, b] of ownCards(await topicNotes(canonTopic(ctx().key, topic)).catch(() => []))) { if (ai + own >= want) break; if (addCard(f, b)) own++; }
  return { ai, own };
}
const nCards = (n) => `${n} card${n === 1 ? "" : "s"}`;
$("fGo").addEventListener("click", async () => {
  const topic = $("fTopic").value.trim() || ctx().topic, want = +$("fNum").value, say = (t, bad) => { $("fErr").className = bad ? "err" : "muted"; $("fErr").textContent = t; };
  say(""); if (!topic) return say("Type a topic first.", true);
  busy($("fGo"), true, "Making cards…"); say("The AI can take a minute or two. Keep this page open.");
  let cards = [], err = null;
  try { cards = (await getJSON({ system: system(), schema: CARD_SCHEMA, effort: "low", partial: true, library: libReq(topic + " definition", ["Syllabus", "Mark scheme", "Book", "Document"], { k: 6 }), prompt:
    `Make ${want} flashcards on "${topic}" for this syllabus: key definitions (worded as the mark scheme wants), equations with units, key facts and processes. Front: a short prompt or question. Back: the exact answer a student should learn, at most 3 lines.` })).cards || []; }
  catch (e) { err = e; }
  const { ai, own } = await fillDeck(cards, want, topic); renderDeck();
  if (!ai && !own) say(err ? err.message : "You already have these cards. Try a more exact topic.", !!err);
  else if (!ai) say(`${err ? "The AI didn't answer" : "The AI had nothing new"}, so ${nCards(own)} from the app's own revision notes ${own === 1 ? "was" : "were"} added instead.${err ? " What went wrong: " + err.message : ""}`);
  else say(`Added ${nCards(ai + own)}${own ? ` (${own} from the app's own revision notes)` : ""}. They're due now.${ai + own < want ? ` The AI stopped before all ${want}, so press the button again if you want more.` : ""}`);
  busy($("fGo"), false);
});
onShow.cards = renderDeck;

// ================= Formula and definition sheets =================
function specFile() {
  return libFiles.filter((f) => f.type === "Syllabus" && forSubject(f) && !/update/i.test(f.name)).sort((a, b) => b.name.localeCompare(a.name))[0];
}
function showSheet() { const s = local.get("sheet:" + ctx().key, ""); $("shOut").innerHTML = s ? md(s) : '<p class="muted">No sheet yet for this subject.</p>'; }
$("shGo").addEventListener("click", async () => {
  if (!libFiles.length) await loadLibFiles();
  const spec = specFile(), what = { both: "all formulas and equations (with units and what each symbol means) and all key definitions", formulas: "all formulas and equations, with units and what each symbol means", defs: "all key definitions, worded exactly as the mark schemes want", facts: "the key facts, processes and diagrams-in-words students must learn" }[$("shType").value];
  const topic = $("shTopic").value.trim();
  $("shErr").textContent = spec ? `Using ${spec.name}` : officialTopics() ? "Made by the AI from the official topic list for your units. Check exact wording against your textbook." : "Made by the AI from its own knowledge of the syllabus. Check exact wording against your textbook."; $("shErr").className = "muted";
  const out = $("shOut"); out.innerHTML = '<span class="spin"></span>Writing your sheet…'; busy($("shGo"), true, "Writing…");
  try {
    const t = await streamChat({ system: system(), fromFile: spec?.rel, effort: "medium", messages: [{ role: "user", content:
      `Make a revision sheet of ${what} for ${topic ? `the topic "${topic}"` : "the whole syllabus"}. Organise it under the syllabus's own topic headings, in its order. Mark Extended/Supplement or A2-only content clearly. Say which formulas are given on the exam's formula/data sheet and which must be learnt, if the syllabus says. Be complete but compact; use tables where it helps.` }],
      onText: (x) => { out.innerHTML = md(x); } });
    saveText("sheet", t);
  } catch (e) { $("shErr").textContent = e.message; showSheet(); }
  busy($("shGo"), false);
});
$("shPrint").addEventListener("click", () => window.print());
onShow.sheets = async () => { showSheet(); if (!libFiles.length) await loadLibFiles(); const s = specFile(); $("shErr").textContent = s ? `Will use ${s.name} from your Library.` : ""; };

// ================= Essay coach =================
const wc = () => { const n = ($("esText").value.trim().match(/\S+/g) || []).length; $("esCount").textContent = `(${n} words)`; };
$("esText").addEventListener("input", wc);
$("esGo").addEventListener("click", async () => {
  const text = $("esText").value.trim(), marks = +$("esMarks").value || 25; $("esErr").textContent = "";
  if (text.split(/\s+/).length < 30) { $("esErr").textContent = "Paste at least a paragraph of your writing."; return; }
  const out = $("esOut"); out.style.display = "block"; out.innerHTML = '<span class="spin"></span>Reading your writing…'; busy($("esGo"), true, "Reading…");
  let src = [];
  try {
    const t = await streamChat({ work: { a: text }, effort: "high", onSources: (s) => { src = s; }, system: system("You are an experienced senior examiner for this English qualification."),
      library: libReq(`${$("esType").value} assessment criteria level descriptors marking grid writing`, ["Mark scheme", "Syllabus", "Examiner report"], { k: 8, tips: true }),
      messages: [{ role: "user", content: `Task type: ${$("esType").value}\nTask: ${$("esTask").value || "(not given)"}\nMarks available: ${marks}\n\nMy writing:\n${text}\n\n
Assess this using the board's real assessment objectives and level/band descriptors for this kind of task (quote them from the mark scheme excerpts when given). Start with "Score: X/${marks}" on its own line, then:
1. The level/band for each assessment objective (e.g. content and structure; style and accuracy), with the descriptor it matches and why.
2. Three strengths, quoting my writing.
3. The three changes that would move me up a band, each with a quoted sentence of mine rewritten to show how.
4. Spelling, punctuation and grammar errors to fix (list them).
End with a line "Topic: ${$("esType").value}".` }],
      onText: (x) => { out.innerHTML = md(x); } });
    out.innerHTML = md(t) + srcHTML(src);
    const sc = scoreOf(t); if (sc) record($("esType").value, sc[0], sc[1], "essay");
  } catch (e) { out.style.display = "none"; $("esErr").textContent = e.message; }
  busy($("esGo"), false);
});

// ================= Coding practice =================
const CODE_SCHEMA = { type: "object", additionalProperties: false, required: ["title", "task", "starter", "tests", "hint", "topic"], properties: {
  title: { type: "string" }, task: { type: "string" }, starter: { type: "string" }, hint: { type: "string" }, topic: { type: "string" },
  tests: { type: "array", items: { type: "object", additionalProperties: false, required: ["input", "output"], properties: { input: { type: "string" }, output: { type: "string" } } } } } };
let cdTask = null, pyodide = null;
async function loadPy() {
  if (pyodide) return pyodide;
  await new Promise((ok, bad) => { const s = document.createElement("script"); s.src = "https://cdn.jsdelivr.net/pyodide/v0.26.4/full/pyodide.js"; s.onload = ok; s.onerror = () => bad(new Error("Couldn't load Python (needs internet the first time).")); document.head.append(s); });
  pyodide = await window.loadPyodide(); return pyodide;
}
async function runPy(code, input) {
  const py = await loadPy();
  py.globals.set("__src", code); py.globals.set("__inp", input);
  try {
    return await py.runPythonAsync(`
import sys, io, builtins
__out = io.StringIO()
__lines = iter(__inp.split("\\n"))
def __input(prompt=""):
    try: return next(__lines)
    except StopIteration: raise EOFError("The program asked for more input than the test gives")
__old = sys.stdout, builtins.input
sys.stdout = __out; builtins.input = __input
try:
    exec(__src, {"__name__": "__main__"})
    __res = __out.getvalue()
except BaseException as e:
    __res = __out.getvalue() + "\\nERROR: " + type(e).__name__ + ": " + str(e)
finally:
    sys.stdout, builtins.input = __old
__res`);
  } catch (e) { return "ERROR: " + e.message; }
}
function renderCode() {
  const t = cdTask, py = $("cdLang").value === "python";
  $("cdTask").innerHTML = `<div class="box"><h3 style="margin-top:0">${esc(t.title)}</h3><div class="md">${md(t.task)}</div>
    ${t.tests.length ? `<details><summary class="muted">Example tests (${t.tests.length})</summary>${t.tests.slice(0, 2).map((x) => `<pre class="out">Input:\n${esc(x.input)}\nExpected output:\n${esc(x.output)}</pre>`).join("")}</details>` : ""}</div>
    <textarea class="code" id="cdCode" spellcheck="false">${esc(t.starter)}</textarea>
    <div class="row" style="margin-top:8px">${py ? '<button type="button" id="cdRun">Run tests</button>' : ""}<button type="button" class="ghost" id="cdCheck">Check with tutor</button><button type="button" class="ghost" id="cdHint">Hint</button></div>
    <div id="cdOut"></div>`;
  const ta = $("cdCode");
  ta.addEventListener("keydown", (e) => { if (e.key === "Tab") { e.preventDefault(); const s = ta.selectionStart; ta.setRangeText("    ", s, ta.selectionEnd, "end"); } });
  $("cdHint").addEventListener("click", () => { $("cdOut").innerHTML = `<div class="fb md">${md(t.hint)}</div>`; });
  $("cdRun")?.addEventListener("click", async () => {
    busy($("cdRun"), true, "Running…"); let pass = 0, html = "";
    try {
      for (const [i, x] of t.tests.entries()) {
        const got = await runPy(ta.value, x.input), ok = got.trim().replace(/\s+\n/g, "\n") === x.output.trim().replace(/\s+\n/g, "\n");
        if (ok) pass++;
        html += `<div class="q"><h4>Test ${i + 1}: <span class="${ok ? "pass" : "failt"}">${ok ? "passed" : "failed"}</span></h4>${ok ? "" : `<pre class="out">Input:\n${esc(x.input)}\nExpected:\n${esc(x.output)}\nYour output:\n${esc(got)}</pre>`}</div>`;
      }
      $("cdOut").innerHTML = `<p><b>${pass} of ${t.tests.length} tests passed.</b></p>` + html;
      record(t.topic, pass, t.tests.length, "code");
    } catch (e) { $("cdOut").innerHTML = `<p class="err">${esc(e.message)}</p>`; }
    busy($("cdRun"), false);
  });
  $("cdCheck").addEventListener("click", async () => {
    const out = $("cdOut"); out.innerHTML = '<div class="msg ai md"><span class="spin"></span>Reading your code…</div>'; busy($("cdCheck"), true, "Checking…");
    try { const r = await streamChat({ system: system("You are a programming examiner for this syllabus."), messages: [{ role: "user", content:
      `Task:\n${t.task}\n\nMy ${py ? "Python" : "pseudocode"}:\n\`\`\`\n${ta.value}\n\`\`\`\n\n${py ? "" : "Check it follows the board's pseudocode conventions exactly. "}Start with "Score: X/10". Say whether it solves the task, find bugs and edge cases it misses, comment on style and efficiency the way the mark scheme would, and show a corrected version.` }],
      onText: (x) => { out.firstElementChild.innerHTML = md(x); } });
      const sc = scoreOf(r); if (sc) record(t.topic, sc[0], sc[1], "code");
    } catch (e) { out.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
    busy($("cdCheck"), false);
  });
}
$("cdGo").addEventListener("click", async () => {
  const py = $("cdLang").value === "python"; $("cdErr").textContent = ""; busy($("cdGo"), true, "Writing a task…");
  try {
    cdTask = await getJSON({ system: system(), schema: CODE_SCHEMA, effort: "low", library: libReq(($("cdTopic").value || "programming") + " algorithm pseudocode", ["Question paper", "Syllabus"], { k: 4 }), prompt:
      `Write one ${$("cdLevel").value} ${py ? "Python" : "pseudocode"} programming task on "${$("cdTopic").value || "a typical exam skill"}" in the style of this syllabus's programming questions.
task: clear instructions in Markdown, saying exactly what input the program reads (with input()) and exactly what it prints. starter: ${py ? "a few lines of starter Python with comments" : "an empty pseudocode outline using the board's keywords"}.
tests: ${py ? "4 to 6 tests; input is the lines typed in (joined with \\n), output is the exact printed output" : "[] (pseudocode is checked by the tutor)"}. hint: one helpful hint. topic: the syllabus topic.` });
    renderCode();
  } catch (e) { $("cdErr").textContent = e.message; }
  busy($("cdGo"), false);
});

// ================= Exam countdown and plan =================
function renderExams() {
  const ps = papers();
  $("exPaper").innerHTML = ps.length ? ps.map((p, i) => `<option value="${i}">${esc(p.p)}</option>`).join("") : '<option value="-1">Whole subject</option>';
  const list = saved.exams.slice().sort((a, b) => a.date.localeCompare(b.date));
  $("exList").innerHTML = list.length ? list.map((x) => { const d = Math.ceil((new Date(x.date + "T09:00") - Date.now()) / DAY);
    return `<div class="file"><div><b>${esc(x.label)}</b><span class="muted">${esc(x.paper)} · ${new Date(x.date + "T12:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" })} · ${d > 0 ? d + " days to go" : d === 0 ? "today" : "done"}</span></div><button class="ghost small" type="button" data-ex="${x.id}">Remove</button></div>`; }).join("")
    : '<p class="muted">No exams added yet.</p>';
  renderCountdown(); try { renderTimetable(); renderGradeCalc(); } catch {}
}
function renderCountdown() {
  const next = saved.exams.filter((x) => new Date(x.date + "T23:59") >= Date.now()).sort((a, b) => a.date.localeCompare(b.date))[0];
  const el = $("countdown");
  if (!next) { el.innerHTML = "<b>Add exam dates</b>for a countdown"; return; }
  const d = Math.ceil((new Date(next.date + "T09:00") - Date.now()) / DAY);
  el.innerHTML = `<b>${d <= 0 ? "Today" : d + " day" + (d > 1 ? "s" : "")}</b>to ${esc(next.label)} ${esc(next.paper.split(":")[0])}`;
}
$("exAdd").addEventListener("click", () => {
  const date = $("exDate").value; if (!date) { $("exDate").focus(); return; }
  const p = papers()[+$("exPaper").value];
  saved.exams.push({ id: Math.random().toString(36).slice(2), k: ctx().key, label: ctx().label, paper: p ? p.p : "Exam", date, sess: $("exSess").value }); persist("exams"); renderExams(); renderSPlan();
});
$("exList").addEventListener("click", (e) => { const b = e.target.closest("[data-ex]"); if (!b) return; saved.exams = saved.exams.filter((x) => x.id !== b.dataset.ex); persist("exams"); renderExams(); renderSPlan(); });
$("countdown").addEventListener("click", () => show("plan"));
function weakTopics(k, n = 8) {
  const by = {};
  for (const r of saved.progress.filter((r) => r.k === k && !/^MOCK:|Flashcards/.test(r.t))) { const t = (by[canonTopic(k, r.t)] ||= { s: 0, m: 0, n: 0 }); t.s += r.s; t.m += r.m; t.n++; }
  return Object.entries(by).map(([t, v]) => ({ t, pct: Math.round((v.s / v.m) * 100), n: v.n })).sort((a, b) => a.pct - b.pct).slice(0, n);
}
$("pGo").addEventListener("click", async () => {
  const mine = saved.exams.filter((x) => x.k === ctx().key).sort((a, b) => a.date.localeCompare(b.date)); $("pErr").textContent = "";
  if (!mine.length) { $("pErr").textContent = "Add at least one exam date for this subject first."; return; }
  const weak = weakTopics(ctx().key);
  const out = $("pOut"); out.style.display = "block"; out.innerHTML = '<span class="spin"></span>Planning…'; busy($("pGo"), true, "Planning…");
  try { const t = await streamChat({ system: system(), messages: [{ role: "user", content:
    `Today is ${todayStr()}. My exams for this subject: ${mine.map((x) => `${x.paper} on ${x.date}`).join("; ")}. I can study it ${$("pHours").value} hours a week. ${$("pNotes").value}
${weak.length ? `My weakest topics from my marked work so far: ${weak.map((w) => `${w.t} (${w.pct}%)`).join(", ")}.` : "I have no marked work tracked yet."}
Make a week-by-week revision plan up to my exams that covers the whole current syllabus, gives extra time to my weakest topics, puts each paper's content before that paper's date, and leaves the final 2-3 weeks for timed past papers (name which papers to sit) and review. Use a Markdown table: Week (dates), Focus topics, Tasks. Then 5 short tips for this subject's exams.` }],
    onText: (x) => { out.innerHTML = md(x); } }); local.set("plan:" + ctx().key, t); }
  catch (e) { out.style.display = "none"; $("pErr").textContent = e.message; }
  busy($("pGo"), false);
});
onShow.plan = () => { renderExams(); renderSPlan(); const p = local.get("plan:" + ctx().key, ""); if (p) { $("pOut").style.display = "block"; $("pOut").innerHTML = md(p); } else $("pOut").style.display = "none"; };
// ================= Exam session planner =================
// A week-by-week plan built in code (no AI) from the student's own saved data: weak topics, open mistakes, topics not
// started, mocks and the target grade. Weakest topics and nearest exams come first, weak topics come back spaced out,
// mocks are regular, and the last days before each exam are lighter. Tasks are ticked off from real activity.
const SP_WD = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const spDate = (s) => new Date(s + "T12:00");
const spAdd = (s, n) => { const d = spDate(s); d.setDate(d.getDate() + n); return todayStr(d); };
const spWeekday = (s) => (spDate(s).getDay() + 6) % 7;   // 0 = Monday
const spDays = (a, b) => Math.round((spDate(b) - spDate(a)) / DAY);
function keyInfo(k) {
  for (const [b, B] of Object.entries(DATA)) for (const [l, L] of Object.entries(B.levels)) { const i = L.subjects.findIndex(([n, c]) => `${b}-${l}-${c || n}` === k); if (i >= 0) return { b, l, i, name: L.subjects[i][0], label: `${B.name.split(" ")[0]} ${L.name.replace(/ \(.*\)/, "")} ${L.subjects[i][0]}` }; }
  return null;
}
function goKey(k) { const x = keyInfo(k); if (x && k !== ctx().key) chooseSubject(x.b, x.l, x.i); return !!x; }
function seriesOf(dateStr) { const [y, m] = dateStr.split("-").map(Number); return `${y}-${m <= 2 ? "01" : m <= 3 ? "03" : m <= 6 ? "06" : m <= 10 ? "10" : "11"}`; }
function spTopicsFor(k, paperName) {
  const S = (window.SYLLABUS || {})[k], p = ((window.PAPERS || {})[k] || []).find((q) => q.p === paperName), uid = p ? unitId(p) : null;
  if (S) return S.topics.filter((t) => !uid || !t.u || t.u.includes(uid) || (t.a || []).includes(uid)).map((t) => t.n);
  return (local.get("topics:" + k, null) || []).map((t) => t.name);
}
function spStats(k) {
  const by = {};
  for (const r of saved.progress.filter((r) => r.k === k && !/^MOCK:/.test(r.t) && r.src !== "cards")) { const t = (by[canonTopic(k, r.t)] ||= { s: 0, m: 0, n: 0 }); t.s += r.s; t.m += r.m; t.n++; }
  return by;
}
function buildSPlan(cfg, today = todayStr()) {
  const exams = saved.exams.filter((x) => x.date > today && seriesOf(x.date) === cfg.series && keyInfo(x.k)).sort((a, b) => a.date.localeCompare(b.date));
  if (!exams.length) return { cfg, made: Date.now(), from: today, exams: [], tasks: [] };
  const slots = Math.max(1, Math.round(cfg.min / 30)), last = exams.at(-1).date, end = spAdd(today, Math.min(spDays(today, last), 200));
  const targets = (window.MYPLAN || {}).targets || {};
  // Every (subject, topic) the exams cover, with how much it needs work.
  const items = [], mocks = [], fixes = {};
  for (const x of exams) {
    const st = spStats(x.k), code = x.k.split("-").pop(), high = /^(A\*|9|8)$/.test(targets[code] || "");
    for (const t of spTopicsFor(x.k, x.paper).length ? spTopicsFor(x.k, x.paper) : ["Whole syllabus"]) {
      let it = items.find((i) => i.k === x.k && i.topic === t);
      if (!it) { const s = st[t], pct = s && s.m ? Math.round((s.s / s.m) * 100) : null; it = { k: x.k, topic: t, pct, need: pct == null ? 0.7 : Math.max(0.15, (100 - pct) / 100) + (pct < 50 ? 0.2 : 0) + (high && pct < 85 ? 0.15 : 0), exam: x.date, last: null, n: 0 }; items.push(it); }
      if (x.date < it.exam) it.exam = x.date;
    }
    mocks.push({ k: x.k, paper: x.paper, exam: x.date, min: (((window.PAPERS || {})[x.k] || []).find((p) => p.p === x.paper) || {}).min || 60 });
    fixes[x.k] = saved.mistakes.filter((m) => m.k === x.k && !m.fixed).length;
  }
  const tasks = [], fixLast = {}, mockLast = {};
  for (let d = today; d < end; d = spAdd(d, 1)) {
    if (!cfg.days[spWeekday(d)]) continue;
    const soon = exams.filter((x) => x.date > d), near = soon.filter((x) => spDays(d, x.date) <= 2);
    if (!soon.length) break;
    if (exams.some((x) => x.date === d)) continue;   // exam days are for the exam
    let cap = near.length ? Math.max(1, Math.ceil(slots / 2)) : slots; const day = [];
    // Lighter final days: a calm review of each paper that is one or two days away.
    for (const x of near) if (cap > 0 && !day.some((t) => t.type === "review" && t.k === x.k)) { day.push({ type: "review", k: x.k, paper: x.paper }); cap--; }
    // A timed mock of the nearest paper, per subject: every 14 days, every 7 in the last 4 weeks, none in the final 2 days.
    for (const k of [...new Set(mocks.map((m) => m.k))]) {
      const m = mocks.filter((m) => m.k === k && spDays(d, m.exam) > 2).sort((a, b) => a.exam.localeCompare(b.exam))[0]; if (!m) continue;
      const left = spDays(d, m.exam), gap = left <= 28 ? 7 : 14, need = Math.ceil(m.min / 30);
      if (!near.length && cap >= Math.min(need, slots) && left <= 70 && (!mockLast[k] || spDays(mockLast[k], d) >= gap) && !day.some((t) => t.type === "mock")) { day.push({ type: "mock", k, paper: m.paper, min: m.min }); mockLast[k] = d; cap -= Math.min(cap, need); }
    }
    // Fix saved mistakes every 3 days while some are open.
    for (const k of Object.keys(fixes)) if (cap > 0 && fixes[k] > 0 && (!fixLast[k] || spDays(fixLast[k], d) >= 3) && !near.length) { day.push({ type: "fix", k }); fixLast[k] = d; fixes[k] = Math.max(0, fixes[k] - 4); cap--; }
    // Topic practice: weakest and nearest first, a weak topic comes back after 2, 4 or 7 days.
    while (cap > 0) {
      const open = items.filter((i) => i.exam > d && !near.some((x) => x.k === i.k) && !day.some((t) => t.k === i.k && t.topic === i.topic)
        && (!i.last || spDays(i.last, d) >= (i.pct != null && i.pct < 50 ? 2 : i.pct != null && i.pct < 70 ? 4 : 7)));
      if (!open.length) {   // every topic was practised recently: mixed questions from the nearest exam instead
        const x = soon.find((x) => !near.some((n) => n.k === x.k)); if (x && !day.some((t) => t.topic === "Whole syllabus")) { day.push({ type: "practise", k: x.k, topic: "Whole syllabus" }); cap--; continue; }
        const any = items.filter((i) => i.exam > d && !near.some((x) => x.k === i.k) && !day.some((t) => t.k === i.k && t.topic === i.topic)).sort((a, b) => b.need - a.need)[0];
        if (!any) break; day.push({ type: "practise", k: any.k, topic: any.topic }); any.last = d; any.n++; any.need *= 0.8; cap--; continue;
      }
      const score = (i) => i.need * (1 + 2 / (1 + spDays(d, i.exam) / 10)) - i.n * 0.02;
      const best = open.sort((a, b) => score(b) - score(a))[0];
      day.push({ type: "practise", k: best.k, topic: best.topic }); best.last = d; best.n++; best.need *= 0.8; cap--;
    }
    day.forEach((t, j) => tasks.push({ id: d + "-" + j + "-" + Math.random().toString(36).slice(2, 6), d, min: t.min || 30, ...t }));
  }
  return { cfg, made: Date.now(), from: today, exams: exams.map((x) => ({ k: x.k, paper: x.paper, date: x.date, sess: x.sess })), tasks };
}
// Tick tasks off from real activity: practice on the task's topic, a mock, fixed mistakes, any study in that subject.
// Work done on the day counts, and so does catching up on an earlier day's task later.
function spCheck(sp) {
  if (!sp) return sp;
  const day = (t) => todayStr(new Date(t)), used = new Set(), acts = [];
  saved.progress.forEach((r, i) => acts.push({ i: "p" + i, d: day(r.d), k: r.k, kind: /^MOCK:/.test(r.t) ? "mock" : r.src === "cards" ? "cards" : "q", topic: canonTopic(r.k, r.t), m: r.m || 1 }));
  saved.mistakes.forEach((m) => { if (m.fixedAt) acts.push({ i: "f" + m.id, d: day(m.fixedAt), k: m.k, kind: "fix", m: 1 }); });
  acts.sort((a, b) => a.d.localeCompare(b.d));
  const fresh = acts.filter((a) => a.d >= sp.from);
  const pending = sp.tasks.filter((t) => !t.done).sort((a, b) => a.d.localeCompare(b.d));
  const fits = (t, a) => a.k === t.k && (t.type === "practise" ? a.kind === "q" && (t.topic === "Whole syllabus" || a.topic === t.topic) : t.type === "mock" ? a.kind === "mock" : t.type === "fix" ? a.kind === "fix" : a.kind !== "fix");
  const need = (t) => (t.type === "practise" ? 5 : 1);   // about five marks of practice fills a 30-minute topic slot
  const got = {};
  for (const a of fresh) {
    if (used.has(a.i)) continue;
    const t = pending.find((t) => !t.done && t.d <= a.d && fits(t, a)); if (!t) continue;
    used.add(a.i); got[t.id] = (got[t.id] || 0) + a.m; if (got[t.id] >= need(t)) t.done = Date.parse(a.d + "T12:00");
  }
  sp.progress = got; return sp;
}
// Missed work is spread over the days that are left, before the exam it is for, where there is room.
function spReflow(sp, today = todayStr()) {
  if (!sp?.tasks?.length) return 0;
  const slots = Math.max(1, Math.round(sp.cfg.min / 30)), load = {}; let moved = 0;
  for (const t of sp.tasks) if (t.d >= today) load[t.d] = (load[t.d] || 0) + 1;
  const examFor = (k) => sp.exams.filter((x) => x.k === k && x.date > today).map((x) => x.date).sort()[0];
  for (const t of sp.tasks.filter((t) => !t.done && t.d < today)) {
    const ex = examFor(t.k); if (!ex) { t.dropped = 1; continue; }
    for (let d = today; d < ex; d = spAdd(d, 1)) {
      if (!sp.cfg.days[spWeekday(d)] || spDays(d, ex) <= 2) continue;
      if ((load[d] || 0) < slots + 1) { t.was ||= t.d; t.d = d; load[d] = (load[d] || 0) + 1; moved++; break; }
    }
    if (t.d < today) t.dropped = 1;
  }
  sp.tasks = sp.tasks.filter((t) => !t.dropped || t.done); return moved;
}
const spLabel = (t) => t.type === "practise" ? (t.topic === "Whole syllabus" ? "Mixed practice" : "Practise: " + t.topic) : t.type === "mock" ? "Timed mock: " + t.paper : t.type === "fix" ? "Fix my saved mistakes" : "Light review before " + t.paper;
const spIcon = { practise: "✎", mock: "⏱", fix: "🔧", review: "☾" };
let spOpen = false;
function renderSPlan() {
  const box = $("spBox"); if (!box) return;
  let sp = saved.splan[0] || null;
  const def = { series: (window.MYPLAN || {}).series || seriesOf(saved.exams.map((x) => x.date).filter((d) => d > todayStr()).sort()[0] || todayStr()), days: [1, 1, 1, 1, 1, 1, 0], min: 60 };
  const cfg = Object.assign({}, def, sp?.cfg || {}, local.get("spCfg", {})); cfg.days = [...cfg.days];
  if (sp) { const before = JSON.stringify(sp.tasks.map((t) => [t.d, t.done])); spCheck(sp); const moved = spReflow(sp); if (moved) sp.moved = (sp.moved || 0) + moved; if (JSON.stringify(sp.tasks.map((t) => [t.d, t.done])) !== before) persist("splan"); }
  const inSeries = saved.exams.filter((x) => seriesOf(x.date) === cfg.series && x.date > todayStr()).sort((a, b) => a.date.localeCompare(b.date));
  const SER = SERIES.some(([v]) => v === cfg.series) ? SERIES : [[cfg.series, cfg.series], ...SERIES];
  const unitsLine = (k) => { const c = k.split("-").pop(), u = ((window.MYPLAN || {}).units || {})[c]; return u ? ` <span class="muted small">· your units: ${esc(u.join(", "))}</span>` : ""; };
  const today = todayStr(), tasks = sp?.tasks || [], done = tasks.filter((t) => t.done).length;
  const todays = tasks.filter((t) => t.d === today), late = tasks.filter((t) => !t.done && t.d < today);
  const weeks = {}; for (const t of tasks) { const wk = spAdd(t.d, -spWeekday(t.d)); (weeks[wk] ||= []).push(t); }
  const taskRow = (t) => `<div class="sptask ${t.done ? "done" : ""}"><span class="spi">${t.done ? "✓" : spIcon[t.type]}</span><span><b>${esc(spLabel(t))}</b> <span class="muted small">${esc(keyInfo(t.k)?.label || t.k)} · ${t.min} min${t.was ? " · moved from " + spDate(t.was).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : ""}${!t.done && sp.progress?.[t.id] ? ` · ${sp.progress[t.id]} of 5 marks done` : ""}</span></span>${t.done ? "" : `<button type="button" class="ghost small" data-sp="${t.id}">Start</button>`}</div>`;
  box.innerHTML = `
    <div class="row" style="gap:10px;align-items:flex-end">
      <label style="max-width:220px">Exam session<select id="spSeries">${SER.map(([v, t]) => `<option value="${v}" ${v === cfg.series ? "selected" : ""}>${t}</option>`).join("")}</select></label>
      <label style="max-width:180px">Time a day<select id="spMin">${[30, 45, 60, 90, 120, 150, 180, 240].map((m) => `<option value="${m}" ${+cfg.min === m ? "selected" : ""}>${m < 60 ? m + " min" : m / 60 + " h"}</option>`).join("")}</select></label>
      <div><span class="muted small">Study days</span><div class="spdays">${SP_WD.map((w, i) => `<label class="tick"><input type="checkbox" data-wd="${i}" ${cfg.days[i] ? "checked" : ""}> ${w}</label>`).join("")}</div></div>
    </div>
    <h4 style="margin:12px 0 4px">Exams in this session (${inSeries.length})</h4>
    ${inSeries.length ? inSeries.map((x) => `<div class="trow"><span><b>${esc(keyInfo(x.k)?.label || x.label)}</b> · ${esc(x.paper)}${unitsLine(x.k)}</span><span class="muted small">${spDate(x.date).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })} ${x.sess === "PM" ? "afternoon" : "morning"} · typed in by you</span></div>`).join("")
      : '<p class="muted">No exams in this session yet. Add each paper and its date under My exams above, for every subject.</p>'}
    <p class="muted small">Dates are the ones you typed in. Check them against the <a href="${esc(TIMETABLE_URL())}" target="_blank" rel="noopener">board's official timetable</a>, because they change every year.</p>
    <div class="row" style="margin-top:8px"><button type="button" id="spGo" ${inSeries.length ? "" : "disabled"}>${sp ? "Rebuild my exam plan" : "Make my exam plan"}</button>${sp ? '<button type="button" class="ghost small" id="spDel">Remove plan</button>' : ""}</div>
    ${sp && tasks.length ? `
      <div class="meter" style="margin-top:12px"><i style="width:${Math.round((done / tasks.length) * 100)}%"></i></div>
      <p class="muted">${done} of ${tasks.length} tasks done${sp.moved ? ` · ${sp.moved} missed task${sp.moved > 1 ? "s" : ""} moved to later days` : ""}${late.length ? ` · ${late.length} still to catch up` : ""}. Made ${spDate(todayStr(new Date(sp.made))).toLocaleDateString(undefined, { day: "numeric", month: "short" })} for ${esc((SER.find(([v]) => v === sp.cfg.series) || [, sp.cfg.series])[1])}.</p>
      <h4 style="margin:10px 0 4px">Today</h4>${todays.length ? todays.map(taskRow).join("") : '<p class="muted">Nothing planned today. Rest, or do a few questions anyway.</p>'}
      <button type="button" class="linkbtn" id="spAll">${spOpen ? "Hide the week-by-week plan" : "Show the week-by-week plan"}</button>
      ${spOpen ? Object.entries(weeks).sort().map(([wk, l]) => `<details class="spweek" ${wk === spAdd(today, -spWeekday(today)) ? "open" : ""}><summary><b>Week of ${spDate(wk).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</b> <span class="muted small">${l.filter((t) => t.done).length} of ${l.length} done${l.some((t) => t.type === "mock") ? " · mock" : ""}</span></summary>
        ${[...new Set(l.map((t) => t.d))].sort().map((d) => `<div class="spday"><div class="muted small">${spDate(d).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" })}</div>${l.filter((t) => t.d === d).map(taskRow).join("")}</div>`).join("")}</details>`).join("") : ""}`
    : sp ? '<p class="muted">The plan has no tasks: every exam in it has passed or there are no study days before them.</p>' : ""}`;
  const saveCfg = () => { local.set("spCfg", cfg); };
  $("spSeries").addEventListener("change", (e) => { cfg.series = e.target.value; saveCfg(); renderSPlan(); });
  $("spMin").addEventListener("change", (e) => { cfg.min = +e.target.value; saveCfg(); });
  box.querySelectorAll("[data-wd]").forEach((i) => i.addEventListener("change", () => { cfg.days[+i.dataset.wd] = i.checked ? 1 : 0; saveCfg(); }));
  $("spGo").addEventListener("click", () => {
    if (!cfg.days.some(Boolean)) { toast("Tick at least one study day."); return; }
    const old = saved.splan[0], nsp = buildSPlan({ ...cfg, days: [...cfg.days] });
    if (old) for (const t of old.tasks.filter((t) => t.done && t.d < todayStr())) nsp.tasks.unshift(t);   // keep what's already done
    saved.splan = [spCheck(nsp)]; persist("splan"); spOpen = false; renderSPlan(); toast(`Plan made: ${nsp.tasks.length} tasks up to ${spDate(nsp.exams.at(-1)?.date || todayStr()).toLocaleDateString(undefined, { day: "numeric", month: "short" })}.`);
  });
  $("spDel")?.addEventListener("click", () => { if (!confirm("Remove your exam plan? Your progress isn't affected.")) return; saved.splan = []; persist("splan"); renderSPlan(); });
  $("spAll")?.addEventListener("click", () => { spOpen = !spOpen; renderSPlan(); });
}
$("spBox")?.addEventListener("click", (e) => {
  const b = e.target.closest("[data-sp]"); if (!b) return;
  const t = saved.splan[0]?.tasks.find((x) => x.id === b.dataset.sp); if (!t || !goKey(t.k)) return;
  if (t.type === "practise") {
    if (papers().length && t.topic !== "Whole syllabus") { Object.assign(ses, { topicMode: "choose", topics: [t.topic], src: "unseen" }); saveSes(); show("pp"); }
    else if (papers().length) { Object.assign(ses, { topicMode: "mix", src: "unseen" }); saveSes(); show("pp"); }
    else { show("quiz"); $("qTopic").value = t.topic === "Whole syllabus" ? "" : t.topic; }
  } else if (t.type === "mock") { const i = papers().findIndex((p) => p.p === t.paper); if (i >= 0) local.set("mkPaper:" + ctx().key, i); show("mock"); }
  else if (t.type === "fix") show("mist");
  else show("review");
});

// ================= Progress dashboard =================
function renderProgress() {
  const c = ctx(), mine = saved.progress.filter((r) => r.k === c.key);
  const graded = mine.filter((r) => r.src !== "cards" && !/^MOCK:/.test(r.t));
  const pct = (rs) => { const m = rs.reduce((a, r) => a + r.m, 0); return m ? Math.round((rs.reduce((a, r) => a + r.s, 0) / m) * 100) : null; };
  const last30 = graded.filter((r) => r.d > Date.now() - 30 * DAY), mocks = mine.filter((r) => /^MOCK:/.test(r.t));
  const weak = weakTopics(c.key, 10);
  const subjects = [...new Set(saved.progress.map((r) => r.k))];
  // Group recent answers by day for the bar chart
  const days = []; for (let i = 20; i >= 0; i--) { const d = todayStr(new Date(Date.now() - i * DAY)); const rs = graded.filter((r) => todayStr(new Date(r.d)) === d); days.push({ d, p: pct(rs), n: rs.length }); }
  $("pgBox").innerHTML = `<h3 style="margin-top:0">${esc(c.label)}</h3>
    <div class="stat"><div><b>${graded.length}</b>questions marked</div><div><b>${pct(graded) ?? "–"}${pct(graded) != null ? "%" : ""}</b>average score</div><div><b>${pct(last30) ?? "–"}${pct(last30) != null ? "%" : ""}</b>last 30 days</div><div><b>${mocks.length}</b>mock exams</div></div>
    <h3>Daily average, last 3 weeks</h3><div class="bars" aria-label="Daily average score">${days.map((x) => `<i title="${x.d}: ${x.p ?? "no work"}${x.p != null ? "% from " + x.n + " answers" : ""}" style="height:${x.p ?? 0}%;opacity:${x.p == null ? 0.15 : 1}"></i>`).join("")}</div>
    <div class="row muted" style="justify-content:space-between"><span>${days[0].d}</span><span>today</span></div>
    ${mocks.length ? `<h3>Mock exams</h3>${mocks.slice(-8).reverse().map((m) => `<div class="trow"><span>${esc(m.t.slice(6))}<br><span class="muted">${new Date(m.d).toLocaleDateString()}</span></span><div class="bar"><i style="width:${Math.round((m.s / m.m) * 100)}%"></i></div><b>${Math.round((m.s / m.m) * 100)}%${m.g ? " " + esc(m.g) : ""}</b></div>`).join("")}` : ""}
    <h3>Weakest topics</h3>${weak.length ? weak.map((w) => `<div class="trow"><span>${esc(w.t)} <span class="muted">(${w.n} answer${w.n > 1 ? "s" : ""})</span></span><div class="bar"><i style="width:${w.pct}%;background:${w.pct < 50 ? "var(--red)" : w.pct < 70 ? "var(--amber)" : "var(--ok)"}"></i></div><b>${w.pct}%</b></div>`).join("") +
      `<div class="row" style="margin-top:10px"><button type="button" class="ghost small" id="pgDrill">Quiz me on my weakest topic</button></div>` : '<p class="muted">Answer some quiz questions, sit a mock, or get work marked to see your topics here.</p>'}
    <div class="row" style="margin-top:16px"><button type="button" id="pgPredict" ${graded.length < 5 ? "disabled" : ""}>Predict my grade</button><span class="muted">${graded.length < 5 ? "Needs at least 5 marked answers." : ""}</span></div>
    <div class="msg ai md" id="pgOut" style="margin-top:12px;display:none"></div>
    ${subjects.length > 1 ? `<h3>All subjects</h3>${subjects.map((k) => { const rs = saved.progress.filter((r) => r.k === k && r.src !== "cards" && !/^MOCK:/.test(r.t)); return `<div class="trow"><span>${esc(k)}</span><div class="bar"><i style="width:${pct(rs) || 0}%"></i></div><b>${pct(rs) ?? "–"}%</b></div>`; }).join("")}` : ""}`;
  $("pgDrill")?.addEventListener("click", () => { $("qTopic").value = weak[0].t; show("quiz"); $("qGo").click(); });
  $("pgPredict")?.addEventListener("click", async () => {
    const out = $("pgOut"); out.style.display = "block"; out.innerHTML = '<span class="spin"></span>Working it out…'; busy($("pgPredict"), true, "Predicting…");
    const summary = `Overall ${pct(graded)}% over ${graded.length} marked answers; last 30 days ${pct(last30) ?? "n/a"}%. Mocks: ${mocks.map((m) => `${m.t.slice(6)} ${m.s}/${m.m}${m.g ? " (" + m.g + ")" : ""}`).join("; ") || "none"}. Topics: ${weakTopics(c.key, 30).map((w) => `${w.t} ${w.pct}% (${w.n})`).join(", ")}.`;
    try { await streamChat({ system: system(), library: libReq("grade thresholds boundaries", ["Grade thresholds"], { k: 4 }), messages: [{ role: "user", content:
      `Here is my tracked performance: ${summary}\nPredict my likely grade for this qualification. Use grade thresholds from the excerpts if given; otherwise explain that it's approximate and based on typical boundaries. Weight mocks and recent work more. Then give the 3 highest-impact things to raise it by a grade.` }],
      onText: (x) => { out.innerHTML = md(x); } }); } catch (e) { out.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
    busy($("pgPredict"), false);
  });
}
onShow.progress = () => { progressTop(); renderProgress(); renderBadges(); local.set("sawProgress", true); };

// ================= Library + downloader =================
let libFiles = [], libTimer, dlTimer, catalog = [];
function forSubject(f) {
  const c = ctx(), code = (c.code || "").toUpperCase(), fc = (f.code || "").toUpperCase(), low = f.rel.toLowerCase();
  if (code && fc && (code === fc || (/^[WY]/.test(code) && /^[WY]/.test(fc) && code.slice(1, 3) === fc.slice(1, 3)))) return true;
  if (code && low.includes(code.toLowerCase())) return true;
  const w = c.subject.toLowerCase().split(/\W+/).filter((x) => x.length > 3); return w.length > 0 && w.every((x) => low.includes(x)) && !(code && fc && !/^[WY]/.test(code));
}
async function loadLibFiles() {
  try {
    const d = await (await fetch("/api/library")).json(); libFiles = d.files;
    $("libDir").textContent = d.dir; const st = d.status;
    $("libStatus").textContent = st.scanning ? `Reading ${st.done + 1} of ${st.total}: ${st.current}` : `${libFiles.length} file${libFiles.length === 1 ? "" : "s"} in your Library` + (st.errors.length ? ` · ${st.errors.length} couldn't be read` : "");
    clearTimeout(libTimer); if (st.scanning && $("p-lib").classList.contains("on")) libTimer = setTimeout(() => { loadLibFiles().then(renderLib); }, 2500);
  } catch { $("libStatus").textContent = "The app server isn't running."; }
}
function renderLib() {
  const all = $("libAll").checked, c = ctx();
  const list = libFiles.filter((f) => all || forSubject(f)).sort((a, b) => (b.year || 0) - (a.year || 0) || a.name.localeCompare(b.name));
  $("libHead").textContent = (all ? "All files" : `Files for ${c.subject}${c.code ? " (" + c.code + ")" : ""}`) + ` (${list.length})`;
  const shown = list.slice(0, 300);
  $("libFiles").innerHTML = list.length ? shown.map((f) => `<div class="file"><div><b>${esc(f.name)}</b>
     <span class="tag">${esc(f.type)}</span>${f.year ? `<span class="tag">${esc(f.session ? f.session + " " : "")}${f.year}</span>` : ""}${f.paper ? `<span class="tag">Paper ${esc(f.paper)}</span>` : ""}<span class="muted">${f.pages} pages${f.error || !f.chars ? " · no readable text" : ""}</span></div>
     <div class="row"><a href="${fileURL(f.rel)}" target="_blank" rel="noopener"><button type="button" class="ghost small">Open</button></a>${f.type === "Question paper" ? `<button type="button" data-rel="${esc(f.rel)}" class="small qfrom">Quiz me on it</button>` : ""}</div></div>`).join("") + (list.length > shown.length ? `<p class="muted">Showing the newest 300 of ${list.length}. Use search to find others.</p>` : "")
    : `<p class="muted">No files for this subject yet. Use "Get official papers" above, or put PDFs in the folder${libFiles.length ? ', or tick "Show all subjects"' : ""}.</p>`;
}
$("libAll").addEventListener("change", renderLib);
$("libScan").addEventListener("click", async () => { await fetch("/api/library/rescan", { method: "POST" }); setTimeout(() => loadLibFiles().then(renderLib), 500); });
$("libFiles").addEventListener("click", (e) => { const b = e.target.closest(".qfrom"); if (!b) return;
  quizFile = b.dataset.rel; $("qFrom").textContent = "Quiz will be based on " + quizFile.split("/").pop() + "."; $("qLib").checked = true; show("quiz"); $("qGo").click(); });
async function libSearch() {
  const q = $("libQ").value.trim(); if (!q) return; const c = ctx();
  const d = await (await fetch(`/api/library/search?q=${encodeURIComponent(q)}&code=${encodeURIComponent(c.code)}&subject=${encodeURIComponent(c.subject)}`)).json();
  $("libHits").innerHTML = d.hits.length ? d.hits.map((h) => `<div class="hit"><a href="${fileURL(h.rel, h.page)}" target="_blank" rel="noopener"><b>${esc(h.name)} · p.${h.page}</b></a>\n${esc(h.text.slice(0, 500))}…</div>`).join("") : '<p class="muted">Nothing found.</p>';
}
$("libGo").addEventListener("click", libSearch);
$("libQ").addEventListener("keydown", (e) => { if (e.key === "Enter") libSearch(); });
async function renderDownloader() {
  if (!catalog.length) { try { catalog = (await (await fetch("/api/catalog")).json()).catalog; } catch { return; } }
  const picked = new Set(local.get("dlPick", catalog.map((c) => c.id)));
  const groups = {}; catalog.forEach((c) => (groups[`${c.board} ${c.level}`] ||= []).push(c));
  $("dlSubjects").innerHTML = Object.entries(groups).map(([g, cs]) => `<div><b style="font-size:14px">${esc(g)}</b>${cs.map((c) => `<label class="tick" style="margin:4px 0"><input type="checkbox" class="dlc" value="${c.id}" ${picked.has(c.id) ? "checked" : ""}> ${esc(c.name)} (${c.code})</label>`).join("")}</div>`).join("");
  pollDownload();
}
$("dlSubjects").addEventListener("change", () => local.set("dlPick", [...document.querySelectorAll(".dlc:checked")].map((x) => x.value)));
async function pollDownload() {
  let s; try { s = await (await fetch("/api/download")).json(); } catch { return; }
  const pctDone = s.total ? Math.round((s.done / s.total) * 100) : 0;
  $("dlGo").style.display = s.running ? "none" : ""; $("dlStop").style.display = s.running ? "" : "none";
  $("dlStatus").innerHTML = s.running || s.finished ? `<div class="bar"><i style="width:${s.running && !s.total ? 3 : pctDone}%"></i></div>
    <p class="muted">${esc(s.phase)} ${s.total ? `${s.done} of ${s.total} files` : ""}${s.skipped ? ` · ${s.skipped} already had` : ""}${s.locked ? ` · ${s.locked} not public yet` : ""}${s.failed ? ` · ${s.failed} failed` : ""}${s.current ? `<br>${esc(s.current)}` : ""}</p>
    ${!s.running && s.finished ? `<p class="muted">New files are being read into the Library now; the count below goes up as they're added.</p>` : ""}
    ${s.errors.length ? `<details><summary class="muted">Problems (${s.errors.length})</summary><pre class="out">${esc(s.errors.join("\n"))}</pre></details>` : ""}` : "";
  clearTimeout(dlTimer); if (s.running) dlTimer = setTimeout(() => { pollDownload(); loadLibFiles().then(renderLib); }, 2000);
}
$("dlGo").addEventListener("click", async () => {
  const ids = [...document.querySelectorAll(".dlc:checked")].map((x) => x.value); if (!ids.length) return;
  await fetch("/api/download", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids, from: +$("dlFrom").value, to: +$("dlTo").value }) });
  setTimeout(pollDownload, 500);
});
$("dlStop").addEventListener("click", () => fetch("/api/download", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ stop: true }) }));
onShow.lib = async () => { await loadLibFiles(); renderLib(); if (svc.online) renderOnlineLib(); else renderDownloader(); };

// ================= Settings =================
const dlg = $("dlg");
let svc = { models: [], default: "" };
// The online version has no Library: hide the Library and the things that only work with it.
let preloaded = new Set();
function preloadOnline() {
  if (!svc.online || !ctx().code || preloaded.has(ctx().code)) return;
  preloaded.add(ctx().code);
  fetch("/api/pp/load", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: ctx().code }) }).catch(() => {});
}
function applyOnline() {
  if (!svc.online) return;
  // Online, the past papers come from the board's website: the newest ones for the subject load in the background,
  // so the AI tutor, quizzes, By topic and Topic patterns can use them. Only the downloader and folder settings stay PC-only.
  document.body.classList.add("online");
  preloadOnline();
}
if (!settings.auto36 && (!settings.model || settings.model === "z-ai/glm-5.3:free")) { settings.model = "auto"; settings.auto36 = true; local.set("settings", settings); }   // 3.6: the old default becomes "best model for each job"
function useModel() { return settings.custom?.trim() || (svc.models.some((m) => m.id === settings.model) ? settings.model : svc.default); }
function fillModels() {
  $("sModel").innerHTML = svc.models.length ? svc.models.map((m) => `<option value="${esc(m.id)}">${esc(m.label)}</option>`).join("") : '<option value="">Add a key first</option>';
  $("sModel").value = svc.models.some((m) => m.id === settings.model) ? settings.model : svc.default;
  // Online, the key lives in Render's Environment page and can't be changed from here, so the box is hidden (.pconly).
  if (svc.online) {
    const a = !svc.openrouter && svc.anthropic;
    $("sHave").innerHTML = (svc.ready ? `<b>API key:</b> your ${a ? "Anthropic" : "OpenRouter"} key is saved in Render. There's nothing to paste here.` : "<b>API key:</b> no key is saved in Render yet, so the AI can't answer.")
      + ` To ${svc.ready ? "change" : "add"} it, open this app in <a href="https://dashboard.render.com" target="_blank" rel="noopener">Render</a>, choose Environment and ${svc.ready ? "edit" : "add"} <b>${a ? "ANTHROPIC_API_KEY" : "OPENROUTER_API_KEY"}</b>.`;
    return;
  }
  $("sHave").textContent = [svc.openrouter && "OpenRouter key saved.", svc.anthropic && "Anthropic key saved."].filter(Boolean).join(" ") || "No key saved yet.";
}
// Keys and models are the owner's business: a student's Settings leaves them out.
function studentSettings() { const own = document.body.classList.contains("owner"); for (const el of [$("dlg").querySelector("p"), $("sKey").closest("label"), $("sHave"), $("sModel").closest("label"), $("sCustom").closest("label"), $("sCustom").closest("label").nextElementSibling]) el.hidden = !own; }
$("setBtn").addEventListener("click", async () => { await checkStatus(); studentSettings(); fillModels(); $("sDouble").checked = !!settings.doubleCheck; $("sSpeak").checked = !!settings.autoSpeak; renderLanUpd(); renderReset(); renderInvite(); renderLimits(); $("accForm").innerHTML = ""; $("sCustom").value = settings.custom || ""; $("sStyle").value = settings.style; $("sKey").value = ""; $("sErr").textContent = ""; dlg.showModal(); });
$("sClose").addEventListener("click", () => dlg.close());
$("sSave").addEventListener("click", async () => {
  settings.model = $("sModel").value; settings.custom = $("sCustom").value.trim(); settings.style = $("sStyle").value; settings.doubleCheck = $("sDouble").checked; settings.autoSpeak = $("sSpeak").checked; local.set("settings", settings);
  const key = $("sKey").value.trim();
  if (key && !svc.online) { const r = await fetch("/api/key", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key }) });
    const j = await r.json().catch(() => ({})); if (!r.ok) { $("sErr").textContent = j.error || "Couldn't save the key."; return; }
    // A new kind of key: switch to that service's best model.
    if (!j.models?.some((m) => m.id === settings.model)) { settings.model = j.default; local.set("settings", settings); }
    if (key.startsWith("sk-or-") && settings.model.startsWith("claude-")) { settings.model = j.models.find((m) => m.id.includes("/"))?.id || j.default; local.set("settings", settings); } }
  dlg.close(); checkStatus();
});
async function checkStatus() {
  try { const s = await (await fetch("/api/status")).json(); if (s.needLogin) return location.reload(); svc = s; document.body.classList.toggle("general", !!s.general); applyOnline(); if (s.online && !s.ready) $("keyBanner").textContent = "The AI isn't set up yet. The owner needs to add the API key in Render."; $("keyBanner").style.display = s.ready ? "none" : "block"; }
  catch { $("keyBanner").style.display = "block"; $("keyBanner").textContent = "The app server isn't running. Double-click START.bat in the StudyMate AI folder."; }
}

// ================= Small helpers =================
const rid = () => Math.random().toString(36).slice(2, 10);
let toastT;
function toast(msg, ms = 4500) { const t = $("toast"); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, ms); }
function keyLabel(k) {
  const [b, l, ...rest] = String(k).split("-"), code = rest.join("-"), lv = DATA[b]?.levels[l];
  const sub = lv?.subjects.find(([n, c]) => (c || n) === code);
  return lv ? `${DATA[b].name.split(" ")[0]} ${lv.name.replace(/ \(.*\)/, "")} ${sub ? sub[0] : code}` : k;
}

// ================= Graphs and diagrams in answers =================
const FIGURES = `When a graph or diagram would really help, draw it (and still explain in words):
- Graph of a function or of data: a fenced code block with language "graph" holding JSON such as {"title":"","x":[-5,5],"y":[-5,10],"xlabel":"x","ylabel":"y","functions":[{"f":"x^2-2*x-3","label":"y = x^2 - 2x - 3"}],"points":[{"x":3,"y":0,"label":"(3, 0)"}],"series":[{"label":"results","points":[[0,0],[1,2.1]],"line":true}]}. Functions use x with + - * / ^ ( ) sin cos tan asin acos atan sqrt abs ln log exp pi e. Every key is optional except what you draw.
- Diagram (circuit, apparatus, cell, molecule, forces, ray diagram, flow chart): a fenced code block with language "svg" holding one simple labelled <svg viewBox="..."> with at most about 60 shapes, black lines on white, readable text, no scripts, images or links.`;
function compileExpr(src) {
  const s = String(src).replace(/\s+/g, "").replace(/\*\*/g, "^").replace(/π/g, "pi").replace(/×/g, "*").replace(/÷/g, "/").replace(/−/g, "-");
  const FN = { asin: Math.asin, acos: Math.acos, atan: Math.atan, sqrt: Math.sqrt, sin: Math.sin, cos: Math.cos, tan: Math.tan, abs: Math.abs, exp: Math.exp, ln: Math.log, log: Math.log10 };
  let i = 0;
  const peek = () => s[i];
  function expr() { let a = term(); while (peek() === "+" || peek() === "-") { const op = s[i++], b = term(), l = a; a = op === "+" ? (x) => l(x) + b(x) : (x) => l(x) - b(x); } return a; }
  function term() {
    let a = unary();
    for (;;) {
      const c = peek();
      if (c === "*" || c === "/") { i++; const b = unary(), l = a; a = c === "*" ? (x) => l(x) * b(x) : (x) => l(x) / b(x); }
      else if (c && /[a-z0-9(.]/i.test(c)) { const b = power(), l = a; a = (x) => l(x) * b(x); } // 2x, 3(x+1)
      else return a;
    }
  }
  function unary() { if (peek() === "-") { i++; const a = unary(); return (x) => -a(x); } if (peek() === "+") { i++; return unary(); } return power(); }
  function power() { const b = atom(); if (peek() === "^") { i++; const e = unary(); return (x) => Math.pow(b(x), e(x)); } return b; }
  function atom() {
    if (peek() === "(") { i++; const a = expr(); if (s[i++] !== ")") throw new Error("missing )"); return a; }
    let m = s.slice(i).match(/^(\d+\.?\d*|\.\d+)/);
    if (m) { i += m[0].length; const v = +m[0]; return () => v; }
    m = s.slice(i).match(/^[a-z]+/i);
    if (m) {
      const w = m[0].toLowerCase();
      for (const name of Object.keys(FN)) if (w.startsWith(name)) { i += name.length; const a = power(), f = FN[name]; return (x) => f(a(x)); }
      if (w.startsWith("pi")) { i += 2; return () => Math.PI; }
      if (w[0] === "x") { i++; return (x) => x; }
      if (w[0] === "e") { i++; return () => Math.E; }
    }
    throw new Error("can't read the expression");
  }
  const f = expr(); if (i < s.length) throw new Error("can't read the expression"); return f;
}
function niceStep(span) { const raw = span / 8, p = Math.pow(10, Math.floor(Math.log10(raw))), n = raw / p; return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * p; }
const fmtNum = (v) => String(+v.toPrecision(6)).replace(/^-0$/, "0");
const COLORS = ["#1f3fd1", "#e0322b", "#0f8a4b", "#b25e00", "#7b2cbf", "#00838f"];
function drawGraph(src) {
  try {
    const g = JSON.parse(src), W = 600, H = 400, L = 56, R = 18, T = g.title ? 34 : 16, B = 46;
    const fns = (g.functions || []).slice(0, 6).map((f) => ({ label: f.label || "", fn: compileExpr(String(f.f ?? f.expr ?? "").replace(/^\s*y\s*=/i, "")) }));
    const series = (g.series || []).slice(0, 6).map((s) => ({ ...s, points: (s.points || []).map((p) => [+p[0], +p[1]]).filter((p) => p.every(Number.isFinite)) }));
    const pts = (g.points || []).slice(0, 40).filter((p) => Number.isFinite(+p.x) && Number.isFinite(+p.y));
    const dataX = [...series.flatMap((s) => s.points.map((p) => p[0])), ...pts.map((p) => +p.x)];
    let [x0, x1] = Array.isArray(g.x) ? g.x.map(Number) : [NaN, NaN];
    if (!(x1 > x0)) {
      if (dataX.length) { x0 = Math.min(...dataX); x1 = Math.max(...dataX); if (x0 > 0 && x0 < (x1 - x0)) x0 = 0; const pad = (x1 - x0 || 1) * 0.06; x0 -= x0 === 0 ? 0 : pad; x1 += pad; }
      else { x0 = -10; x1 = 10; }
    }
    const samples = fns.map((f) => { const out = []; for (let k = 0; k <= 400; k++) { const x = x0 + ((x1 - x0) * k) / 400; let y; try { y = f.fn(x); } catch { y = NaN; } out.push([x, y]); } return out; });
    let [y0, y1] = Array.isArray(g.y) ? g.y.map(Number) : [NaN, NaN];
    if (!(y1 > y0)) {
      const ys = [...samples.flat().map((p) => p[1]), ...series.flatMap((s) => s.points.map((p) => p[1])), ...pts.map((p) => +p.y)].filter(Number.isFinite).sort((a, b) => a - b);
      if (ys.length) { y0 = ys[Math.floor(ys.length * 0.02)]; y1 = ys[Math.ceil(ys.length * 0.98) - 1]; if (y0 > 0 && y0 < (y1 - y0)) y0 = 0; if (y1 < 0 && -y1 < (y1 - y0)) y1 = 0; const pad = (y1 - y0 || 2) * 0.08; y0 -= pad; y1 += pad; }
      else { y0 = -10; y1 = 10; }
    }
    const sx = (x) => L + ((x - x0) / (x1 - x0)) * (W - L - R), sy = (y) => T + (1 - (y - y0) / (y1 - y0)) * (H - T - B);
    const xs = niceStep(x1 - x0), ys = niceStep(y1 - y0); let o = "";
    for (let v = Math.ceil(x0 / xs) * xs; v <= x1 + 1e-9; v += xs) o += `<line x1="${sx(v)}" y1="${T}" x2="${sx(v)}" y2="${H - B}" stroke="#e3e7f3"/><text x="${sx(v)}" y="${H - B + 16}" font-size="12" text-anchor="middle" fill="#444">${fmtNum(v)}</text>`;
    for (let v = Math.ceil(y0 / ys) * ys; v <= y1 + 1e-9; v += ys) o += `<line x1="${L}" y1="${sy(v)}" x2="${W - R}" y2="${sy(v)}" stroke="#e3e7f3"/><text x="${L - 6}" y="${sy(v) + 4}" font-size="12" text-anchor="end" fill="#444">${fmtNum(v)}</text>`;
    const ax = y0 <= 0 && y1 >= 0 ? sy(0) : H - B, ay = x0 <= 0 && x1 >= 0 ? sx(0) : L;
    o += `<line x1="${L}" y1="${ax}" x2="${W - R}" y2="${ax}" stroke="#222" stroke-width="1.5"/><line x1="${ay}" y1="${T}" x2="${ay}" y2="${H - B}" stroke="#222" stroke-width="1.5"/>`;
    o += `<clipPath id="cp"><rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}"/></clipPath><g clip-path="url(#cp)">`;
    const span = y1 - y0;
    samples.forEach((ss, n) => { let d = "", pen = false, prev = null;
      for (const [x, y] of ss) { const ok = Number.isFinite(y) && y > y0 - 3 * span && y < y1 + 3 * span && !(prev != null && Math.abs(y - prev) > 2 * span);
        if (ok) { d += `${pen ? "L" : "M"}${sx(x).toFixed(1)} ${sy(y).toFixed(1)}`; pen = true; } else pen = false; prev = Number.isFinite(y) ? y : null; }
      o += `<path d="${d}" fill="none" stroke="${COLORS[n % 6]}" stroke-width="2.2"/>`; });
    series.forEach((s, n) => { const c = COLORS[(n + fns.length) % 6], p = s.points.slice().sort((a, b) => a[0] - b[0]);
      if (s.line && p.length > 1) o += `<path d="${p.map((q, k) => `${k ? "L" : "M"}${sx(q[0]).toFixed(1)} ${sy(q[1]).toFixed(1)}`).join("")}" fill="none" stroke="${c}" stroke-width="1.8"/>`;
      o += p.map((q) => `<g stroke="${c}" stroke-width="2"><line x1="${sx(q[0]) - 4}" y1="${sy(q[1]) - 4}" x2="${sx(q[0]) + 4}" y2="${sy(q[1]) + 4}"/><line x1="${sx(q[0]) - 4}" y1="${sy(q[1]) + 4}" x2="${sx(q[0]) + 4}" y2="${sy(q[1]) - 4}"/></g>`).join(""); });
    o += pts.map((p) => `<circle cx="${sx(+p.x)}" cy="${sy(+p.y)}" r="4" fill="#141a33"/>${p.label ? `<text x="${sx(+p.x) + 7}" y="${sy(+p.y) - 7}" font-size="13" fill="#141a33">${esc(p.label)}</text>` : ""}`).join("") + "</g>";
    const leg = [...fns.map((f, n) => [f.label, COLORS[n % 6]]), ...series.map((s, n) => [s.label, COLORS[(n + fns.length) % 6]])].filter((x) => x[0]);
    o += leg.map(([t, c], n) => `<rect x="${L + 10}" y="${T + 8 + n * 20}" width="14" height="4" fill="${c}"/><text x="${L + 30}" y="${T + 14 + n * 20}" font-size="13" fill="#141a33">${esc(t)}</text>`).join("");
    if (g.title) o += `<text x="${W / 2}" y="22" font-size="15" font-weight="700" text-anchor="middle" fill="#141a33">${esc(g.title)}</text>`;
    if (g.xlabel) o += `<text x="${(L + W - R) / 2}" y="${H - 8}" font-size="13" text-anchor="middle" fill="#141a33">${esc(g.xlabel)}</text>`;
    if (g.ylabel) o += `<text x="14" y="${(T + H - B) / 2}" font-size="13" text-anchor="middle" fill="#141a33" transform="rotate(-90 14 ${(T + H - B) / 2})">${esc(g.ylabel)}</text>`;
    return `<div class="figure"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(g.title || "Graph")}">${o}</svg></div>`;
  } catch (e) { return `<div class="figure muted">Couldn't draw this graph (${esc(e.message)}).</div>`; }
}
const SVG_TAGS = new Set(["svg", "g", "path", "line", "rect", "circle", "ellipse", "polygon", "polyline", "text", "tspan", "defs", "marker", "title", "desc", "lineargradient", "radialgradient", "stop"]);
const SVG_ATTRS = /^(viewbox|width|height|x|y|x1|x2|y1|y2|cx|cy|r|rx|ry|d|points|fill|stroke|stroke-width|stroke-dasharray|stroke-linecap|stroke-linejoin|font-size|font-family|font-weight|font-style|text-anchor|dominant-baseline|transform|opacity|fill-opacity|stroke-opacity|marker-end|marker-start|marker-mid|markerwidth|markerheight|refx|refy|orient|markerunits|id|offset|stop-color|dx|dy|xmlns|preserveaspectratio)$/i;
function safeSvg(src) {
  const m = String(src).match(/<svg[\s\S]*<\/svg>/i);
  if (!m) return `<pre><code>${esc(src)}</code></pre>`;
  const doc = new DOMParser().parseFromString(m[0], "image/svg+xml"), root = doc.documentElement;
  if (root.nodeName.toLowerCase() !== "svg" || doc.getElementsByTagName("parsererror").length) return '<div class="figure muted">Couldn\'t draw this diagram.</div>';
  const cleanAttrs = (el) => { for (const a of [...el.attributes]) if (!SVG_ATTRS.test(a.name) || /javascript:|url\(\s*['"]?(?!#)/i.test(a.value)) el.removeAttribute(a.name); };
  const walk = (el) => { for (const c of [...el.children]) { if (!SVG_TAGS.has(c.nodeName.toLowerCase())) { c.remove(); continue; } cleanAttrs(c); walk(c); } };
  cleanAttrs(root); walk(root);
  if (!root.getAttribute("viewBox")) root.setAttribute("viewBox", `0 0 ${parseFloat(root.getAttribute("width")) || 400} ${parseFloat(root.getAttribute("height")) || 300}`);
  root.removeAttribute("width"); root.removeAttribute("height");
  return `<div class="figure">${new XMLSerializer().serializeToString(root)}</div>`;
}

// ================= Voice: speak your question, hear the answer =================
const speakBtn = () => '<button type="button" class="ghost small spk">🔊 Read aloud</button>';
// Turns maths and chemistry into words, so "\frac{1}{2}mv^2" is heard as "1 over 2 m v squared" instead of symbols.
const SAY = { times: "times", cdot: "times", div: "divided by", approx: "is about", sim: "is about", propto: "is proportional to", le: "is less than or equal to", leq: "is less than or equal to", ge: "is greater than or equal to", geq: "is greater than or equal to", ne: "is not equal to", neq: "is not equal to",
  pm: "plus or minus", mp: "minus or plus", to: "gives", rightarrow: "gives", Rightarrow: "so", rightleftharpoons: "is in equilibrium with", infty: "infinity", sum: "the sum of", int: "the integral of", partial: "d", Delta: "delta", circ: "degrees", ln: "natural log of", log: "log", lg: "log", exp: "e to the", sin: "sine", cos: "cos", tan: "tan", sec: "sec", csc: "cosec", cot: "cot",
  cup: "union", cap: "intersection", in: "is in", subset: "is a subset of", dots: "and so on", ldots: "and so on", cdots: "and so on", prime: "prime", hbar: "h bar", ominus: "standard", theta: "theta", cap_: "" };
const GREEK = { α: "alpha", β: "beta", γ: "gamma", Γ: "gamma", δ: "delta", Δ: "delta", ε: "epsilon", η: "eta", θ: "theta", λ: "lambda", μ: "mu", ν: "nu", π: "pi", ρ: "rho", σ: "sigma", Σ: "the sum of", τ: "tau", φ: "phi", Φ: "phi", ψ: "psi", ω: "omega", χ: "chi" };
const UNIT = { m: "metre", km: "kilometre", cm: "centimetre", dm: "decimetre", kg: "kilogram", g: "gram", N: "newton", J: "joule", kJ: "kilojoule", C: "coulomb", W: "watt", V: "volt", A: "amp", mol: "mole", s: "second", h: "hour" };
const SUPS = "⁰¹²³⁴⁵⁶⁷⁸⁹", SUBS = "₀₁₂₃₄₅₆₇₈₉", powSay = (a) => { const v = a.trim(); return v === "2" ? " squared " : v === "3" ? " cubed " : v === "\\circ" ? " degrees " : /^['′]+$/.test(v) ? " prime " : v === "+" ? " plus " : /^[-−]$/.test(v) ? " minus " : ` to the power ${v} `; };
function mathSay(src) {
  const keep = [], h = (w) => "\u0001" + (keep.push(w) - 1) + "\u0001", one = (a) => a.replace(/\u0001\d+\u0001/g, "x").trim().length <= 3 ? "" : ", all";
  let s = String(src).replace(/\\[dt]?frac\{1\}\{([234])\}/g, (m, n) => h({ 2: " half ", 3: " one third ", 4: " one quarter " }[n])).replace(/\\(?:text|mathrm|mathbf|mathit|textbf|operatorname)\{([^{}]*)\}/g, (m, a) => h(` ${a} `)).replace(/\bVar(?=\()/g, () => h(" the variance of ")).replace(/_\{(max|min)\}/g, (m, a) => h(` ${a} `)).replace(/\\[,;:! ]/g, " ").replace(/\\q?quad\b/g, " , ").replace(/\\(?:left|right|displaystyle|[bB]ig[lrgG]*)(?![a-zA-Z])/g, " "), was;
  do { was = s;
    s = s.replace(/\\[dt]?frac\{([^{}]*)\}\{([^{}]*)\}/g, (m, a, b) => ` ${a} ${h(`${one(a)} over `)} ${b} `).replace(/\\binom\{([^{}]*)\}\{([^{}]*)\}/g, (m, a, b) => ` ${a} ${h(" choose ")} ${b} `)
      .replace(/\\sqrt\[([^\]]*)\]\{([^{}]*)\}/g, (m, n, a) => `${h(` the root of order `)} ${n} ${h(" of ")} ${a} `).replace(/\\sqrt\{([^{}]*)\}/g, (m, a) => `${h(" the square root of ")} ${a} `)
      .replace(/\\(?:bar|overline)\{([^{}]*)\}/g, (m, a) => ` ${a} ${h(" bar ")}`).replace(/\\(?:hat|vec|dot|ddot|tilde|underline)\{([^{}]*)\}/g, " $1 ")
      .replace(/\^\{([^{}]*)\}/g, (m, a) => { const w = powSay(a); return /power/.test(w) ? (/^\d*[-−+]$/.test(a.trim()) ? ` ${a} ` : `${h(" to the power ")} ${a} `) : h(w); }).replace(/_\{([^{}]*)\}/g, " $1 ");
  } while (s !== was);
  s = s.replace(/\^(\\[a-zA-Z]+|[^\s\\])/g, (m, a) => (/^[23+\-−]$|circ/.test(a) ? h(powSay(a)) : `${h(" to the power ")} ${a} `)).replace(/_/g, " ")
    .replace(/\\([a-zA-Z]+)/g, (m, w) => h(` ${SAY[w] ?? (/^(alpha|beta|gamma|delta|epsilon|varepsilon|eta|theta|lambda|mu|nu|pi|rho|sigma|tau|phi|psi|omega|chi|Omega|Phi|Sigma)$/.test(w) ? w.replace("var", "").toLowerCase() : "")} `))
    .replace(/[{}&\\]/g, " ").replace(/[A-Za-z]{2,}/g, (w) => w.split("").join(" ")).replace(/(\d)(?=[A-Za-z])/g, "$1 ").replace(/[\[\]]/g, " ").replace(/=/g, " equals ").replace(/\+/g, " plus ").replace(/[-−]/g, " minus ").replace(/</g, " is less than ").replace(/>/g, " is greater than ").replace(/\//g, " over ").replace(/\|/g, " ").replace(/'/g, " prime ");
  while (/\u0001\d+\u0001/.test(s)) s = s.replace(/\u0001(\d+)\u0001/g, (m, i) => keep[+i]);
  return ` ${s} `;
}
function plainForSpeech(t) {
  return String(t).replace(/```[\s\S]*?(```|$)/g, " (see the diagram on screen) ").replace(/\\\(([\s\S]+?)\\\)|\\\[([\s\S]+?)\\\]|\$\$([\s\S]+?)\$\$/g, (m, a, b, c) => mathSay(a ?? b ?? c))
    .replace(/([²³⁴]?)([⁺⁻])(?![⁰¹²³⁴⁵⁶⁷⁸⁹])/g, (m, n, s) => ` ${n ? SUPS.indexOf(n) : ""} ${s === "⁺" ? "plus" : "minus"} `).replace(/⁻?[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, (m) => { const v = m.replace("⁻", "minus ").replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (c) => SUPS.indexOf(c)); return powSay(v); })
    .replace(/[₀₁₂₃₄₅₆₇₈₉]/g, (c) => SUBS.indexOf(c) + " ").replace(/(\d ?|^|\s)(m|km|cm|kg|g|N|J|C|W|V|mol|kJ)\/(s|h|m|cm|kg|g|C|A|mol|dm)(?![a-z])/g, (m, a, x, y) => `${a} ${UNIT[x]}s per ${UNIT[y]} `).replace(/([ˣⁿᵏʳᵗ]+)/g, (m) => " to the power " + [...m].map((c) => "xnkrt"["ˣⁿᵏʳᵗ".indexOf(c)]).join(" ") + " ")
    .replace(/[αβγΓδΔεηθλμνπρσΣτφΦψωχ]/g, (c) => ` ${GREEK[c]} `).replace(/Ω/g, " ohms ").replace(/[½⅓⅔¼¾]/g, (c) => ({ "½": " a half ", "⅓": " one third ", "⅔": " two thirds ", "¼": " a quarter ", "¾": " three quarters " })[c]).replace(/±/g, " plus or minus ").replace(/∩/g, " intersection ").replace(/∪/g, " union ").replace(/∅/g, " the empty set ").replace(/(\w)\^/g, "$1 to the power ").replace(/′/g, " prime ").replace(/ < /g, " is less than ").replace(/ > /g, " is greater than ").replace(/→/g, " gives ").replace(/⇌/g, " is in equilibrium with ").replace(/×/g, " times ").replace(/÷/g, " divided by ").replace(/≈/g, " is about ")
    .replace(/≤/g, " is less than or equal to ").replace(/≥/g, " is greater than or equal to ").replace(/≠/g, " is not equal to ").replace(/ [=] /g, " equals ").replace(/ \+ /g, " plus ").replace(/−/g, " minus ").replace(/√/g, " the square root of ").replace(/°(?!C|F)/g, " degrees ")
    .replace(/\|/g, ", ").replace(/[*#>`_]/g, " ").replace(/\s+/g, " ").replace(/ ([,.;:!?])/g, "$1").replace(/([,.;:])(?:\s*[,.;:])+/g, "$1").trim();
}
// Short pieces, because browsers stop reading long ones part-way. A decimal point doesn't end a sentence.
const speechParts = (text) => text.split(/(?<=[.!?;:])\s+/).flatMap((s) => (s.length <= 200 ? [s] : s.match(/.{1,180}(?:\s|$)/g) || [s])).map((s) => s.trim()).filter((s) => /[\p{L}\d]/u.test(s));
let spkBtn = null;
function speak(text, btn) {
  if (!("speechSynthesis" in window)) { toast("This browser can't read aloud."); return; }
  speechSynthesis.cancel();
  const voices = speechSynthesis.getVoices(), voice = voices.find((v) => /en-GB/i.test(v.lang)) || voices.find((v) => /^en/i.test(v.lang));
  const parts = speechParts(plainForSpeech(text));
  spkBtn = btn || null; if (btn) btn.textContent = "⏹ Stop";
  parts.forEach((p, n) => { const u = new SpeechSynthesisUtterance(p); if (voice) u.voice = voice; u.rate = 1;
    if (n === parts.length - 1) u.onend = () => { if (spkBtn) spkBtn.textContent = "🔊 Read aloud"; spkBtn = null; };
    speechSynthesis.speak(u); });
}
function toggleSpeak(el, btn) {
  if (spkBtn === btn && speechSynthesis.speaking) { speechSynthesis.cancel(); btn.textContent = "🔊 Read aloud"; spkBtn = null; return; }
  if (spkBtn) spkBtn.textContent = "🔊 Read aloud";
  const i = el?.dataset?.i; speak(i != null ? chat[+i]?.text : mLast?.text || el.innerText, btn);
}
$("mOut").addEventListener("click", (e) => { const b = e.target.closest(".spk"); if (b) toggleSpeak(null, b); });
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null;
$("askMic").addEventListener("click", () => {
  if (!SpeechRec) { toast("Talking to the app needs Chrome or Edge. On Windows you can also press the Windows key + H to talk into any box. On a phone, tap the microphone on your keyboard.", 9000); $("askIn").focus(); return; }
  if (rec) { rec.stop(); return; }
  rec = new SpeechRec(); rec.lang = "en-GB"; rec.interimResults = true;
  const base = $("askIn").value.trim();
  rec.onresult = (e) => { $("askIn").value = (base ? base + " " : "") + [...e.results].map((r) => r[0].transcript).join(""); };
  rec.onerror = (e) => toast(e.error === "not-allowed" ? "Allow the microphone for this page to talk to the app." : "Voice didn't work: " + e.error);
  rec.onend = () => { rec = null; $("askMic").classList.remove("rec"); $("askMic").title = "Speak your question"; $("askIn").focus(); };
  rec.start(); $("askMic").classList.add("rec"); $("askMic").title = "Stop listening";
});

// ================= Double-check mode: a second AI checks marks and answers =================
function secondModel(images) {
  const ids = svc.models.map((m) => m.id), cur = useModel();
  if (cur.startsWith("claude-")) return cur === "claude-opus-5-5" ? "claude-sonnet-5-5" : "claude-opus-5-5";
  if (images?.length) return ["nvidia/nemotron-3.5-super-vl:free", "google/gemma-4-31b-it:free"].find((m) => ids.includes(m)) || cur;
  return ["nvidia/nemotron-3-ultra-550b-a55b:free", "z-ai/glm-5.3:free", "google/gemma-4-31b-it:free"].find((m) => m !== cur && ids.includes(m)) || cur;
}
// Every mark is checked by a second examiner (always on, whatever the Double-check setting says).
// The second examiner marks blind (it never sees the first mark), with a different model where one is available.
// If the two differ by a mark or more, a third request settles it strictly by the mark scheme, and only that final mark is kept.
// If the check can't run (error, daily limit), the first mark stays and the student is told it wasn't double-checked.
const MARK2 = { type: "object", additionalProperties: false, required: ["score", "reason"], properties: { score: { type: "number" }, reason: { type: "string" } } };
const SETTLE = { type: "object", additionalProperties: false, required: ["score", "note"], properties: { score: { type: "number" }, note: { type: "string" } } };
const clampMark = (v, max) => Math.max(0, Math.min(max, Math.round((Number(v) || 0) * 2) / 2));
async function checkMark({ question, markScheme, answer, marks, got, images = [], first = "" }) {
  got = clampMark(got, marks);
  try {
    const ctxt = `Question (${marks} marks): ${question}\n${markScheme ? "Mark scheme:\n" + markScheme + "\n" : ""}Student's answer: ${answer}${images.length ? "\n(The photos show the question and/or the student's working.)" : ""}`;
    const r = await getJSON({ model: secondModel(images), system: system(EXAMINER), schema: MARK2, effort: "medium", images, prompt:
      `Mark this answer on your own, strictly against the mark scheme, as an independent second examiner.\n${ctxt}\n\nscore: the marks you award out of ${marks}. reason: one or two sentences on which marking points were earned or missed.` });
    const s2 = clampMark(r.score, marks);
    if (Math.abs(s2 - got) < 1) return { got, checked: true, note: `✅ **Double-checked:** a second examiner gave the same mark.` };
    const st = await getJSON({ system: system(EXAMINER), schema: SETTLE, effort: "high", images, prompt:
      `Two examiners marked this answer and disagree. Decide the correct mark strictly by the mark scheme: award only what the scheme credits, and every point it does credit.\n${ctxt}\n\nExaminer A gave ${got}/${marks}:\n${String(first).slice(0, 2500)}\n\nExaminer B gave ${s2}/${marks}: ${r.reason}\n\nscore: the correct mark out of ${marks}. note: one sentence, written to the student, on the marking point that decided it.` });
    const fin = clampMark(st.score, marks);
    return { got: fin, checked: true, changed: fin !== got, note: fin === got ? `✅ **Double-checked:** the mark was checked again against the mark scheme and stands. ${st.note}` : `🔁 **Corrected by the double check:** ${got} → **${fin}/${marks}**. ${st.note}` };
  } catch (e) { return { got, checked: false, note: `_Not double-checked this time (${e.message}). This is the first examiner's mark._` }; }
}
// Whole papers (mocks, papers done on paper, Script checker): one blind second marking of the whole paper, then one request to settle all disagreements.
const PAPER2 = { type: "object", additionalProperties: false, required: ["questions"], properties: { questions: { type: "array", items: { type: "object", additionalProperties: false, required: ["number", "awarded", "reason"], properties: { number: { type: "string" }, awarded: { type: "number" }, reason: { type: "string" } } } } } };
const SETTLEP = { type: "object", additionalProperties: false, required: ["questions", "grade", "gradeNote"], properties: { questions: { type: "array", items: { type: "object", additionalProperties: false, required: ["number", "awarded", "note"], properties: { number: { type: "string" }, awarded: { type: "number" }, note: { type: "string" } } } }, grade: { type: "string" }, gradeNote: { type: "string" } } };
async function checkPaper(args, r, why = (q) => q.feedback || q.lost || "") {
  const norm = (n) => String(n).replace(/[\s()]/g, "").toLowerCase();
  try {
    const b = await getJSON({ ...args, model: secondModel(args.images), schema: PAPER2, prompt: args.prompt + `\n\nYou are an independent second examiner. Mark every question yourself, strictly against the mark scheme. For this check give only "questions": one entry per question with its number exactly as given, the marks you award, and a short reason.` });
    const B = new Map(b.questions.map((q) => [norm(q.number), q]));
    const diff = r.questions.filter((q) => { const o = B.get(norm(q.number)); return o && Math.abs(clampMark(o.awarded, q.max) - q.awarded) >= 1; });
    if (!diff.length) return { checked: true, changes: [] };
    const st = await getJSON({ ...args, schema: SETTLEP, effort: "high", prompt: args.prompt + `\n\nTwo examiners marked this paper and disagree on ${diff.length} question${diff.length > 1 ? "s" : ""}. For each one below, decide the correct mark strictly by the mark scheme (only what it credits, and every point it does credit):\n` +
      diff.map((q) => { const o = B.get(norm(q.number)); return `Question ${q.number} (${q.max} marks): examiner A gave ${q.awarded} (${String(why(q)).slice(0, 400)}); examiner B gave ${clampMark(o.awarded, q.max)} (${o.reason})`; }).join("\n") +
      `\n\nquestions: one entry per question listed above, with the final mark and a one-sentence note to the student on what decided it. grade and gradeNote: the estimated grade for the paper after these final marks (use thresholds from the excerpts if given, otherwise label it approximate).` });
    const changes = [];
    for (const q of diff) {
      const f = st.questions.find((x) => norm(x.number) === norm(q.number)); if (!f) continue;
      const fin = clampMark(f.awarded, q.max); if (fin !== q.awarded) changes.push({ number: q.number, topic: q.topic, from: q.awarded, to: fin, note: f.note }); q.awarded = fin; q.dc = fin === q.awarded ? f.note : f.note;
    }
    const old = r.total; r.total = r.questions.reduce((a, q) => a + q.awarded, 0);
    if (changes.length && st.grade) { r.grade = st.grade; if ("gradeNote" in r) r.gradeNote = st.gradeNote; }
    if (r.topics) for (const c of changes) { const t = r.topics.find((t) => t.topic === c.topic); if (t) t.awarded = Math.max(0, Math.min(t.max, t.awarded + c.to - c.from)); }
    return { checked: true, changes, old };
  } catch (e) { return { checked: false, error: e.message, changes: [] }; }
}
const dcPaperHTML = (dc) => !dc ? '<div class="verdict"><span class="spin"></span>A second examiner is checking these marks. The final marks will appear here.</div>'
  : !dc.checked ? `<p class="muted"><i>Not double-checked this time (${esc(dc.error || "error")}). These are the first examiner's marks.</i></p>`
  : !dc.changes.length ? '<div class="verdict good">✅ Double-checked: a second examiner agreed with these marks (any small differences were settled by the mark scheme).</div>'
  : `<div class="verdict">🔁 Double-checked: ${dc.changes.length} mark${dc.changes.length > 1 ? "s were" : " was"} corrected against the mark scheme.<ul>${dc.changes.map((c) => `<li>Q${esc(c.number)}: ${c.from} → <b>${c.to}</b>. ${mdInline(c.note)}</li>`).join("")}</ul></div>`;
const VERIFY = { type: "object", additionalProperties: false, required: ["verdict", "issues", "correctFinal"], properties: {
  verdict: { type: "string", enum: ["correct", "has errors", "unsure"] }, issues: { type: "array", items: { type: "string" } }, correctFinal: { type: "string" } } };
async function secondOpinion(q, a, imgs) {
  const r = await getJSON({ model: secondModel(imgs), system: system(), schema: VERIFY, images: imgs, prompt:
    `A tutor answered a student's question. Check the answer on your own: redo every calculation step by step yourself, and check the facts against the syllabus.\n\nQuestion: ${q}\n\nTutor's answer:\n${a}\n\nverdict: "correct", "has errors" or "unsure". issues: each mistake you found (empty if none). correctFinal: the correct final answer in one line (LaTeX between \\( \\) allowed), or "" if there isn't one.` });
  if (r.verdict === "correct") return `✅ **Double-checked:** a second AI agrees with this answer.${r.correctFinal ? " Final answer: " + r.correctFinal : ""}`;
  if (r.verdict === "has errors") return `⚠️ **A second AI found problems:**\n${r.issues.map((x) => "- " + x).join("\n")}${r.correctFinal ? "\n\nIt gets: " + r.correctFinal : ""}\n\nAsk the tutor to go through it again, or check with your teacher.`;
  return `🤔 **A second AI wasn't sure.** ${r.issues.join(" ")}`;
}

// ================= Model answers =================
const MODEL_SCHEMA = { type: "object", additionalProperties: false, required: ["modelAnswer", "points"], properties: { modelAnswer: { type: "string" },
  points: { type: "array", items: { type: "object", additionalProperties: false, required: ["point", "marks", "inYours"], properties: { point: { type: "string" }, marks: { type: "number" }, inYours: { type: "boolean" } } } } } };
async function modelAnswerHTML({ question, marks, markScheme, answer, images = [] }) {
  const r = await getJSON({ system: system(EXAMINER), schema: MODEL_SCHEMA, images, prompt:
    `Question (${marks} marks): ${question}\n${markScheme ? "Mark scheme:\n" + markScheme + "\n" : ""}Student's answer: ${answer || "(none yet)"}\n\nmodelAnswer: a full-mark answer written the way a top student writes it in the exam (concise, using the mark scheme's key words). points: every marking point the mark scheme credits, with its marks, and inYours = whether the student's answer already earns it.` });
  return `<div class="cmp"><div><h4>Your answer</h4><div class="md">${md(answer || "(not written)")}</div></div><div><h4>Full-mark answer</h4><div class="md">${md(r.modelAnswer)}</div></div></div>
    <h4>Marking points</h4><ul>${r.points.map((p) => `<li class="${p.inYours ? "ok" : "no"}">${p.inYours ? "✓" : "✗"} ${mdInline(p.point)} <span class="muted">(${p.marks} mark${p.marks === 1 ? "" : "s"})</span></li>`).join("")}</ul>`;
}

// ================= Mistake notebook =================
function addMistake(q) {
  const k = ctx().key, ex = saved.mistakes.find((m) => m.k === k && m.question === q.question);
  const item = { k, question: q.question, kind: q.kind || "written", options: q.options || [], correct: q.correct ?? -1, marks: q.marks || 1, markScheme: q.markScheme || "",
    explanation: q.explanation || q.why || "", topic: q.topic || ctx().topic || "General", source: q.source || "", answer: q.answer || "", d: Date.now(), fixed: false };
  if (ex) Object.assign(ex, { answer: item.answer, d: item.d, fixed: false, tries: (ex.tries || 0) + 1 }); else saved.mistakes.push({ id: rid(), tries: 0, ...item });
  persist("mistakes");
}
function fixMistake(id) { const m = saved.mistakes.find((x) => x.id === id); if (m && !m.fixed) { m.fixed = true; m.fixedAt = Date.now(); persist("mistakes"); toast("Mistake fixed! 🔧"); } }
const toQ = (m) => ({ kind: m.kind, question: m.question, options: m.options, correct: m.correct, marks: m.marks, markScheme: m.markScheme, explanation: m.explanation, topic: m.topic, source: m.source, mid: m.id });
const miQuiz = makeQuiz($("miQuiz"), { onAnswer: () => renderMistakes(false) });
function renderMistakes(full = true) {
  const all = saved.mistakes.filter((m) => m.k === ctx().key), open = all.filter((m) => !m.fixed), list = $("miFixed").checked ? all : open;
  $("miStats").innerHTML = `<div><b>${open.length}</b>to fix</div><div><b>${all.length - open.length}</b>fixed</div><div><b>${new Set(open.map((m) => m.topic)).size}</b>topics with mistakes</div>`;
  $("miRetry").disabled = !open.some((m) => m.kind !== "photo");
  if (!full) return;
  const by = {}; for (const m of list.slice().sort((a, b) => b.d - a.d)) (by[m.topic] ||= []).push(m);
  $("miList").innerHTML = list.length ? Object.entries(by).map(([t, ms]) => `<h3>${esc(t)}</h3>` + ms.map((m) => `<div class="q"><h4>${new Date(m.d).toLocaleDateString()}${m.source ? " · " + esc(m.source) : ""}${m.fixed ? ' · <span class="ok">fixed ✓</span>' : m.tries ? ` · wrong ${m.tries + 1} times` : ""}</h4>
      <div class="md">${md(m.question)}</div>${m.kind === "mcq" ? `<div class="md">${m.options.map((o, j) => `${String.fromCharCode(65 + j)}. ${mdInline(o)}`).join("<br>")}</div>` : ""}
      <details><summary>Your answer and the right method</summary><p><b>You wrote:</b> ${esc(m.answer || "(nothing)")}</p><div class="md">${md((m.kind === "mcq" && m.correct >= 0 ? `**Answer: ${String.fromCharCode(65 + m.correct)}**\n\n` : "") + m.markScheme + "\n\n" + m.explanation)}</div></details>
      <div class="row" style="margin-top:8px">${m.kind !== "photo" ? `<button type="button" class="ghost small" data-retry="${m.id}">Retry</button>` : ""}<button type="button" class="ghost small" data-mdel="${m.id}">Delete</button></div></div>`).join("")).join("")
    : '<p class="muted">Nothing here yet. Wrong answers from quizzes, mock exams and Mark my work are saved here automatically.</p>';
}
$("miList").addEventListener("click", (e) => {
  const r = e.target.closest("[data-retry]"), d = e.target.closest("[data-mdel]");
  if (r) { const m = saved.mistakes.find((x) => x.id === r.dataset.retry); miQuiz.set([toQ(m)]); $("miQuiz").scrollIntoView({ behavior: "smooth" }); }
  if (d) { saved.mistakes = saved.mistakes.filter((x) => x.id !== d.dataset.mdel); persist("mistakes"); renderMistakes(); }
});
$("miRetry").addEventListener("click", () => { miQuiz.set(saved.mistakes.filter((m) => m.k === ctx().key && !m.fixed && m.kind !== "photo").sort((a, b) => a.d - b.d).slice(0, 10).map(toQ)); });
$("miFixed").addEventListener("change", () => renderMistakes());
onShow.mist = () => { miQuiz.set([]); renderMistakes(); };

// ================= Notes maker =================
let nDoc = null;
const notesList = () => local.get("notes:" + ctx().key, []);
function renderNotesList() {
  const l = notesList();
  $("nList").innerHTML = l.length ? l.map((n) => `<div class="file"><div><b>${esc(n.title)}</b><span class="muted">${new Date(n.d).toLocaleDateString()}</span></div><div class="row"><button type="button" class="ghost small" data-nopen="${n.id}">Open</button><button type="button" class="ghost small" data-ndel="${n.id}">Delete</button></div></div>`).join("") : '<p class="muted">Notes you make are saved here.</p>';
}
let nText = "";
function showNotes(t) { nText = t; $("nOut").style.display = "block"; $("nOut").innerHTML = md(t); $("nActs").style.display = "flex"; }
$("nList").addEventListener("click", (e) => {
  const o = e.target.closest("[data-nopen]"), d = e.target.closest("[data-ndel]");
  if (o) showNotes(notesList().find((n) => n.id === o.dataset.nopen).text);
  if (d) { local.set("notes:" + ctx().key, notesList().filter((n) => n.id !== d.dataset.ndel)); forgetItem("notes", d.dataset.ndel); renderNotesList(); }
});
$("nUpload").addEventListener("click", () => $("nFile").click());
$("nFile").addEventListener("change", async (e) => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  $("nDocs").innerHTML = `<span class="doc">📄 <b>${esc(f.name)}</b> <span class="muted" id="nNote"><span class="spin"></span>reading…</span></span>`; nDoc = null;
  try { nDoc = await fileForAI(f, (n) => { if ($("nNote")) $("nNote").textContent = n; });
    $("nDocs").innerHTML = `<span class="doc">📄 <b>${esc(f.name)}</b> <span class="muted">${esc(nDoc.note)}</span><button type="button" class="ghost" id="nDocX" aria-label="Remove file">×</button></span>`;
    $("nDocX").addEventListener("click", () => { nDoc = null; $("nDocs").innerHTML = ""; }); }
  catch (err) { $("nDocs").innerHTML = `<span class="err">Couldn't read ${esc(f.name)}: ${esc(err.message)}</span>`; }
});
$("nGo").addEventListener("click", async () => {
  const topic = $("nTopic").value.trim(), paste = $("nPaste").value.trim(); $("nErr").textContent = "";
  if (!topic && !paste && !nDoc) { $("nErr").textContent = "Type a topic, add a file, or paste your notes."; return; }
  const style = { "one page": "a one-page summary (fits on one printed page): headings, short bullet points, key definitions in bold, key equations, and a 'common mistakes' box",
    detailed: "detailed revision notes: every syllabus point for this topic, with explanations, examples and key equations", mindmap: "a mind-map outline: the main topic in the middle and nested bullet branches of short keywords",
    qa: "question-and-answer notes: a list of likely exam questions, each with a short model answer" }[$("nStyle").value];
  const src = (nDoc?.text ? `<document name="${nDoc.name}">\n${nDoc.text}\n</document>\n\n` : "") + (paste ? `<my_notes>\n${paste}\n</my_notes>\n\n` : "");
  const text = `${src}Make ${style}${topic ? ` on "${topic}"` : ""}${src ? ", based on the material above, corrected and completed where it's wrong or missing something this syllabus needs" : " for this syllabus"}. Use the syllabus's own wording for definitions.`;
  busy($("nGo"), true, "Writing notes…"); $("nOut").style.display = "block"; $("nOut").innerHTML = '<span class="spin"></span>Writing…';
  try {
    const t = await streamChat({ system: system(), library: !src ? libReq(topic + " notes", ["Syllabus", "Book", "Document", "Mark scheme"], { k: 6 }) : null,
      messages: [{ role: "user", content: nDoc?.imgs?.length ? [...imgBlocks(nDoc.imgs), { type: "text", text }] : text }], onText: (x) => { $("nOut").innerHTML = md(x); } });
    showNotes(t);
    const l = notesList(); l.unshift({ id: rid(), title: topic || nDoc?.name || paste.slice(0, 40) || "Notes", text: t, d: Date.now() }); local.set("notes:" + ctx().key, l.slice(0, KEEP)); renderNotesList(); syncSoon();
  } catch (e) { $("nErr").textContent = e.message; }
  busy($("nGo"), false);
});
$("nCards").addEventListener("click", async () => {
  busy($("nCards"), true, "Making cards…");
  try { const d = await getJSON({ system: system(), schema: CARD_SCHEMA, effort: "low", partial: true, prompt: `From these revision notes, make 10 to 20 flashcards of the most examinable facts, definitions and equations. Front: a short question. Back: the exact answer, at most 3 lines.\n\n${nText}` });
    (d.cards || []).forEach((c) => addCard(c.front, c.back)); toast(`Added ${d.cards?.length || 0} flashcards. Review them in Flashcards.`); }
  catch (e) { $("nErr").textContent = e.message; }
  busy($("nCards"), false);
});
$("nPrint").addEventListener("click", () => window.print());
onShow.notes = renderNotesList;

// ================= Command words =================
const CMD = [
  ["State", "Give a short answer: a fact, a name or a value. No explanation is needed."],
  ["Define", "Give the exact meaning, in the mark scheme's wording if you can."],
  ["Identify / Name", "Pick out or name something. A word or short phrase is usually enough."],
  ["Describe", "Say what happens or what something is like, with details or data from the question. You don't have to say why."],
  ["Explain", "Say why or how, giving reasons or causes. Link each step with 'because' or 'so'. Each linked reason usually earns a mark."],
  ["Outline", "Give the main points briefly, without the detail."],
  ["Suggest", "Use what you know in a new situation. More than one answer can be right, but it must be sensible and linked to the context."],
  ["Calculate", "Work out a number. Show your working, give the unit, and round sensibly (usually 2 or 3 significant figures)."],
  ["Determine", "Find a value, usually from data or a graph you're given. Show how you got it."],
  ["Compare", "Give similarities and differences, talking about both things in each point (e.g. 'A is faster than B')."],
  ["Contrast", "Give the differences only, talking about both things in each point."],
  ["Discuss", "Give points for and against, or several sides, each with a reason."],
  ["Evaluate", "Weigh up the evidence on both sides (strengths and weaknesses), then give a clear judgement or conclusion."],
  ["Assess", "Judge how important or successful something is, using evidence, and finish with a conclusion."],
  ["Justify", "Give reasons or evidence that support your answer or decision."],
  ["Predict", "Say what will happen, using a pattern or your knowledge. A reason is often not needed."],
  ["Deduce", "Reach a conclusion from the information you're given."],
  ["Sketch", "Draw roughly: the right shape and key features (labelled axes, intercepts), not exact values."],
  ["Plot / Draw", "Draw accurately: points plotted to within half a small square, then a smooth curve or straight line of best fit."],
  ["Show that", "Prove the given result. The answer is already given, so every step of working must be written clearly."],
  ["Analyse", "Break the information down and show how the parts are linked, using the data."],
  ["Comment on", "Give an informed opinion, based on the information given."],
];
$("cwWord").innerHTML = CMD.map(([w]) => `<option>${w}</option>`).join("");
$("cwTable").innerHTML = `<h3>What each command word needs</h3><div class="md"><table><tr><th>Command word</th><th>What to do for full marks</th></tr>${CMD.map(([w, d]) => `<tr><td><b>${w}</b></td><td>${esc(d)}</td></tr>`).join("")}</table></div><p class="muted">Based on the boards' published command-word guides. Check your own syllabus's list for exact wording.</p>`;
const cwQuiz = makeQuiz($("cwQuiz"));
$("cwGo").addEventListener("click", async () => {
  const w = $("cwWord").value, def = CMD.find((c) => c[0] === w)[1]; $("cwErr").textContent = ""; busy($("cwGo"), true, "Writing questions…");
  try { const d = await getQuestions({ system: system(), schema: QUIZ_SCHEMA, library: libReq(w + " " + (ctx().topic || ""), ["Question paper", "Mark scheme"], { k: 6 }), prompt:
    `Write 3 written exam questions for this syllabus that each use the command word "${w}" (${def}). Spread them across topics${ctx().topic ? `, mainly ${ctx().topic}` : ""}. The markScheme must reward exactly what "${w}" requires (and nothing extra), and the explanation must say what "${w}" needed and the most common way students lose marks on it.\n${QUIZ_RULES}` });
    cwQuiz.set(d.questions); } catch (e) { $("cwErr").textContent = e.message; }
  busy($("cwGo"), false);
});

// ================= Practical skills =================
const PRAC = ["Planning an investigation and writing a method", "Independent, dependent and control variables", "Drawing results tables (headings and units)", "Plotting graphs and lines of best fit",
  "Gradients, intercepts and reading values from graphs", "Anomalies, errors and improvements", "Accuracy, precision, reliability and repeat readings", "Uncertainties and percentage uncertainty (A Level)",
  "Choosing and using apparatus", "Safety and hazards", "Drawing conclusions from data", "Chemical tests and observations", "Microscopes, drawings and magnification (biology)"];
$("prSkill").innerHTML = PRAC.map((s) => `<option>${esc(s)}</option>`).join("");
const prQuiz = makeQuiz($("prQuiz"));
onShow.prac = () => {
  const sci = /physics|chemistry|biology|science/i.test(ctx().subject), pp = papers().filter((p) => /practical|alternative|experimental|planning|analysis/i.test(p.p));
  $("prLead").textContent = !sci ? "Practical skills are for Physics, Chemistry, Biology and Science. Pick one of those subjects at the top." :
    pp.length ? `Practice for ${pp.map((p) => p.p).join(", ")}: tables, graphs, variables, errors and improvements.` : "Practice for the practical skills tested in your written papers: tables, graphs, variables, errors and improvements.";
  $("prGo").disabled = !sci;
};
$("prGo").addEventListener("click", async () => {
  const sk = $("prSkill").value; $("prErr").textContent = ""; busy($("prGo"), true, "Setting up the experiment…");
  try { const d = await getQuestions({ system: system(), schema: QUIZ_SCHEMA, library: libReq(sk + " practical experiment results table graph", ["Question paper", "Mark scheme", "Specimen paper"], { k: 8 }), prompt:
    `Write a practical-paper style task for this syllabus that trains "${sk}". Describe a realistic experiment from the syllabus's practical work (with real-looking data in a Markdown table where useful), then ask 4 written questions on it worth 1-4 marks each, like the practical / alternative-to-practical / experimental-skills papers. Use the real past-paper excerpts' style if given. Mark schemes must use the board's practical-paper conventions (units in headings, consistent significant figures, plotting rules, specific improvements rather than "be more careful").\nPut the full experiment description in the first question, and refer back to it in the others.\n${QUIZ_RULES}` });
    prQuiz.set(d.questions); } catch (e) { $("prErr").textContent = e.message; }
  busy($("prGo"), false);
});

// ================= Topic patterns =================
const TOPICS_SCHEMA = { type: "object", additionalProperties: false, required: ["topics"], properties: { topics: { type: "array", items: {
  type: "object", additionalProperties: false, required: ["name", "keywords"], properties: { name: { type: "string" }, keywords: { type: "array", items: { type: "string" } } } } } } };
// Official topics come from the boards' own specifications and syllabuses (public/topics.js), narrowed to the
// papers or units this student takes. Subjects without an official list (English) still use an AI-made list.
function officialTopics(key = ctx().key) {
  const S = (window.SYLLABUS || {})[key]; if (!S) return null;
  const ids = new Set(((window.PAPERS || {})[key] || []).map(unitId)), kw = local.get("topickw:" + key, {});
  const hit = (l) => l.some((u) => ids.has(u));
  return S.topics.filter((t) => !t.u || hit(t.u) || (t.a && hit(t.a)))
    .map((t) => ({ name: t.n, keywords: kw[t.n] || [], units: t.u || null, assumed: !!(t.u && !hit(t.u)) }));
}
function getTopics(key = ctx().key) { return officialTopics(key) || local.get("topics:" + key, null); }
// Which official topic a free-text topic (from marking or an older record) belongs to, so progress groups properly.
function canonTopic(key, t) {
  const S = (window.SYLLABUS || {})[key]; if (!S || !t) return t;
  const n = (x) => String(x).toLowerCase().replace(/\(.*?\)/g, " ").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim(), x = n(t);
  if (!x) return t;
  const exact = S.topics.find((o) => o.n.toLowerCase() === String(t).toLowerCase()) || S.topics.find((o) => n(o.n) === x);
  if (exact) return exact.n;
  const part = S.topics.filter((o) => { const y = n(o.n); return y.length > 3 && (x.includes(y) || y.includes(x)); }).sort((a, b) => n(b.n).length - n(a.n).length)[0];
  if (part) return part.n;
  const kw = local.get("topickw:" + key, {}), byKw = S.topics.find((o) => (kw[o.n] || []).some((k) => k.length > 3 && x.includes(String(k).toLowerCase())));
  return byKw ? byKw.n : t;
}
function topicUnits(t) { return t.assumed ? "also needed for " + (((window.SYLLABUS || {})[ctx().key]?.topics.find((o) => o.n === t.name)?.a) || []).join(", ") : t.units ? t.units.join(", ") : "all papers"; }
function topicsPrompt() {
  const o = officialTopics(); if (!o) return "";
  return `Official syllabus topics${o.length < ((window.SYLLABUS[ctx().key] || {}).topics || []).length ? " for the papers this student takes" : ""}: ${o.map((t) => t.name).join("; ")}. When you name a topic, use one of these names exactly.\n`;
}
// Key words for matching past-paper questions to official topics: asked once per subject, in the background.
let kwBusy = {};
async function ensureKeywords(key = ctx().key) {
  const S = (window.SYLLABUS || {})[key]; if (!S || kwBusy[key]) return;
  const have = local.get("topickw:" + key, {}), need = S.topics.filter((t) => !have[t.n]).map((t) => t.n);
  if (!need.length || local.get("topickwTry:" + key, 0) > Date.now() - 864e5) return;
  kwBusy[key] = true; local.set("topickwTry:" + key, Date.now());
  try {
    for (let i = 0; i < need.length; i += 25) {
      const part = need.slice(i, i + 25);
      const d = await getJSON({ system: system(), schema: TOPICS_SCHEMA, effort: "low", prompt:
        `For each of these official syllabus topics, give 5 to 10 keywords or short phrases that appear in exam questions on that topic and rarely in other topics (for electrolysis: electrolysis, electrode, cathode, anode, electrolyte). Lower case. Use the topic names exactly as given.\n${part.join("\n")}` });
      const kw = local.get("topickw:" + key, {});
      for (const t of d.topics || []) { const n = part.find((x) => x.toLowerCase() === String(t.name).toLowerCase()); if (n) kw[n] = (t.keywords || []).slice(0, 12); }
      local.set("topickw:" + key, kw);
    }
  } catch {} finally { kwBusy[key] = false; }
}
function refreshTopicList() {
  let dl = $("topicDL"); if (!dl) { dl = document.createElement("datalist"); dl.id = "topicDL"; document.body.append(dl); }
  const o = getTopics() || []; dl.innerHTML = o.map((t) => `<option value="${esc(t.name)}">`).join("");
  for (const id of ["topic", "tpQ", "qTopic", "fTopic", "shTopic", "nTopic"]) $(id)?.setAttribute("list", "topicDL");
}
async function topicList(force) {
  if ((window.SYLLABUS || {})[ctx().key]) { if (force) { local.set("topickwTry:" + ctx().key, 0); local.set("topickw:" + ctx().key, {}); } await ensureKeywords(); return officialTopics(); }
  const c = local.get("topics:" + ctx().key, null); if (c && !force) return c;
  const d = await getJSON({ system: system(), schema: TOPICS_SCHEMA, effort: "low", prompt:
    `List the main topics of this current syllabus (15 to 25), in syllabus order, named as the syllabus names them. For each, give 5 to 10 keywords or short phrases that appear in exam questions on that topic and rarely in other topics (for electrolysis: electrolysis, electrode, cathode, anode, electrolyte). Lower case.` });
  local.set("topics:" + ctx().key, d.topics); return d.topics;
}
async function runPatterns(force) {
  $("ptErr").textContent = ""; busy($("ptGo"), true, "Reading your papers…"); const c = ctx();
  try {
    const topics = await topicList(force);
    const r = await (await fetch("/api/library/topics", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: c.code, subject: c.subject, topics }) })).json();
    if (!r.papers) { $("ptOut").innerHTML = '<p class="muted">There are no past question papers for this subject in your Library yet. Get them in the Library tab (Get official papers), then come back.</p>'; }
    else {
      const max = Math.max(1, ...r.rows.flatMap((x) => Object.values(x.counts))), tmax = Math.max(1, ...r.rows.map((x) => x.total));
      $("ptOut").innerHTML = `<p class="muted">From ${r.papers} question paper${r.papers > 1 ? "s" : ""} in your Library. Numbers are pages that mention each topic. Topics near the top came up most. This shows what's common; it can't predict your exam.</p>
        <div class="md" style="overflow-x:auto"><table class="heat"><tr><th>Topic</th>${r.years.map((y) => `<th>${esc(y)}</th>`).join("")}<th>All years</th><th></th></tr>${r.rows.map((x) => `<tr><td>${esc(x.name)}</td>${r.years.map((y) => { const n = x.counts[y] || 0; return `<td style="background:rgba(31,63,209,${(n / max) * 0.75})${n / max > 0.5 ? ";color:#fff" : ""}">${n || ""}</td>`; }).join("")}<td><div class="bar" style="min-width:80px"><i style="width:${Math.round((x.total / tmax) * 100)}%"></i></div></td><td><button type="button" class="ghost small" data-pt="${esc(x.name)}">Practise</button></td></tr>`).join("")}</table></div>`;
    }
  } catch (e) { $("ptErr").textContent = e.message; }
  busy($("ptGo"), false);
}
$("ptGo").addEventListener("click", () => runPatterns(false));
$("ptRedo").addEventListener("click", () => runPatterns(true));
$("ptOut").addEventListener("click", (e) => { const b = e.target.closest("[data-pt]"); if (b) { $("qTopic").value = b.dataset.pt; show("quiz"); $("qGo").click(); } });

// ================= Exam night =================
const enQuiz = makeQuiz($("enQuizBox"));
$("enGo").addEventListener("click", async () => {
  const c = ctx(), weak = weakTopics(c.key, 6), mist = saved.mistakes.filter((m) => m.k === c.key && !m.fixed).slice(-12), sheet = local.get("sheet:" + c.key, "");
  const next = saved.exams.filter((x) => x.k === c.key && new Date(x.date + "T23:59") >= Date.now()).sort((a, b) => a.date.localeCompare(b.date))[0];
  $("enErr").textContent = ""; busy($("enGo"), true, "Writing…"); $("enOut").innerHTML = '<span class="spin"></span>Writing your sheet…';
  try { const t = await streamChat({ system: system(), library: libReq("formula definitions key facts", ["Syllabus"], { k: 4 }), messages: [{ role: "user", content:
    `It's the night before my ${next ? next.paper : c.subject} exam. Make me a calm exam-night review that fits on one or two printed pages:
1. Must-know formulas and definitions: only the most examined ones for ${next ? "this paper" : "this subject"}.
2. My weak spots: ${weak.length ? weak.map((w) => `${w.t} (${w.pct}%)`).join(", ") : "none tracked yet, so use the topics students most often lose marks on"}. For each: 2-3 key points and the most common trap.
3. My mistakes to remember: ${mist.length ? "one line each (the trap and the right idea) for these:\n" + mist.map((m) => `- [${m.topic}] ${m.question.slice(0, 200)}`).join("\n") : "skip this section, there are none saved."}
4. Command words: the 5 most common for this subject and what each needs.
5. Exam-day checklist: equipment, and time per question using the official paper times.
6. Two lines of encouragement.
${sheet ? "\nMy formula sheet, to pick from:\n" + sheet.slice(0, 6000) : ""}` }], onText: (x) => { $("enOut").innerHTML = md(x); } });
    saveText("night", t, c.key); } catch (e) { $("enErr").textContent = e.message; $("enOut").innerHTML = ""; }
  busy($("enGo"), false);
});
$("enQuiz").addEventListener("click", async () => {
  const weak = weakTopics(ctx().key, 5); busy($("enQuiz"), true, "Writing questions…"); $("enErr").textContent = "";
  try { const d = await getQuestions({ system: system(), schema: QUIZ_SCHEMA, effort: "low", prompt: `Write 10 quick multiple-choice questions for a last-night check${weak.length ? `, mostly on my weak topics: ${weak.map((w) => w.t).join(", ")}` : " across the most examined topics"}.\n${QUIZ_RULES}` });
    enQuiz.set(d.questions); } catch (e) { $("enErr").textContent = e.message; }
  busy($("enQuiz"), false);
});
$("enPrint").addEventListener("click", () => window.print());
onShow.night = () => { const t = local.get("night:" + ctx().key, ""); $("enOut").innerHTML = t ? md(t) : ""; };

// ================= Focus timer =================
const fc = { mode: "focus", left: 25 * 60, running: false, t: null, done: 0 };
const fcLen = () => ({ focus: 25, break: 5, long: 15 })[fc.mode] * 60;
function fcDraw() {
  $("fcClock").textContent = `${Math.floor(fc.left / 60)}:${String(fc.left % 60).padStart(2, "0")}`; $("fcMode").textContent = { focus: "Deep focus", break: "Short break", long: "Long break" }[fc.mode]; $("fcModes").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.m === fc.mode));
  $("fcStart").textContent = fc.running ? "Pause" : "Start";
  const today = saved.study.filter((s) => todayStr(new Date(s.d)) === todayStr()).reduce((a, s) => a + s.min, 0);
  $("fcToday").textContent = `Focused today: ${fmtMin(today)}`; $("focusBtn").textContent = fc.running ? `⏱ ${$("fcClock").textContent}` : "⏱ Focus";
}
function beep() { try { const a = new AudioContext(), o = a.createOscillator(), g = a.createGain(); o.frequency.value = 880; g.gain.value = 0.15; o.connect(g).connect(a.destination); o.start(); o.stop(a.currentTime + 0.5); } catch {} }
function logFocus(min) { if (min >= 1) { saved.study.push({ d: Date.now(), min, k: ctx().key }); persist("study"); } }
function fcTick() {
  fc.left = Math.max(0, fc.end - Math.round(Date.now() / 1000));
  if (fc.left <= 0) {
    clearInterval(fc.t); fc.running = false; beep();
    if (fc.mode === "focus") { logFocus(25); fc.done++; const long = fc.done % 4 === 0; toast(long ? "Four sessions done! Take a 15-minute break." : "Focus session done! Take a 5-minute break. ☕"); fc.mode = long ? "long" : "break"; } else { toast("Break over. Ready for another focus session?"); fc.mode = "focus"; }
    fc.left = fcLen();
  }
  fcDraw();
}
$("focusBtn").addEventListener("click", () => { $("focusBox").hidden = !$("focusBox").hidden; fcDraw(); });
$("fcClose").addEventListener("click", () => { $("focusBox").hidden = true; });
$("fcStart").addEventListener("click", () => {
  if (fc.running) { clearInterval(fc.t); fc.running = false; }
  else { fc.running = true; fc.end = Math.round(Date.now() / 1000) + fc.left; fc.t = setInterval(fcTick, 1000); }
  fcDraw();
});
$("fcModes").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b || fc.running) return; fc.mode = b.dataset.m; fc.left = fcLen(); fcDraw(); });
// Background sounds, made in the browser (no audio files): filtered noise for rain, a deep hum, slow waves or white noise.
let snd = null;
function stopSound() { if (snd) { try { snd.ctx.close(); } catch {} snd = null; } }
function playSound(kind) {
  stopSound(); if (!kind) return;
  const ctx2 = new AudioContext(), len = ctx2.sampleRate * 4, buf = ctx2.createBuffer(2, len, ctx2.sampleRate);
  for (let ch = 0; ch < 2; ch++) { const d = buf.getChannelData(ch); let last = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; if (kind === "brown" || kind === "waves") { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w; } }
  const src = ctx2.createBufferSource(); src.buffer = buf; src.loop = true;
  const filt = ctx2.createBiquadFilter(); filt.type = kind === "rain" ? "bandpass" : "lowpass"; filt.frequency.value = { rain: 1800, brown: 500, waves: 700, white: 9000 }[kind]; filt.Q.value = kind === "rain" ? 0.6 : 0.7;
  const gain = ctx2.createGain(); gain.gain.value = (+$("fcVol").value / 100) * (kind === "white" ? 0.15 : 0.5);
  src.connect(filt).connect(gain).connect(ctx2.destination);
  if (kind === "waves") { const lfo = ctx2.createOscillator(), lg = ctx2.createGain(); lfo.frequency.value = 0.08; lg.gain.value = gain.gain.value * 0.8; lfo.connect(lg).connect(gain.gain); lfo.start(); }
  src.start(); snd = { ctx: ctx2, gain, kind };
}
$("fcSound").addEventListener("change", () => { local.set("fcSound", $("fcSound").value); playSound($("fcSound").value); });
$("fcVol").addEventListener("input", () => { if (snd) playSound(snd.kind); });
function drawTodo() {
  const list = local.get("todo", []);
  $("fcTodo").innerHTML = list.map((t, i) => `<label class="tick todo"><input type="checkbox" data-i="${i}" ${t.done ? "checked" : ""}><span class="${t.done ? "done" : ""}">${esc(t.t)}</span><button type="button" class="iconbtn" data-x="${i}" aria-label="Remove task">×</button></label>`).join("");
}
$("fcTodo").addEventListener("change", (e) => { const i = e.target.dataset.i; if (i == null) return; const l = local.get("todo", []); l[i].done = e.target.checked; local.set("todo", l); drawTodo(); });
$("fcTodo").addEventListener("click", (e) => { const i = e.target.closest("[data-x]")?.dataset.x; if (i == null) return; e.preventDefault(); const l = local.get("todo", []); l.splice(+i, 1); local.set("todo", l); drawTodo(); });
$("fcTodoAdd").addEventListener("click", () => { const v = $("fcTodoIn").value.trim(); if (!v) return; const l = local.get("todo", []); l.push({ t: v.slice(0, 120), done: false }); local.set("todo", l.slice(-20)); $("fcTodoIn").value = ""; drawTodo(); });
$("fcTodoIn").addEventListener("keydown", (e) => { if (e.key === "Enter") $("fcTodoAdd").click(); });
drawTodo();
$("fcReset").addEventListener("click", () => {
  if (fc.mode === "focus") logFocus(Math.floor((fcLen() - fc.left) / 60) >= 5 ? Math.floor((fcLen() - fc.left) / 60) : 0);
  clearInterval(fc.t); fc.running = false; fc.mode = "focus"; fc.left = fcLen(); fcDraw();
});

// ================= Points and badges =================
// The streak comes from the server, which counts the work it handled itself: a day counts from 5 questions answered or marked.
let STREAK = { streak: 0, best: 0, left: 1, today: 0, goal: 5, week: [], steps: [] }, streakT = 0;
function refreshStreak(ms = 1200) { clearTimeout(streakT); streakT = setTimeout(loadStreak, ms); }
async function loadStreak() {
  let tz = ""; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch {}
  try { const r = await fetch("/api/streak?tz=" + encodeURIComponent(tz)); if (!r.ok) return; const j = await r.json(), won = j.steps.find((s) => s.free && s.got && !STREAK.steps.find((x) => x.id === s.id)?.got);
    if (JSON.stringify(j) === JSON.stringify(STREAK)) return; const first = !STREAK.steps.length; STREAK = j;
    if (won && !first) toast(`🎁 ${j.streak} days! You earned ${won.label}.`, 6000);
    if (booted) { updatePoints(); if ($("p-home").classList.contains("on")) $("hmStreak").innerHTML = streakHTML(); } } catch {}
}
function stats() {
  const P = saved.progress, graded = P.filter((r) => r.src !== "cards" && !/^MOCK:/.test(r.t)), mocks = P.filter((r) => /^MOCK:/.test(r.t)), cards = P.filter((r) => r.src === "cards");
  const { streak, best } = STREAK;
  const by = {}; for (const r of graded) { const t = (by[r.k + "|" + r.t] ||= { s: 0, m: 0, n: 0 }); t.s += r.s; t.m += r.m; t.n++; }
  const mastered = Object.values(by).filter((t) => t.n >= 5 && t.s / t.m >= 0.8).length;
  const focusMin = saved.study.reduce((a, s) => a + s.min, 0), fixed = saved.mistakes.filter((m) => m.fixed).length;
  const bestMock = Math.max(0, ...mocks.map((m) => Math.round((m.s / m.m) * 100)));
  const points = Math.round(graded.reduce((a, r) => a + r.s, 0) + cards.filter((r) => r.s).length + mocks.length * 25 + Math.floor(focusMin / 5) * 2 + fixed * 5);
  return { streak, best, points, graded: graded.length, mocks: mocks.length, bestMock, cards: cards.length, focusMin, fixed, mastered };
}
const BADGES = [
  ["first", "🌱", "First steps", "Get your first answer marked", (s) => s.graded >= 1],
  ["q50", "📝", "Half century", "50 questions marked", (s) => s.graded >= 50],
  ["q250", "🏅", "Question machine", "250 questions marked", (s) => s.graded >= 250],
  ["mock1", "⏱", "First mock", "Finish a timed mock exam", (s) => s.mocks >= 1],
  ["mock5", "🎯", "Mock marathon", "Finish 5 mock exams", (s) => s.mocks >= 5],
  ["mock80", "🌟", "Top marks", "Score 80% or more in a mock", (s) => s.bestMock >= 80],
  ["streak3", "🔥", "On fire", "Reach a 3-day streak", (s) => s.best >= 3],
  ["streak7", "⚡", "Unstoppable", "Reach a 7-day streak", (s) => s.best >= 7],
  ["streak30", "👑", "Legend", "Reach a 30-day streak", (s) => s.best >= 30],
  ["cards100", "🃏", "Card shark", "Review 100 flashcards", (s) => s.cards >= 100],
  ["fix10", "🔧", "Fixer", "Fix 10 mistakes", (s) => s.fixed >= 10],
  ["focus10", "🧘", "Deep focus", "10 hours of focus sessions", (s) => s.focusMin >= 600],
  ["master", "🧠", "Topic master", "80%+ on a topic over 5 or more answers", (s) => s.mastered >= 1],
  ["master10", "🎓", "Syllabus boss", "Master 10 topics", (s) => s.mastered >= 10],
];
let booted = false;
function updatePoints() {
  const s = stats(); $("pointsChip").textContent = `🔥 ${s.streak} · ${s.points} pts`;
  const fresh = BADGES.filter((b) => b[4](s) && !saved.badges.includes(b[0]));
  if (fresh.length) { saved.badges.push(...fresh.map((b) => b[0])); persist("badges"); if (booted) toast(`New badge: ${fresh[0][1]} ${fresh[0][2]}!`); }
  if ($("ppGain")) $("ppGain").innerHTML = gainHTML();
  if (booted) refreshStreak();
  return s;
}
function renderBadges() {
  const s = updatePoints(), week = saved.study.filter((x) => x.d > Date.now() - 7 * DAY).reduce((a, x) => a + x.min, 0);
  $("pgBadges").innerHTML = `<div class="stat"><div><b>${s.points}</b>points</div><div><b>${s.streak}</b>day streak (best ${s.best})</div><div><b>${fmtMin(week)}</b>focus time this week</div><div><b>${saved.badges.length} / ${BADGES.length}</b>badges</div></div>
    <div class="badges">${BADGES.map((b) => `<div class="badge ${saved.badges.includes(b[0]) ? "" : "off"}"><b>${b[1]}</b>${esc(b[2])}<br><span class="muted">${esc(b[3])}</span></div>`).join("")}</div>
    <p class="muted">Points: 1 per mark earned, 1 per flashcard you know, 25 per mock exam, 2 per 5 minutes of focus, 5 per mistake fixed. A day counts for your streak when you answer ${STREAK.goal} questions, and one day off in any 7 doesn't break it.</p>`;
}
$("pointsChip").addEventListener("click", () => { show("progress"); setTimeout(() => $("pgBadges").scrollIntoView({ behavior: "smooth" }), 50); });

// ================= Quiz a friend =================
async function packCode(prefix, obj) {
  const stream = new Blob([new TextEncoder().encode(JSON.stringify(obj))]).stream().pipeThrough(new CompressionStream("gzip"));
  const buf = new Uint8Array(await new Response(stream).arrayBuffer()); let bin = ""; for (const b of buf) bin += String.fromCharCode(b);
  return prefix + "." + btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
async function unpackCode(code) {
  const m = String(code).replace(/\s+/g, "").match(/^(SMQ1|SMR1)\.([A-Za-z0-9_-]+)$/);
  if (!m) throw new Error("That doesn't look like a Study mate code. Paste the whole code, starting with SMQ1 or SMR1.");
  const b64 = m[2].replace(/-/g, "+").replace(/_/g, "/"), bin = atob(b64 + "===".slice((b64.length + 3) % 4));
  const stream = new Blob([Uint8Array.from(bin, (c) => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream("gzip"));
  return { type: m[1], data: JSON.parse(await new Response(stream).text()) };
}
let quizMeta = null, friendQuiz = null;
const profileName = () => profiles.find((p) => p.id === PROFILE)?.name || "A friend";
const quizScore = () => { const qs = quiz.get(); return { got: qs.reduce((a, q) => a + (q.got ?? 0), 0), max: qs.reduce((a, q) => a + q.marks, 0), done: qs.every((q) => q.got != null) }; };
function quizDone() {
  const sc = quizScore();
  if (quizMeta) local.set("shared:" + quizMeta.id, { got: sc.got, max: sc.max });
  if (friendQuiz) {
    packCode("SMR1", { id: friendQuiz.id, name: profileName(), got: sc.got, max: sc.max }).then((code) => {
      $("qShareBox").innerHTML = `<div class="box"><b>You scored ${sc.got}/${sc.max}${friendQuiz.score ? `. ${esc(friendQuiz.from)} scored ${friendQuiz.score.got}/${friendQuiz.score.max}` : ""}.</b>
        <p class="muted">Send this result code back to ${esc(friendQuiz.from)} so they can compare:</p><textarea class="sharecode" readonly>${code}</textarea><button type="button" class="ghost small copy">Copy</button></div>`; });
  }
}
$("qShare").addEventListener("click", async () => {
  const qs = quiz.get(); if (!qs.length) return;
  quizMeta ||= { id: rid() };
  const sc = quizScore();
  const code = await packCode("SMQ1", { id: quizMeta.id, from: profileName(), label: ctx().label, key: ctx().key, score: sc.done ? { got: sc.got, max: sc.max } : null,
    questions: qs.map((q) => ({ kind: q.kind, question: q.question, options: q.options, correct: q.correct, marks: q.marks, markScheme: q.markScheme, explanation: q.explanation, topic: q.topic, source: q.source })) });
  $("qShareBox").innerHTML = `<div class="box"><p class="muted">Send this code to a friend (WhatsApp, email…). They open Study mate AI, go to <b>Quiz me</b>, click <b>Open a friend's quiz</b> and paste it.${sc.done ? "" : " Finish the quiz first if you want your score included."}</p>
    <textarea class="sharecode" readonly>${code}</textarea><div class="row"><button type="button" class="ghost small copy">Copy</button><button type="button" class="ghost small" id="qDl">Save as a file</button></div></div>`;
  $("qDl").addEventListener("click", () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([code], { type: "text/plain" })); a.download = `quiz-${ctx().subject.replace(/\W+/g, "-")}.txt`; a.click(); });
});
$("qOpen").addEventListener("click", () => {
  $("qShareBox").innerHTML = `<div class="box"><label>Paste a quiz code or a result code from a friend<textarea class="sharecode" id="qCode"></textarea></label><div class="row" style="margin-top:8px"><button type="button" id="qCodeGo">Open</button></div><div class="err" id="qCodeErr"></div></div>`;
  $("qCodeGo").addEventListener("click", async () => {
    try {
      const { type, data } = await unpackCode($("qCode").value);
      if (type === "SMQ1") {
        friendQuiz = data; quizMeta = null; quiz.set(data.questions); $("qShare").disabled = true;
        $("qShareBox").innerHTML = `<div class="box">Quiz from <b>${esc(data.from)}</b>: ${esc(data.label)}, ${data.questions.length} questions.${data.key !== ctx().key ? " (It's for a different subject from the one picked above, which is fine.)" : ""} Answer them below; when you finish you'll get a code to send back.</div>`;
      } else {
        const mine = local.get("shared:" + data.id, null);
        $("qShareBox").innerHTML = `<div class="box"><b>${esc(data.name)}</b> scored <b>${data.got}/${data.max}</b> on your quiz.${mine ? ` You scored <b>${mine.got}/${mine.max}</b>. ${mine.got > data.got ? "You win this one! 🏆" : mine.got < data.got ? "They win this one. Rematch? 😄" : "It's a draw! 🤝"}` : " (Finish the quiz on this computer to compare.)"}</div>`;
      }
    } catch (e) { $("qCodeErr").textContent = e.message; }
  });
});
$("qShareBox").addEventListener("click", (e) => { const b = e.target.closest(".copy"); if (!b) return; const ta = b.closest(".box").querySelector("textarea"); ta.select(); navigator.clipboard?.writeText(ta.value).then(() => toast("Copied."), () => document.execCommand("copy")); });

// ================= Parent or teacher report =================
$("pgReport").addEventListener("click", () => { rv.mode = "week"; rv.off = 0; show("review"); });
$("pgReportOld")?.addEventListener("click", () => {
  const since = Date.now() - 7 * DAY, P = saved.progress.filter((r) => r.d >= since), s = stats();
  const graded = P.filter((r) => r.src !== "cards" && !/^MOCK:/.test(r.t)), pct = (rs) => { const m = rs.reduce((a, r) => a + r.m, 0); return m ? Math.round((rs.reduce((a, r) => a + r.s, 0) / m) * 100) : null; };
  const subjects = [...new Set(saved.progress.map((r) => r.k))], focus = saved.study.filter((x) => x.d >= since).reduce((a, x) => a + x.min, 0);
  const mocks = P.filter((r) => /^MOCK:/.test(r.t)), fixed = saved.mistakes.filter((m) => m.fixedAt >= since).length, open = saved.mistakes.filter((m) => !m.fixed).length;
  const rows = subjects.map((k) => { const all = saved.progress.filter((r) => r.k === k && r.src !== "cards" && !/^MOCK:/.test(r.t)), wk = all.filter((r) => r.d >= since);
    return `<tr><td>${esc(keyLabel(k))}</td><td>${wk.length}</td><td>${pct(wk) ?? "–"}${pct(wk) != null ? "%" : ""}</td><td>${pct(all) ?? "–"}${pct(all) != null ? "%" : ""}</td><td>${weakTopics(k, 3).map((w) => `${esc(w.t)} (${w.pct}%)`).join("<br>") || "–"}</td></tr>`; }).join("");
  const exams = saved.exams.filter((x) => new Date(x.date + "T23:59") >= Date.now()).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 6);
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Weekly report: ${esc(profileName())}</title><style>body{font:14px/1.5 system-ui,sans-serif;color:#141a33;max-width:780px;margin:24px auto;padding:0 16px}h1{color:#1f3fd1;margin:0}h2{font-size:17px;margin:22px 0 8px;border-bottom:2px solid #1f3fd1;padding-bottom:4px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #dfe4f5;padding:6px 8px;text-align:left;vertical-align:top}.k{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}.k div{border:1px solid #dfe4f5;border-radius:8px;padding:10px}.k b{display:block;font-size:24px;color:#1f3fd1}.m{color:#5a6180}@media print{button{display:none}}</style></head><body>
    <h1>Study mate AI: weekly report</h1><p class="m"><b>${esc(profileName())}</b> · ${new Date(since).toLocaleDateString()} to ${new Date().toLocaleDateString()}</p>
    <div class="k"><div><b>${fmtMin(focus)}</b>focus time</div><div><b>${graded.length}</b>questions marked</div><div><b>${pct(graded) ?? "–"}${pct(graded) != null ? "%" : ""}</b>average score</div><div><b>${s.streak}</b>day study streak</div></div>
    <h2>By subject</h2>${subjects.length ? `<table><tr><th>Subject</th><th>Questions this week</th><th>Score this week</th><th>Score overall</th><th>Weakest topics</th></tr>${rows}</table>` : "<p>No marked work yet.</p>"}
    <h2>Mock exams this week</h2>${mocks.length ? `<table><tr><th>Paper</th><th>Date</th><th>Score</th><th>Estimated grade</th></tr>${mocks.map((m) => `<tr><td>${esc(keyLabel(m.k))}: ${esc(m.t.slice(6))}</td><td>${new Date(m.d).toLocaleDateString()}</td><td>${m.s}/${m.m} (${Math.round((m.s / m.m) * 100)}%)</td><td>${esc(m.g || "–")}</td></tr>`).join("")}</table>` : "<p>None this week.</p>"}
    <h2>Mistakes and badges</h2><p>${fixed} mistake${fixed === 1 ? "" : "s"} fixed this week; ${open} still to fix. Badges earned: ${saved.badges.length} of ${BADGES.length}${saved.badges.length ? " (" + BADGES.filter((b) => saved.badges.includes(b[0])).map((b) => b[1] + " " + b[2]).join(", ") + ")" : ""}.</p>
    ${exams.length ? `<h2>Coming exams</h2><table>${exams.map((x) => `<tr><td>${esc(x.label)}: ${esc(x.paper)}</td><td>${new Date(x.date + "T12:00").toLocaleDateString()}</td><td>${Math.ceil((new Date(x.date + "T09:00") - Date.now()) / DAY)} days</td></tr>`).join("")}</table>` : ""}
    <p class="m" style="margin-top:24px">Scores come from AI marking of practice work and are a guide, not official results.</p><button onclick="print()">Print or save as PDF</button></body></html>`;
  const w = window.open("", "_blank"); if (!w) { toast("Allow pop-ups for this page to open the report."); return; }
  w.document.write(html); w.document.close(); setTimeout(() => w.print(), 400);
});

// ================= Review: daily and weekly, from saved results (no AI) =================
// Days are the student's own local days; weeks run Monday to Sunday.
const rv = { mode: "day", off: 0 };
const dayStart = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const addDays = (t, n) => { const d = new Date(t); d.setDate(d.getDate() + n); return d.getTime(); };
function rvRange(mode, off) {
  if (mode === "day") { const a = addDays(dayStart(Date.now()), off); return [a, addDays(a, 1)]; }
  const t = dayStart(Date.now()), mon = addDays(t, -((new Date(t).getDay() + 6) % 7)), a = addDays(mon, off * 7); return [a, addDays(a, 7)];
}
function rvStats(a, b) {
  const inR = (t) => t >= a && t < b, P = saved.progress.filter((r) => inR(r.d));
  const qs = P.filter((r) => r.src !== "cards" && !/^MOCK:/.test(r.t)), mocks = P.filter((r) => /^MOCK:/.test(r.t)), cards = P.filter((r) => r.src === "cards");
  const got = qs.reduce((x, r) => x + r.s, 0), max = qs.reduce((x, r) => x + r.m, 0);
  const topics = new Map(); for (const r of qs) { const key = r.k + "|" + r.t, o = topics.get(key) || { k: r.k, t: r.t, s: 0, m: 0, n: 0 }; o.s += r.s; o.m += r.m; o.n++; topics.set(key, o); }
  const tl = [...topics.values()].map((o) => ({ ...o, pct: Math.round((o.s / Math.max(1, o.m)) * 100) }));
  return { qs, mocks, cards, got, max, lost: max - got, acc: max ? Math.round((got / max) * 100) : null, topics: tl,
    made: saved.mistakes.filter((m) => inR(m.d)).length, fixed: saved.mistakes.filter((m) => m.fixedAt && inR(m.fixedAt)).length,
    focus: saved.study.filter((x) => inR(x.d)).reduce((x, y) => x + y.min, 0) };
}
const rvDelta = (now, before, unit = "") => (now == null || before == null || now === before ? "" : `<span class="${now > before ? "rvup" : "rvdown"}">${now > before ? "▲" : "▼"} ${Math.abs(now - before)}${unit} vs last week</span>`);
function rvAdvice(st, week) {
  const open = saved.mistakes.filter((m) => !m.fixed), weak = st.topics.filter((t) => t.m >= 2).sort((x, y) => x.pct - y.pct)[0], out = [];
  if (weak && weak.pct < 70) out.push(`Practise **${weak.t}** (${keyLabel(weak.k)}): you scored ${weak.pct}% on it${week ? " this week" : " today"}.`);
  if (open.length) out.push(`Redo your **${open.length} open mistake${open.length > 1 ? "s" : ""}** on the Mistakes page until each one is fixed.`);
  if (week) { const n = st.qs.length; out.push(n < 20 ? "Answer at least **20 questions** next week, a few each day." : `Beat this week: answer **${n + 10} or more questions** next week.`); if (!st.mocks.length) out.push("Sit **one timed mock** to see your grade under exam conditions."); }
  if (!out.length) out.push(week ? "Keep going: pick a topic you haven't practised yet and do 10 questions on it." : "Do 10 questions on a topic you haven't practised yet.");
  return week ? out.slice(0, 3) : out.slice(0, 1);
}
function renderReview() {
  const [a, b] = rvRange(rv.mode, rv.off), st = rvStats(a, b), week = rv.mode === "week";
  $("rvMode").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x.dataset.v === rv.mode));
  const fmt = (t, o) => new Date(t).toLocaleDateString(undefined, o);
  $("rvLabel").textContent = week ? `${fmt(a, { day: "numeric", month: "short" })} – ${fmt(addDays(b, -1), { day: "numeric", month: "short", year: "numeric" })}` : rv.off === 0 ? "Today" : rv.off === -1 ? "Yesterday" : fmt(a, { weekday: "long", day: "numeric", month: "long" });
  $("rvNext").disabled = rv.off >= 0;
  const empty = !st.qs.length && !st.mocks.length && !st.cards.length && !st.made && !st.fixed && !st.focus;
  if (empty) { $("rvBox").innerHTML = `<div class="tile empty"><p><b>Nothing saved for ${week ? "this week" : rv.off === 0 ? "today" : "this day"} yet.</b></p><p class="muted">Answer some questions in Practice, Quiz me or a mock, and your review fills in here.</p><p>${mdInline(rvAdvice(st, week)[0])}</p></div>`; return; }
  const prev = week ? rvStats(addDays(a, -7), a) : null;
  const kp = (v, label, d = "") => `<div><b class="serif">${v}</b><small>${label}</small>${d ? `<div class="small">${d}</div>` : ""}</div>`;
  let html = `<div class="rvk">${kp(st.qs.length, "questions done", week ? rvDelta(st.qs.length, prev.qs.length) : "")}${kp(st.acc == null ? "–" : st.acc + "%", "accuracy", week ? rvDelta(st.acc, prev.acc, "%") : "")}${kp(st.got, "marks gained", week ? rvDelta(st.got, prev.got) : "")}${kp(st.lost, "marks lost")}${kp(st.made, "mistakes made")}${kp(st.fixed, "mistakes fixed", week ? rvDelta(st.fixed, prev.fixed) : "")}${st.focus || (week && prev.focus) ? kp(fmtMin(st.focus), "focus time", week ? rvDelta(st.focus, prev.focus, " min") : "") : ""}${st.cards.length ? kp(st.cards.length, "flashcards reviewed") : ""}</div>`;
  if (week) {
    const days = Array.from({ length: 7 }, (_, i) => { const d0 = addDays(a, i); return { l: fmt(d0, { weekday: "short" }), n: st.qs.filter((r) => r.d >= d0 && r.d < addDays(d0, 1)).length }; }), mx = Math.max(1, ...days.map((d) => d.n));
    html += `<div class="tile"><b>Questions each day</b><div class="rvbars">${days.map((d) => `<div><span>${d.n || ""}</span><i style="height:${Math.round((d.n / mx) * 70)}%"></i><span>${d.l}</span></div>`).join("")}</div></div>`;
  }
  const ranked = st.topics.filter((t) => t.m >= 2).sort((x, y) => y.pct - x.pct);
  if (st.topics.length) html += week
    ? `<div class="grid2"><div class="tile"><b>Best topics</b>${ranked.slice(0, Math.min(3, Math.ceil(ranked.length / 2))).map((t) => `<div class="trow"><span>${esc(t.t)} <span class="muted small">${esc(keyLabel(t.k))}</span></span><b>${t.pct}%</b></div>`).join("") || '<p class="muted">Not enough marks yet.</p>'}</div><div class="tile"><b>Weakest topics</b>${ranked.slice(Math.min(3, Math.ceil(ranked.length / 2))).slice(-3).reverse().filter((t) => t.pct < 100).map((t) => `<div class="trow"><span>${esc(t.t)} <span class="muted small">${esc(keyLabel(t.k))}</span></span><b>${t.pct}%</b></div>`).join("") || '<p class="muted">Nothing weak this week.</p>'}</div></div>`
    : `<div class="tile"><b>Topics studied</b>${st.topics.sort((x, y) => x.pct - y.pct).map((t) => `<div class="trow"><span>${esc(t.t)} <span class="muted small">${esc(keyLabel(t.k))} · ${t.n} question${t.n > 1 ? "s" : ""}</span></span><div class="bar"><i style="width:${t.pct}%;background:${heatColor(t.pct)}"></i></div><b>${t.s}/${t.m}</b></div>`).join("")}</div>`;
  if (st.mocks.length) html += `<div class="tile"><b>Mocks and checked papers</b><table class="sctable"><tr><th>Paper</th><th>Date</th><th>Score</th><th>Estimated grade</th></tr>${st.mocks.map((m) => `<tr><td>${esc(keyLabel(m.k))}: ${esc(m.t.slice(6))}</td><td>${fmt(m.d, { weekday: "short", day: "numeric", month: "short" })}</td><td>${m.s}/${m.m} (${Math.round((m.s / Math.max(1, m.m)) * 100)}%)</td><td>${esc(m.g || "–")}</td></tr>`).join("")}</table></div>`;
  const adv = rvAdvice(st, week);
  html += `<div class="tile"><b>${week ? "Goals for next week" : rv.off === 0 ? "One thing to do tomorrow" : "One thing to do next"}</b>${week ? `<ol>${adv.map((x) => `<li>${mdInline(x)}</li>`).join("")}</ol>` : `<p>${mdInline(adv[0])}</p>`}</div>`;
  if (st.qs.length < 5) html += `<p class="muted small">There isn't much data for this ${week ? "week" : "day"} yet, so treat these numbers as a rough guide.</p>`;
  $("rvBox").innerHTML = html;
}
$("rvMode").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; rv.mode = b.dataset.v; rv.off = 0; renderReview(); });
$("rvPrev").addEventListener("click", () => { rv.off--; renderReview(); });
$("rvNext").addEventListener("click", () => { if (rv.off < 0) { rv.off++; renderReview(); } });
$("rvToday").addEventListener("click", () => { rv.off = 0; renderReview(); });
$("rvPrint").addEventListener("click", () => {
  const w = window.open("", "_blank"); if (!w) { toast("Allow pop-ups for this page to print the review."); return; }
  w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Study mate AI review: ${esc(profileName())}</title><style>body{font:14px/1.5 system-ui,sans-serif;color:#141a33;max-width:800px;margin:24px auto;padding:0 16px}.rvk{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:12px}.rvk>div,.tile{border:1px solid #dfe4f5;border-radius:10px;padding:10px;margin-bottom:10px}.rvk b{display:block;font-size:22px}.rvup{color:#1a7f37}.rvdown{color:#c62828}.trow{display:flex;justify-content:space-between;gap:8px;padding:3px 0}.bar{display:none}.muted{color:#5a6180}.small{font-size:12px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #dfe4f5;padding:5px 7px;text-align:left}.rvbars{display:flex;align-items:flex-end;gap:6px;height:90px}.rvbars div{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%}.rvbars i{display:block;width:100%;background:#1f3fd1;min-height:2px}.grid2{display:grid;grid-template-columns:1fr 1fr;gap:10px}@media print{button{display:none}}</style></head><body>
    <h1 style="margin:0">Study mate AI: ${rv.mode === "week" ? "weekly" : "daily"} review</h1><p class="muted"><b>${esc(profileName())}</b> · ${esc($("rvLabel").textContent)}</p>${$("rvBox").innerHTML}
    <p class="muted" style="margin-top:20px">Scores come from AI marking of practice work (double-checked by a second examiner) and are a guide, not official results.</p><button onclick="print()">Print or save as PDF</button></body></html>`);
  w.document.close(); setTimeout(() => w.print(), 400);
});
onShow.review = renderReview;

// ================= Accounts and sign-in =================
let profiles = [{ id: PROFILE, name: "Me" }], me = null;
const post = (url, body) => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) }).then(async (r) => ({ ok: r.ok, ...(await r.json().catch(() => ({}))) }));
let authMode = "login", authInfo = null, authPlan = "";
const fieldEl = { name: "aName", user: "aUser", code: "aCode", password: "aPass", invite: "aInv" };
function clearErrs() { document.querySelectorAll("#authForm .ferr").forEach((e) => (e.textContent = "")); document.querySelectorAll("#authForm input").forEach((i) => i.classList.remove("bad")); $("authErr").textContent = ""; }
function showErr(r) {
  const f = r.field && document.querySelector(`#authForm .ferr[data-f="${r.field}"]`);
  if (f && !f.closest("label").hidden) { f.textContent = r.error; $(fieldEl[r.field]).classList.add("bad"); $(fieldEl[r.field]).focus(); } else $("authErr").textContent = r.error || "Something went wrong.";
}
function pwStrength(pw) {
  if (!pw) return null; let sc = 0;
  if (pw.length >= 8) sc++; if (pw.length >= 12) sc++; if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) sc++; if (/\d/.test(pw)) sc++; if (/[^A-Za-z0-9]/.test(pw)) sc++;
  if (/^(.)\1+$/.test(pw) || /^(password|12345678|qwerty)/i.test(pw)) sc = 0;
  return pw.length < 8 ? { w: 15, t: `${8 - pw.length} more character${8 - pw.length > 1 ? "s" : ""}`, c: "var(--bad,#e5484d)" } : sc <= 2 ? { w: 40, t: "Weak", c: "#e5a00d" } : sc === 3 ? { w: 70, t: "Good", c: "var(--gold)" } : { w: 100, t: "Strong", c: "#3fb950" };
}
function drawMeter() { const m = $("aMeter"), st = pwStrength($("aPass").value); m.hidden = authMode === "login" || !st; if (st) { m.querySelector("i").style.cssText = `--w:${st.w}%;--mc:${st.c}`; m.querySelector("em").textContent = st.t; } }
function setAuthMode(m) {
  authMode = m; const up = m === "signup", rec = m === "recover";
  $("authTitle").textContent = up ? "Create your account" : rec ? "Reset your password" : "Welcome back";
  $("authSub").textContent = up ? "Your progress, chats and mistakes are saved to your own account." : rec ? "Use the recovery code you saved. No code? Ask the owner of the app to reset your password." : "Sign in to carry on studying.";
  $("aNameL").hidden = !up; $("aInvL").hidden = !(up && authInfo?.inviteNeeded); $("aClaimL").hidden = !(up && authInfo?.unclaimed?.length); $("aCodeL").hidden = !rec;
  $("aPassT").textContent = rec ? "New password" : "Password";
  $("aPass").autocomplete = up || rec ? "new-password" : "current-password"; $("aPass").placeholder = up || rec ? "At least 8 characters" : "Your password";
  $("authGo").textContent = up ? "Create account" : rec ? "Reset password" : "Sign in";
  $("authQ").textContent = up ? "Already have an account?" : rec ? "Remembered it?" : "New here?"; $("authSwitch").textContent = up || rec ? "Sign in" : "Create an account";
  $("authForgot").hidden = m !== "login"; $("aPriv").hidden = !up; clearErrs(); drawMeter();
  if (!authInfo?.signupOpen && m === "login") { $("authQ").textContent = "No account? Ask the owner of the app or an admin to make one for you."; $("authSwitch").hidden = true; } else $("authSwitch").hidden = false;
  if (m === "login" && authInfo?.ended) $("authErr").textContent = `Your account ended on ${authInfo.ended}. Ask the owner of the app or an admin to extend it. Your progress is kept.`;
  (up ? $("aName") : $("aUser")).focus();
}
function showAuth(info) {
  authInfo = info || {}; document.body.classList.add("locked"); $("authPage").hidden = false;
  const un = authInfo.unclaimed || [];
  $("aClaim").innerHTML = un.map((p) => `<option value="${esc(p.id)}">Yes, keep ${esc(p.name)}'s progress</option>`).join("") + '<option value="">No, start fresh</option>';
  const inv = new URLSearchParams(location.search).get("invite");      // invite links fill in the code
  const pt = new URLSearchParams(location.search).get("plan"); if (pt) authPlan = pt.slice(0, 2000);
  if (inv) { $("aInv").value = inv.slice(0, 40); history.replaceState(null, "", location.pathname); }
  $("aPlanNote").hidden = !authPlan; if (authPlan) { try { const pl = JSON.parse(atob(authPlan.split(".")[0].replace(/-/g, "+").replace(/_/g, "/"))); $("aPlanNote").textContent = "Your invite sets you up for " + planLabel(pl) + "."; } catch { $("aPlanNote").hidden = true; } }
  setAuthMode(authInfo.signupOpen && (inv || !authInfo.hasAccounts) ? "signup" : "login");
}
$("authSwitch").addEventListener("click", () => setAuthMode(authMode === "login" ? "signup" : "login"));
$("authForgotBtn").addEventListener("click", () => setAuthMode("recover"));
$("aEye").addEventListener("click", () => { const show = $("aPass").type === "password"; $("aPass").type = show ? "text" : "password"; $("aEye").textContent = show ? "Hide" : "Show"; $("aEye").setAttribute("aria-pressed", show); $("aEye").setAttribute("aria-label", show ? "Hide password" : "Show password"); });
for (const ev of ["keydown", "keyup"]) $("aPass").addEventListener(ev, (e) => { if (e.getModifierState) $("aCaps").hidden = !e.getModifierState("CapsLock"); });
$("aPass").addEventListener("input", drawMeter);
$("authForm").addEventListener("input", (e) => { if (e.target.classList.contains("bad")) { e.target.classList.remove("bad"); const f = e.target.closest("label")?.querySelector(".ferr"); if (f) f.textContent = ""; } });
function showCode(code, then) {
  $("authPage").hidden = false; document.body.classList.add("locked");
  $("authForm").innerHTML = `<div class="authbrand"><span class="logo big" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 3 2 8l10 5 10-5z"/><path d="M6 10.5V16c0 1.5 2.7 3 6 3s6-1.5 6-3v-5.5"/></svg></span><b class="serif">Study mate AI</b></div>
    <h1>Save your recovery code</h1><p class="muted">If you forget your password, this code lets you reset it yourself. It works once, and you get a new one each time you use it. Keep it somewhere safe, like a photo or a note. It won't be shown again.</p>
    <div class="codebox" id="rcCode">${esc(code)}</div><div class="row" style="justify-content:center"><button type="button" class="ghost" id="rcCopy">Copy</button></div>
    <label class="tick"><input type="checkbox" id="rcOk"> I've saved it somewhere safe</label><button type="button" class="authbtn gold" id="rcGo" disabled>Continue</button>`;
  $("rcCopy").addEventListener("click", () => navigator.clipboard?.writeText(code).then(() => toast("Copied.")));
  $("rcOk").addEventListener("change", () => ($("rcGo").disabled = !$("rcOk").checked)); $("rcGo").addEventListener("click", then);
}
$("authForm").addEventListener("submit", async (e) => {
  e.preventDefault(); if ($("fpGo")) return; clearErrs();
  const body = { user: $("aUser").value, password: $("aPass").value };
  if (!body.user.trim()) return showErr({ error: "Type your username.", field: "user" });
  if (!body.password) return showErr({ error: authMode === "login" ? "Type your password." : "Choose a password.", field: "password" });
  if (authMode !== "login" && body.password.length < 8) return showErr({ error: "Use at least 8 characters.", field: "password" });
  if (authMode === "signup") Object.assign(body, { name: $("aName").value, invite: $("aInv").value, claim: $("aClaimL").hidden ? "" : $("aClaim").value, planToken: authPlan });
  if (authMode === "recover") body.code = $("aCode").value;
  busy($("authGo"), true, authMode === "signup" ? "Creating…" : authMode === "recover" ? "Resetting…" : "Signing in…");
  const r = await post("/api/account/" + authMode, body).catch(() => ({ error: "Couldn't reach the app. Check your internet, or that START.bat is running." }));
  busy($("authGo"), false);
  if (!r.ok) return showErr(r);
  localStorage.setItem("sm:profile", JSON.stringify(r.user.id));
  if (r.code) showCode(r.code, () => location.reload()); else location.reload();
});
// A new account (or one whose password was reset by the owner or an admin) chooses its own password first.
function firstPassword(u) {
  $("authPage").hidden = false; document.body.classList.add("locked");
  $("authForm").innerHTML = `<div class="authbrand"><span class="logo big" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 3 2 8l10 5 10-5z"/><path d="M6 10.5V16c0 1.5 2.7 3 6 3s6-1.5 6-3v-5.5"/></svg></span><b class="serif">Study mate AI</b></div>
    <h1>Choose your own password</h1><p class="muted">Hi ${esc(u.name)}. You signed in with a temporary password. Pick your own now, so only you know it.</p>
    <label>Temporary password<input type="password" id="fpOld" autocomplete="current-password"></label>
    <label>New password<input type="password" id="fpNew" autocomplete="new-password" placeholder="At least 8 characters"></label>
    <label>New password again<input type="password" id="fpNew2" autocomplete="new-password"></label>
    <div class="err" id="fpErr" role="alert"></div><button type="submit" class="authbtn gold" id="fpGo">Save my password</button>
    <p class="authswitch"><button type="button" class="linkbtn" id="fpOut">Log out</button></p>`;
  $("fpOut").addEventListener("click", logout); $("fpOld").focus();
  $("authForm").onsubmit = async (e) => {
    e.preventDefault(); e.stopImmediatePropagation(); const n = $("fpNew").value;
    if (n.length < 8) return ($("fpErr").textContent = "Use at least 8 characters.");
    if (n !== $("fpNew2").value) return ($("fpErr").textContent = "The two new passwords don't match.");
    const r = await post("/api/account/password", { old: $("fpOld").value, password: n }); if (!r.ok) return ($("fpErr").textContent = r.error || "Couldn't save.");
    const c = await post("/api/account/newcode", { password: n }); if (c.code) showCode(c.code, () => location.reload()); else location.reload();
  };
}
async function logout() { await post("/api/account/logout").catch(() => {}); location.reload(); }
$("accCode").addEventListener("click", () => accForm(`<p class="muted" style="margin-top:0">A recovery code lets you reset a forgotten password yourself. Getting a new one cancels the old one.</p><label>Your password<input id="afPw" type="password" autocomplete="current-password"></label>`, async () => {
  const r = await post("/api/account/newcode", { password: $("afPw").value }); if (r.ok) { $("accForm").innerHTML = ""; $("accForm").insertAdjacentHTML("beforeend", `<div class="box" style="margin:0"><p>Your new recovery code. Save it somewhere safe: it won't be shown again.</p><div class="codebox">${esc(r.code)}</div></div>`); return { ok: false, keep: true }; } return r; }));
$("accInvite").addEventListener("click", async () => { const r = await (await fetch("/api/account/invite")).json(); if (!r.code) return toast(r.error || "No invite code is set."); const link = location.origin + "/?invite=" + encodeURIComponent(r.code); navigator.clipboard?.writeText(link).then(() => toast("Invite link copied. Send it to students you trust."), () => toast("Invite link: " + link)); });
$("logoutBtn").addEventListener("click", logout); $("accOut").addEventListener("click", logout);
function renderMe() {
  $("meName").textContent = me.name; $("meAvatar").textContent = (me.name.trim()[0] || "?").toUpperCase(); $("meName").title = "@" + me.user;
  $("accInfo").innerHTML = `Signed in as <b>${esc(me.name)}</b> (username <b>${esc(me.user)}</b>).` + (me.ends ? ` Your account runs until <b>${dstr(me.ends)}</b> (${Math.max(0, Math.ceil((me.ends - Date.now()) / DAY))} days left).` : "");
}
function accForm(html, go) {
  $("accForm").innerHTML = `<div class="box" style="margin:0">${html}<div class="err" id="afErr"></div><div class="row" style="margin-top:10px"><button type="button" id="afGo">Save</button><button type="button" class="ghost" id="afNo">Cancel</button></div></div>`;
  $("accForm").querySelector("input")?.focus();
  $("afNo").addEventListener("click", () => ($("accForm").innerHTML = ""));
  $("afGo").addEventListener("click", async () => { const r = await go(); if (r.ok) $("accForm").innerHTML = ""; else if (!r.keep) $("afErr").textContent = r.error || "Couldn't save."; });
}
$("accRen").addEventListener("click", () => accForm(`<label>Your name<input id="afName" maxlength="40" value="${esc(me.name)}"></label>`, async () => {
  const r = await post("/api/account/rename", { name: $("afName").value }); if (r.ok) { me.name = $("afName").value.trim(); profiles = [me]; renderMe(); toast("Name changed."); } return r; }));
$("accPw").addEventListener("click", () => accForm(`<div class="grid2"><label>Current password<input id="afOld" type="password" autocomplete="current-password"></label><label>New password<input id="afNew" type="password" autocomplete="new-password"></label></div>`, async () => {
  const r = await post("/api/account/password", { old: $("afOld").value, password: $("afNew").value }); if (r.ok) toast("Password changed. Other devices were signed out."); return r; }));
$("accDel").addEventListener("click", () => accForm(`<p style="margin:0 0 8px">This removes your account. Chats and notes saved to your account, and your reminders, are deleted. Your saved progress stays with the app. Type your password to confirm.</p><label>Password<input id="afDel" type="password" autocomplete="current-password"></label>`, async () => {
  const r = await post("/api/account/delete", { password: $("afDel").value }); if (r.ok) location.reload(); return r; }));
async function renderInvite() {
  const r = await fetch("/api/invite").catch(() => null); if (!r?.ok) { $("sInvite").hidden = true; return; }
  const j = await r.json(); $("sInvite").hidden = false; $("invCode").value = j.invite; $("invErr").textContent = "";
  $("invCode").disabled = $("invSave").disabled = j.fixed;
  if (svc?.online) $("invInfo").textContent = j.fixed ? "Set on the online host (INVITE_CODE). New students need this code to make an account." : "New students need this code to make an account. Leave it empty to stop new sign-ups.";
}
async function renderReset() {
  const r = await fetch("/api/profiles").catch(() => null); if (!r?.ok) { $("accReset").hidden = true; return; }
  const l = (await r.json()).filter((p) => p.user && p.id !== me.id); $("accReset").hidden = !l.length; $("rsErr").textContent = "";
  $("rsWho").innerHTML = l.map((p) => `<option value="${esc(p.id)}">${esc(p.name)} (${esc(p.user)})</option>`).join("");
}
$("rsGo").addEventListener("click", async () => {
  const r = await post("/api/account/reset", { id: $("rsWho").value, password: $("rsPw").value });
  if (r.ok) { $("rsPw").value = ""; $("rsErr").textContent = ""; toast("Password reset. Tell the student their new password."); } else $("rsErr").textContent = r.error || "Couldn't reset it.";
});

// ================= Phone access, updates and login =================
let updState = null;
function waitRestart(msg) {
  toast(msg || "Restarting the app…", 60000);
  const t0 = Date.now(); setTimeout(function poll() { fetch("/api/status").then((r) => { if (r.ok) location.reload(); else throw 0; }).catch(() => { if (Date.now() - t0 < 120000) setTimeout(poll, 1000); else toast("The app didn't come back. Double-click START.bat."); }); }, 2000);
}
async function renderLanUpd() {
  let lan; try { const r = await fetch("/api/lan"); if (!r.ok) { $("sLocal").hidden = true; return; } lan = await r.json(); } catch { $("sLocal").hidden = true; return; }
  $("sLocal").hidden = false; $("lanErr").textContent = "";
  $("lanInfo").innerHTML = lan.enabled ? `Phone access is <b>on</b>. Connect your phone to the same Wi-Fi and open ${lan.urls.map((u) => `<b>${esc(u)}</b>`).join(" or ")}, then sign in with your account.`
    : "Open the app on your phone or tablet over your home Wi-Fi, and take photos of your work straight from the phone. Everyone signs in with their own account. If Windows asks, allow Node.js on private networks.";
  $("lanBtn").textContent = lan.enabled ? "Turn off" : "Turn on"; $("lanBtn").dataset.on = lan.enabled ? "1" : "";
  $("updInfo").textContent = "Checking…";
  try { const r = await fetch("/api/update"); updState = await r.json(); if (!r.ok) throw new Error(updState.error);
    $("updInfo").textContent = !updState.setup ? `You have version ${updState.current}. Automatic updates aren't set up yet.` : updState.available ? `Version ${updState.latest} is ready (you have ${updState.current}). ${updState.notes || ""}` : `You have the latest version (${updState.current}). ${updState.notes || ""}`;
    $("updBtn").textContent = updState.available ? `Update to ${updState.latest}` : "Check again"; $("updBtn").disabled = !updState.setup; }
  catch (e) { $("updInfo").textContent = e.message; $("updBtn").disabled = false; $("updBtn").textContent = "Check again"; }
}
$("lanBtn").addEventListener("click", async () => {
  const on = !$("lanBtn").dataset.on;
  const r = await fetch("/api/lan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: on }) }), j = await r.json().catch(() => ({}));
  if (!r.ok) { $("lanErr").textContent = j.error || "Couldn't change it."; return; }
  dlg.close(); waitRestart(on ? "Turning on phone access. The app restarts…" : "Turning off phone access…");
});
$("invSave").addEventListener("click", async () => {
  const r = await post("/api/invite", { invite: $("invCode").value });
  if (r.ok) { $("invErr").textContent = ""; toast($("invCode").value.trim() ? "Invite code saved." : "Invite code removed. New accounts only on this computer now."); } else $("invErr").textContent = r.error || "Couldn't save it.";
});
$("updBtn").addEventListener("click", async () => {
  if (!updState?.available) return renderLanUpd();
  busy($("updBtn"), true, "Updating…");
  const r = await fetch("/api/update", { method: "POST" }), j = await r.json().catch(() => ({}));
  if (!r.ok) { $("updInfo").textContent = j.error || "The update failed. Nothing was changed."; busy($("updBtn"), false); return; }
  dlg.close(); waitRestart(`Updated to ${j.version}. Restarting…`);
});
// ================= Boot =================
function subjectChanged() {
  saveSel(); refreshTopicList(); subjLabelUpdate(); loadChat(); syncSoon(100); if (run) ppReset(); $("ppBox").innerHTML = ""; $("rmBox").innerHTML = ""; preloadOnline(); quiz.set([]); tpReset(); $("tpQ").value = ""; quizFile = null; $("qFrom").textContent = ""; cdTask = null; $("cdTask").innerHTML = "";
  if (!mock) { $("mockRun").innerHTML = ""; }
  const on = local.get("tab", "ask"); onShow[on]?.();
  if (on === "lib") { renderLib(); renderOnlineLib(); }
}
fill(); $("topic").value = sel.topic || ""; subjLabelUpdate(); refreshTopicList();
$("askMode").value = local.get("askMode", "normal"); renderMode();
$("board").addEventListener("change", () => { fillLevels(); subjectChanged(); });
$("level").addEventListener("change", () => { fillSubjects(); subjectChanged(); });
$("subject").addEventListener("change", subjectChanged);
$("topic").addEventListener("input", saveSel);
addEventListener("beforeunload", (e) => { if (mock && !mock.marking) { e.preventDefault(); e.returnValue = ""; } });
// ================= Practice: set up a session, then real past-paper questions one at a time =================
const ppState = { kind: "mcq", qs: [] };
const allPattern = () => papers().filter((p) => p.m).map((p) => `(?:${p.m})`).join("|") || "^$";
// Only papers with a multiple-choice section have separate multiple-choice questions. In the others (all maths, Pearson biology)
// that choice would find nothing, so it's hidden and Mixed is used instead.
const ppHasMcq = () => { const v = $("ppPaper").value, ps = papers(); return (v === "all" || v === "" ? ps : [ps[+v]]).some((p) => p?.m && fmtOf(p).mcq > 0); };
const ppFormat = () => ses.format === "mcq" && !ppHasMcq() ? "any" : ses.format;
const ppPattern = () => { const v = $("ppPaper").value; return v === "all" || v === "" ? allPattern() : papers()[+v]?.m || "^$"; };
// Past-paper questions a student has been given, saved to their account so they don't come back on any device.
const seenList = () => { const p = ctx().key + "|"; return saved.seen.filter((x) => x.startsWith(p)).map((x) => x.slice(p.length)); };
function markSeen(id) { saveOpen(); const x = ctx().key + "|" + id; if (saved.seen.includes(x)) return; saved.seen.push(x); if (saved.seen.length > 8000) saved.seen.splice(0, saved.seen.length - 8000); persist("seen"); }
const missKey = () => "ppMiss:" + ctx().key;
function markMiss(id, wrong, text) { const l = local.get(missKey(), []).filter((x) => x !== id); if (wrong) l.push(id); local.set(missKey(), l.slice(-200));
  if (!wrong && text) { const m = saved.mistakes.find((x) => x.k === ctx().key && x.question === text && !x.fixed); if (m) fixMistake(m.id); } }
const dayKey = () => "daily:" + ctx().key + ":" + todayStr(new Date());
const DAILY_GOAL = 20;
function bumpDaily() { local.set(dayKey(), local.get(dayKey(), 0) + 1); }
const ses = Object.assign({ format: "mcq", topicMode: "mix", topics: [], n: 20, time: 0, src: "unseen", exp: "now", exam: false, diff: "adapt" }, local.get("ppSet", {}));
const segOn = (box, v) => document.querySelector(box).querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.v === String(v)));
function saveSes() { local.set("ppSet", ses); drawSum(); }
function drawSum() {
  const fm = { mcq: "Multiple choice", written: "Structured (written)", any: ppHasMcq() ? "Mixed" : "Past-paper questions" }[ppFormat()];
  const tp = ses.src === "weak" ? "My weak topics" : ses.src === "mistakes" ? "My mistakes" : ses.topicMode === "mix" ? "Mix of all topics" : ses.topics.length ? `${ses.topics.length} topic${ses.topics.length > 1 ? "s" : ""}` : "Pick a topic";
  const rows = [["Format", fm], ["Topics", tp], ["Difficulty", adaptOn() ? "Adapts to you" : "Any order"], ["Papers", $("ppPaper").selectedOptions[0]?.textContent || "All papers"], ["Questions", ses.n], ["Time limit", ses.exam ? "1 minute per mark" : ses.time ? ses.time + " min" : "None"], ["Explanations", ses.exam || ses.exp === "end" ? "At the end" : "Straight away"], ["Source", { unseen: "Unseen first", unseenonly: "Unseen only", weak: "Weak topics", mistakes: "My mistakes" }[ses.src]]];
  $("ppSum").innerHTML = rows.map(([a, b]) => `<div class="sumrow"><span>${a}</span><b>${esc(String(b))}</b></div>`).join("");
  const needTopic = ses.topicMode === "choose" && !ses.topics.length && !["weak", "mistakes"].includes(ses.src);
  $("ppGo").disabled = needTopic || !papers().some((p) => p.m); $("ppGo").textContent = needTopic ? "Pick a topic to start" : "Start session";
}
function fillPP() {
  const ps = papers().filter((p) => p.m), keep = $("ppPaper").value;
  $("ppPaper").innerHTML = (ps.length > 1 ? '<option value="all">All papers</option>' : "") + papers().map((p, i) => p.m ? `<option value="${i}">${esc(p.p)}</option>` : "").join("");
  if ([...$("ppPaper").options].some((o) => o.value === keep)) $("ppPaper").value = keep;
  $("ppTitle").textContent = ctx().label; drawFormat(); segOn("#ppTopicMode", ses.topicMode); segOn("#ppN", ses.n); segOn("#ppTime", ses.time); segOn("#ppSrc", ses.src); segOn("#ppExp", ses.exp); segOn("#ppDiff", ses.diff); $("ppExam").checked = ses.exam;
  $("ppInfo").textContent = ps.length ? `Today: ${local.get(dayKey(), 0)} of ${DAILY_GOAL}. You've seen ${seenList().length} past-paper questions in this subject.` : "Past-paper practice isn't available for this subject yet.";
  drawTopics(); drawSum();
}
function drawFormat() {
  const has = ppHasMcq(), any = document.querySelector('#ppFormat [data-v="any"] small');
  document.querySelector('#ppFormat [data-v="mcq"]').hidden = !has;
  any.textContent = has ? "Multiple choice and written, like the real paper" : "Whole questions of every kind, like the real paper";
  segOn("#ppFormat", ppFormat());
}
function drawTopics() {
  const box = $("ppTopics"); box.hidden = ses.topicMode !== "choose"; if (box.hidden) return;
  const topics = getTopics();
  if (!topics) { box.innerHTML = '<p class="muted">Load this syllabus\'s topics to choose from them.</p><button type="button" class="ghost small" id="ppLoadTopics">Load topics</button>';
    $("ppLoadTopics").addEventListener("click", async (e) => { busy(e.target, true, "Reading the syllabus…"); try { await topicList(); } catch (err) { toast(err.message); } drawTopics(); drawSum(); }); return; }
  const st = topicStats() || [];
  const off = officialTopics(); if (off) ensureKeywords().then(() => {});
  const S = (window.SYLLABUS || {})[ctx().key];
  box.innerHTML = `<p class="muted">Tick as many topics as you like. Questions are matched to topics by their key words, so a few may sit across two topics.${off ? ` Topics are from the official ${esc(ctx().board.split(" ")[0])} specification${off.length < S.topics.length ? ", for the papers in your plan" : ""}.` : ""}</p><div class="unit"><div class="tops">${topics.map((t, i) => { const s2 = st[i]; return `<label class="tick"><input type="checkbox" data-t="${esc(t.name)}" ${ses.topics.includes(t.name) ? "checked" : ""}> ${esc(t.name)} ${off && t.units ? `<span class="muted small">(${esc(topicUnits(t))})</span>` : ""} <span class="muted">${s2?.pct != null ? s2.pct + "%" : ""}</span></label>`; }).join("")}</div></div>`;
}
$("ppTopics").addEventListener("change", (e) => { const t = e.target.dataset.t; if (!t) return; ses.topics = e.target.checked ? [...new Set([...ses.topics, t])] : ses.topics.filter((x) => x !== t); saveSes(); });
for (const [id, key, num] of [["ppFormat", "format"], ["ppTopicMode", "topicMode"], ["ppN", "n", 1], ["ppTime", "time", 1], ["ppSrc", "src"], ["ppExp", "exp"], ["ppDiff", "diff"]])
  $(id).addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; ses[key] = num ? +b.dataset.v : b.dataset.v; ses.minMarks = 0; segOn("#" + id, b.dataset.v); if (key === "topicMode") drawTopics(); saveSes(); });
$("ppExam").addEventListener("change", () => { ses.exam = $("ppExam").checked; saveSes(); });
$("ppPaper").addEventListener("change", () => { drawFormat(); drawSum(); });
$("ppChange").addEventListener("click", () => show("subjects"));

// A running session
let run = null;
function sesTopics() {
  if (ses.src === "mistakes") return [];
  if (ses.src === "weak") return (topicStats() || []).filter((t) => t.pct != null).sort((a, b) => a.pct - b.pct).slice(0, 3).map((t) => t.name);
  return ses.topicMode === "choose" ? ses.topics : [];
}
// Subjects with a question index get their topic questions straight from the server; this key-word check is for the others.
function topicFilter() {
  const topics = getTopics(); if (!topics) return null;
  const names = sesTopics(); if (!names.length) return null;
  const words = topics.filter((t) => names.includes(t.name)).flatMap((t) => [t.name, ...(t.keywords?.length ? t.keywords : noteWords[ctx().key + "|" + t.name] || [])]).map((w) => w.toLowerCase()).filter((w) => w.length > 3);
  return (q) => { const x = q.text.toLowerCase(); return words.some((w) => x.includes(w)); };
}
// Until the topic key words have been made (that takes an AI request), the headings and terms in the ready-made notes stand in for them.
const noteWords = {}, DULL = /^(uses?|units?|basics|the basics|graphs?|tests?|methods?|examples?|practicals?|principles?|language|structure|rules?|stages?|types?|formulas?|definitions?|how (they|it) works?|measuring|solving|working|key .*|in the exam|properties|effects?|equations?|words|reactions?|conditions?|testing|safety|advantages|disadvantages|other .*|new .*|standard .*)$/i;
async function wordsFromNotes() {
  const k = ctx().key, names = ses.src === "weak" ? (topicStats() || []).map((t) => t.name) : ses.topicMode === "choose" ? ses.topics : [];
  for (const t of (officialTopics() || []).filter((t) => names.includes(t.name) && !t.keywords.length && !noteWords[k + "|" + t.name])) {
    const bl = await topicNotes(t.name, k).catch(() => []), said = bl.flatMap((b) => [b.title, ...b.parts.flatMap((p) => [p.h, ...p.items.filter((i) => i.t === "-").map((i) => (i.v.match(/^([A-Z][^:.;(]{3,40}):/) || [])[1])])]);
    noteWords[k + "|" + t.name] = [...new Set(said.filter(Boolean).flatMap((x) => x.replace(/\\\(.*?\\\)/g, "").split(/,| and | or |:/)).map((x) => x.toLowerCase().replace(/^(the|a|an|in|of|using|finding) /, "").trim()).filter((x) => x.length > 4 && !DULL.test(x)))];
  }
}
async function fetchMore() {
  const R = run, want = run.n - run.qs.length; if (want <= 0) return 0;
  if (R.adapt) { if (R.fetching) return R.fetching; R.fetching = fetchPool(R).finally(() => (R.fetching = null)); return R.fetching; }
  const filt = topicFilter() || (ses.minMarks ? () => true : null), body = { code: ctx().code, m: ppPattern(), kind: ppFormat(), n: Math.min(20, filt ? 20 : want), seen: [...seenList(), ...run.qs.map((q) => q.id)], prefer: prefVersion(), topics: sesTopics() };
  if (ses.src === "mistakes") { const ids = local.get(missKey(), []).filter((id) => !run.qs.some((q) => q.id === id)).slice(-want); if (!ids.length) return 0; body.ids = ids; body.seen = []; }
  let got = 0;
  for (let t = 0; t < (filt ? 4 : 2) && run.qs.length < run.n; t++) {
    const r = await fetch("/api/pp/practice", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); const j = await r.json(); if (!r.ok) throw new Error(j.error);
    let qs = j.questions.filter((q) => !run.qs.some((x) => x.id === q.id)); if (filt && !j.byTopic) qs = qs.filter(filt); if (ses.minMarks) qs = qs.filter((q) => q.marks >= ses.minMarks);
    for (const q of qs.slice(0, run.n - run.qs.length)) { run.qs.push({ ...q, raw: true }); got++; if (run.examMode) run.end += q.marks * 60000; }
    body.seen.push(...j.questions.map((q) => q.id)); if (j.byTopic && got) break;   // the rest come while the student works
    if (!j.questions.length && j.exhausted && ses.src === "unseen" && run.repeat) body.seen = run.qs.map((q) => q.id);   // the student chose to repeat
    else if (!j.questions.length && j.exhausted) { run.ranOut = true; break; }
    else if (!j.questions.length || ses.src === "mistakes") break;
  }
  return got;
}
// When the practice adapts, more questions than needed are collected first, so there's always one near the student's level.
async function fetchPool(R) {
  const filt = topicFilter() || (ses.minMarks ? () => true : null), aim = Math.min(12, R.n - R.qs.length + 5); let got = 0;
  const body = { code: ctx().code, m: ppPattern(), kind: ppFormat(), n: 20, seen: [...seenList(), ...R.qs.map((q) => q.id), ...R.pool.map((q) => q.id), ...R.passed], prefer: prefVersion(), topics: sesTopics() };
  for (let t = 0; t < (filt ? 5 : 2) && R.pool.length < aim; t++) {
    const r = await fetch("/api/pp/practice", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), j = await r.json(); if (!r.ok) throw new Error(j.error);
    let qs = j.questions.filter((q) => ![...R.qs, ...R.pool].some((x) => x.id === q.id)), all = qs; if (filt && !j.byTopic) qs = qs.filter(filt); if (ses.minMarks) qs = qs.filter((q) => q.marks >= ses.minMarks);
    R.passed.push(...all.filter((q) => !qs.includes(q)).map((q) => q.id));
    for (const q of qs) { R.pool.push({ ...q, raw: true, lv: questionLevel(q) }); got++; }
    body.seen.push(...j.questions.map((q) => q.id)); if (j.byTopic && R.pool.length >= 4) break;   // enough to start; the rest come while the student works
    if (!j.questions.length && j.exhausted && ses.src === "unseen" && R.repeat && !R.looped) { R.looped = true; R.passed = []; body.seen = [...R.qs, ...R.pool].map((q) => q.id); }   // the student chose to repeat
    else if (!j.questions.length) { if (j.exhausted && !R.pool.length) R.ranOut = true; break; }
  }
  return got;
}
$("ppGo").addEventListener("click", async () => {
  $("ppErr").textContent = ""; busy($("ppGo"), true, "Getting questions…");
  const repeat = ppRepeat, auto = contAuto; ppRepeat = false; contAuto = false; gainFrom = Date.now();
  run = { n: ses.n, qs: [], i: 0, res: [], deferred: ses.exam || ses.exp === "end", examMode: ses.exam, end: Date.now() + (ses.exam ? 0 : ses.time * 60000), timed: ses.exam || ses.time > 0, t: null, repeat, adapt: adaptOn(), pool: [], passed: [] };
  try {
    await wordsFromNotes(); await fetchMore(); adaptPick();
    if (!run.qs.length && auto) { run = null; busy($("ppGo"), false); if (contSkip()) return; return ranOut(); }
    if (!run.qs.length && run.ranOut) { run = null; busy($("ppGo"), false); return ranOut(); }
    if (!run.qs.length) throw new Error(ses.src === "mistakes" ? "You have no past-paper mistakes saved for this subject yet." : "No questions matched these choices in the public papers. Try Mixed, another paper, or more topics.");
    $("ppSetup").hidden = true; $("ppLead").textContent = "Practice session";
    if (run.timed) { clearInterval(run.t); run.t = setInterval(ppTick, 1000); }
    renderPP(); if (!run.adapt) fetchMore().catch(() => {});
  } catch (e) { $("ppErr").textContent = e.message; console.error(e); run = null; }
  busy($("ppGo"), false);
});
let ppRepeat = false;
// Before 3.8 the list of done questions was kept only in this browser: move it to the account once.
function migrateSeen() {
  const pre = lkey("seen:"); let n = 0;
  for (const k of Object.keys(localStorage)) if (k.startsWith(pre)) { try { for (const id of JSON.parse(localStorage.getItem(k)) || []) { const x = k.slice(pre.length) + "|" + id; if (!saved.seen.includes(x)) { saved.seen.push(x); n++; } } } catch {} localStorage.removeItem(k); }
  if (n) persist("seen");
}
// Every public past-paper question for these choices has been done: ask instead of quietly repeating.
function ranOut(mid) {
  const html = `<div class="tile"><b>${mid ? "That's every new question for these choices." : "You've done every public past-paper question for these choices."}</b><p class="muted">The boards only publish a few recent papers for free, so this happens. Pick what to do next:</p>
    <div class="row"><button type="button" class="gold small" id="roRepeat">Repeat ones I've done</button><button type="button" class="ghost small" id="roAI">New AI-written questions</button><button type="button" class="ghost small" id="roOther">Change my choices</button></div></div>`;
  if (mid) $("ppBox").insertAdjacentHTML("afterbegin", html); else $("ppBox").innerHTML = html;
  $("roRepeat").addEventListener("click", () => { $("ppBox").innerHTML = ""; if (run) ppReset(); ppRepeat = true; $("ppGo").click(); });
  $("roAI").addEventListener("click", () => { $("ppBox").innerHTML = ""; if (run) ppReset(); show("quiz"); });
  $("roOther").addEventListener("click", () => { $("ppBox").innerHTML = ""; if (run) ppReset(); $("ppSetup").scrollIntoView({ behavior: "smooth" }); });
}
function ppTick() { if (!run || !run.timed || run.over) return; const left = Math.max(0, Math.round((run.end - Date.now()) / 1000)); const el = $("ppClock"); if (el) el.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`; if (left <= 0) { toast("Time's up. Your session was handed in."); endSession(); } }
async function ppNext() {
  run.i++; if (run.i >= run.qs.length) adaptPick();
  if (run.i >= run.qs.length) { if (run.qs.length < run.n) { $("ppBox").innerHTML = '<p class="muted"><span class="spin"></span>Getting more questions…</p>'; try { await fetchMore(); adaptPick(); } catch {} } if (run.i >= run.qs.length) { const out = run.ranOut; await endSession(); if (out) ranOut(true); return; } }
  renderPP(); if (run.adapt ? run.pool.length < 4 : run.qs.length - run.i < 3) fetchMore().catch(() => {});
}
function renderPP() {
  const q = run.qs[run.i]; if (!q) return; saveOpen();
  $("ppBox").innerHTML = `<div class="runbar"><b>Question ${run.i + 1} of ${run.n}</b>${run.adapt ? `<span class="pill" title="Your level in this subject. It goes up and down as you answer.">Level ${lvShow(levelOf(ppKind(q)))} of 5</span>` : ""}<div class="meter"><i style="width:${(run.i / run.n) * 100}%"></i></div>${run.timed ? '<b class="pill gold" id="ppClock"></b>' : ""}<button type="button" class="ghost small" id="ppEnd">End session</button></div>
  <div class="tile q ppq">
    <div class="cardhead"><span><span class="pill gold">${q.mcq ? "Multiple choice" : "Written"}</span> <span class="muted">${esc(q.label)} · ${q.marks} mark${q.marks > 1 ? "s" : ""}</span></span><button type="button" class="iconbtn" id="ppFlag" title="Report a wrong question" aria-label="Report a wrong question"><svg class="ico" viewBox="0 0 24 24"><path d="M5 21V4M5 4h11l-2 4 2 4H5"/></svg></button></div>
    <div id="ppShot"><div class="rawq">${esc(q.text)}</div><p class="muted">Loading the question as printed…</p></div>
    ${q.mcq ? `<div class="mcqrow">${"ABCD".split("").map((l) => `<button type="button" class="opt ppopt" data-l="${l}">${l}</button>`).join("")}</div>`
      : `<label style="margin-top:10px">Your answer<textarea id="ppAns" placeholder="Write your answer as you would in the exam. You can also write by hand on the screen, or add a photo."></textarea></label>
         <div class="row" style="margin-top:8px"><button type="button" class="gold" id="ppMark">${run.deferred ? "Save and next" : "Mark my answer"}</button><button type="button" class="ghost" id="ppPen">${PEN_BTN}</button><button type="button" class="ghost" id="ppPhoto">Add a photo</button>${run.deferred ? "" : '<button type="button" class="ghost" id="ppShowMs">Show the mark scheme</button>'}</div>
         <div class="thumbs" id="ppThumbs" style="margin-top:8px"></div><input type="file" id="ppFile" accept="image/png,image/jpeg,image/webp" multiple hidden>`}
    <div id="ppRes"></div>
    <div class="row" style="margin-top:12px;justify-content:flex-end"><button type="button" class="ghost" id="ppSkip">Skip</button></div>
  </div>`;
  ppTick();
  questionShots(q).then((s) => { $("ppShot") && ($("ppShot").innerHTML = shotsHTML(s, q.label)); }).catch(() => { const m = $("ppShot")?.querySelector(".muted"); if (m) m.innerHTML = `Couldn't load the picture. <a href="${fileURL(q.rel, q.page)}" target="_blank" rel="noopener">Open the original paper (page ${q.page})</a>`; });
  $("ppEnd").addEventListener("click", endSession);
  $("ppSkip").addEventListener("click", () => { if (!q.done) run.res[run.i] = { q, skipped: true }; markSeen(q.id); ppNext(); });
  $("ppFlag").addEventListener("click", () => reportBox($("ppRes"), { where: "Practice", source: q.label + " (" + q.name + ")", question: q.text }));
  if (q.mcq) $("ppBox").querySelectorAll(".ppopt").forEach((b) => b.addEventListener("click", () => ppAnswerMcq(q, b.dataset.l)));
  else {
    q.imgs = q.imgs || [];
    $("ppPhoto").addEventListener("click", () => $("ppFile").click());
    $("ppPen").addEventListener("click", () => penInto(q.imgs, $("ppThumbs"), $("ppShot").innerHTML)); thumbs($("ppThumbs"), q.imgs);
    $("ppFile").addEventListener("change", async (e) => { q.imgs.push(...await readImages(e.target.files)); e.target.value = ""; thumbs($("ppThumbs"), q.imgs); });
    $("ppMark").addEventListener("click", () => ppMarkWritten(q));
    $("ppShowMs")?.addEventListener("click", async () => { const a = await ppOfficial(q); $("ppRes").innerHTML = msBlock(a); });
  }
}
async function ppOfficial(q, pick) {
  if (!q.official) q.official = fetch("/api/pp/answer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: ctx().code, rel: q.rel, num: q.num, pick }) }).then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error); return j; });
  return q.official.catch((e) => { q.official = null; throw e; });
}
const msBlock = (a) => `<details class="msbox" ${a.ms ? "" : "open"}><summary>Official mark scheme${a.msName ? " · " + esc(a.msName) : ""}</summary><div class="rawq">${a.ms ? esc(a.ms) : "The mark scheme for this question couldn't be found."}</div></details>${a.er ? `<details class="msbox"><summary>What the examiners said</summary><div class="rawq">${esc(a.er)}</div></details>` : ""}`;
const EXPLAIN_SCHEMA = { type: "object", additionalProperties: false, required: ["topic", "why", "whyNot", "examiner"], properties: { topic: { type: "string" }, why: { type: "string" }, whyNot: { type: "string" }, examiner: { type: "string" } } };
async function ppAnswerMcq(q, pick) {
  if (q.done) return;
  if (run.deferred) {   // explanations at the end: just record the choice and move on
    q.done = true; q.pick = pick; markSeen(q.id); bumpDaily(); run.res[run.i] = { q, pick };
    $("ppBox").querySelectorAll(".ppopt").forEach((b) => { b.disabled = true; b.classList.toggle("sel", b.dataset.l === pick); });
    ppOfficial(q, pick).catch(() => {}); setTimeout(ppNext, 350); return;
  }
  const box = $("ppRes"); box.innerHTML = '<p class="muted"><span class="spin"></span>Checking against the official mark scheme…</p>';
  let a; try { a = await ppOfficial(q, pick); } catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
  if (!a.letter) {
    box.innerHTML = `<p>You chose <b>${pick}</b>. The answer couldn't be read automatically, so check it in the mark scheme:</p>${msBlock(a)}<div class="row"><button type="button" class="small" id="ppSelfY">I got it right</button><button type="button" class="ghost small" id="ppSelfN">I got it wrong</button></div>`;
    $("ppSelfY").addEventListener("click", () => ppFinishMcq(q, pick, pick, a)); $("ppSelfN").addEventListener("click", () => ppFinishMcq(q, pick, "", a)); return;
  }
  ppFinishMcq(q, pick, a.letter, a);
}
async function explainMcq(q, pick, right, a) {
  const ok = pick === right;
  const d = await getJSON({ system: system(), schema: EXPLAIN_SCHEMA, effort: "low", prompt:
    `A student answered this multiple-choice question from a real past paper (${q.label}).\n\nQuestion (text read from the paper, symbols may be imperfect):\n${q.text}\n\nOfficial answer: ${right || "see the mark scheme below"}. The student chose ${pick}.\n\nOfficial mark scheme extract:\n${a.ms || "(none)"}\n\nExaminer report extract (may be empty):\n${a.er || "(none)"}\n\nReturn: topic (the syllabus topic this tests, named as the syllabus names it), why (2 to 4 sentences: why the right answer is right), whyNot (${ok ? "one sentence on why a common wrong option is wrong" : `why ${pick} is wrong, in 1 to 3 sentences`}), examiner (the mistake students often make here, from the examiner report if it says, otherwise from experience; one or two sentences).` });
  return { d, html: md(`**Why ${right} is right.** ${d.why}\n\n**${ok ? "Watch out" : `Why ${pick} is wrong`}.** ${d.whyNot}\n\n**Examiner tip.** ${d.examiner}`) };
}
async function ppFinishMcq(q, pick, right, a) {
  q.done = true; markSeen(q.id); bumpDaily();
  const ok = pick === right; run.res[run.i] = { q, pick, right, ok, s: ok ? 1 : 0, m: 1 }; markMiss(q.id, !ok, q.text);
  $("ppBox").querySelectorAll(".ppopt").forEach((b) => { b.disabled = true; b.classList.toggle("right", b.dataset.l === right); b.classList.toggle("wrong", b.dataset.l === pick && !ok); });
  $("ppSkip").textContent = "Next question";
  const box = $("ppRes");
  const moved = adaptAfter(q, ok ? 1 : 0); if (run.adapt && run.pool.length < 4) fetchMore().catch(() => {});
  box.innerHTML = `<div class="verdict ${ok ? "good" : "bad"}">${ok ? "Correct" : `Not quite. The answer is ${right || "in the mark scheme"}.`}</div>${moved}<div class="md" id="ppWhy"><p class="muted"><span class="spin"></span>Explaining why…</p></div>${msBlock(a)}`;
  try {
    const { d, html } = await explainMcq(q, pick, right, a); if ($("ppWhy")) $("ppWhy").innerHTML = html;
    record(d.topic, ok ? 1 : 0, 1, "pp");
    if (!ok) addMistake({ question: q.text, kind: "written", marks: 1, markScheme: `Answer: ${right}\n${a.ms}`, explanation: d.why, topic: d.topic, source: q.label, answer: pick });
  } catch (e) { if ($("ppWhy")) $("ppWhy").innerHTML = `<p class="muted">Couldn't get the explanation: ${esc(e.message)}</p>`; record("Past-paper multiple choice", ok ? 1 : 0, 1, "pp"); }
}
const MARK_SCHEMA = { type: "object", additionalProperties: false, required: ["awarded", "max", "topic", "points", "fix", "model", "examiner"], properties: {
  awarded: { type: "integer" }, max: { type: "integer" }, topic: { type: "string" }, level: { type: "string" },
  points: { type: "array", items: { type: "object", additionalProperties: false, required: ["point", "got", "note"], properties: { point: { type: "string" }, got: { type: "boolean" }, note: { type: "string" } } } },
  fix: { type: "string" }, model: { type: "string" }, examiner: { type: "string" } } };
const READ_SCHEMA = { type: "object", additionalProperties: false, required: ["text"], properties: { text: { type: "string" } } };
async function readHandwriting(imgs) {
  const d = await getJSON({ system: "You read students' handwritten exam answers exactly as written, without correcting anything.", schema: READ_SCHEMA, effort: "low", images: imgs,
    prompt: "Write out exactly what the student wrote in these photos, line by line, keeping their spelling, working and numbers. If they drew a diagram, graph or structure, describe it in [square brackets]: what it shows, every label, and the points or shapes drawn. Use LaTeX between \\( and \\) for maths. Mark anything you can't read as [unclear]." });
  return d.text;
}
async function markWritten(q, answer, onFirst) {
  const a = await ppOfficial(q).catch(() => ({ ms: "", er: "" }));
  const d = await getJSON({ work: { a: answer, id: q.id }, system: system(EXAMINER), schema: MARK_SCHEMA, effort: "medium", prompt:
    `Mark this answer to a real past-paper question (${q.label}, ${q.marks} marks).\n\nQuestion (text read from the paper, symbols may be imperfect):\n${q.text}\n\nOfficial mark scheme extract:\n${a.ms || "(not available)"}\n\nExaminer report extract (may be empty):\n${a.er || "(none)"}\n\nStudent's answer:\n${answer}\n\n${MARK_RULES}` });
  onFirst?.(d, a);
  const dc = await checkMark({ question: q.text, markScheme: a.ms, answer, marks: q.marks, got: Math.min(d.awarded, q.marks), first: d.points.map((p) => (p.got ? "✓ " : "✗ ") + p.point).join("\n") });
  d.awarded = dc.got; d.dc = dc.note;
  const s = Math.min(d.awarded, q.marks);
  record(d.topic, s, q.marks, "pp"); markMiss(q.id, s < q.marks, q.text);
  if (s < q.marks) addMistake({ question: q.text, kind: "written", marks: q.marks, markScheme: a.ms, explanation: d.model, topic: d.topic, source: q.label, answer });
  return { d, a, s };
}
async function ppMarkWritten(q) {
  const box = $("ppRes"), typed = $("ppAns").value.trim();
  if (!typed && !q.imgs.length) { box.innerHTML = '<p class="err">Write your answer or add a photo first.</p>'; return; }
  const fresh = q.imgs.filter((i) => !i.read); if (fresh.length) {
    busy($("ppMark"), true, "Reading your handwriting…");
    try { const t = await readHandwriting(fresh); fresh.forEach((i) => (i.read = true)); $("ppAns").value = (typed ? typed + "\n" : "") + t;
      box.innerHTML = `<div class="verdict">Check what we read from your writing. Fix anything we got wrong, then press ${run.deferred ? "Save and next" : "Mark my answer"} again.</div>`; }
    catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
    busy($("ppMark"), false); return;
  }
  const answer = $("ppAns").value.trim(), idx = run.i;
  q.done = true; markSeen(q.id); bumpDaily();
  if (run.deferred) { const job = markWritten(q, answer); job.catch(() => {}); run.res[idx] = { q, answer, job }; ppNext(); return; }
  busy($("ppMark"), true, "Marking…"); box.innerHTML = "";
  try { const r = await markWritten(q, answer, (d, a) => { box.innerHTML = markedHTML({ ...d, dc: "" }, q.marks).replace("</div>", ' <span class="muted"><span class="spin"></span>checking…</span></div>') + msBlock(a); }); run.res[idx] = { q, answer, ...r, m: q.marks }; $("ppSkip").textContent = "Next question"; box.innerHTML = markedHTML(r.d, q.marks) + adaptAfter(q, r.s / q.marks) + msBlock(r.a); }
  catch (e) { q.done = false; box.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  busy($("ppMark"), false);
}
const MARK_RULES = `Mark point by point against the official mark scheme: one entry in "points" per marking point (got true or false, with a short note), giving a mark for every point earned even in an unfinished answer, accepting the scheme's alternatives and follow-through marks in calculations. For long answers marked by levels (essays, extended writing), put the level reached in "level" and mark within it. "fix" is ONE clear fix: quote the student's own words in quotation marks and say exactly what would earn the next mark. "model" is a full-mark model answer. "examiner" is what examiners say students often get wrong here (from the examiner report when given). "topic" is the syllabus topic, named as the syllabus names it.`;
function markedHTML(d, max) {
  const m = Math.min(d.awarded, max ?? d.max);
  return `<div class="verdict ${m >= (max ?? d.max) ? "good" : m ? "" : "bad"}"><b class="score serif">${m}/${max ?? d.max}</b>${d.level ? ` <span class="muted">${esc(d.level)}</span>` : ""}</div>${d.dc ? `<div class="md small">${md(d.dc)}</div>` : ""}
    <div class="points">${d.points.map((p) => `<div class="pt ${p.got ? "y" : "n"}"><span>${p.got ? "✓" : "✗"}</span><div>${mdInline(p.point)}${p.note ? `<div class="muted">${mdInline(p.note)}</div>` : ""}</div></div>`).join("")}</div>
    <div class="fixbox"><b>One clear fix</b><div class="md">${md(d.fix)}</div></div>
    ${d.examiner ? `<div class="md muted"><b>Examiner tip.</b> ${mdInline(d.examiner)}</div>` : ""}
    <details class="msbox"><summary>Model answer</summary><div class="md">${md(d.model)}</div></details>${calcNote([d.model, d.fix, ...d.points.map((p) => p.note)].join("\n") + "\n")}`;
}
// End of session: score, then every question with its answer and explanation.
async function endSession() {
  if (!run || run.over) return; run.over = true; clearInterval(run.t); local.set(openKey(), null);
  const res = run.res.filter(Boolean);
  $("ppBox").innerHTML = '<p class="muted"><span class="spin"></span>Marking your session…</p>';
  for (const r of res) {
    if (r.job) { try { Object.assign(r, await r.job, { m: r.q.marks }); } catch (e) { r.err = e.message; } }
    else if (r.pick && r.right == null) { try { const a = await ppOfficial(r.q); r.a = a; r.right = a.letter; r.ok = a.letter ? a.letter === r.pick : null; r.s = r.ok ? 1 : 0; r.m = 1; if (r.ok != null) { markMiss(r.q.id, !r.ok, r.q.text); record("Past-paper multiple choice", r.s, 1, "pp"); } } catch {} }
  }
  const wasAdapt = run.adapt; if (wasAdapt) for (const r of res) if (r.m && r.s != null) adaptAfter(r.q, r.s / r.m);   // when explanations wait for the end, the level moves here
  const scored = res.filter((r) => r.m), s = scored.reduce((a, r) => a + (r.s || 0), 0), m = scored.reduce((a, r) => a + r.m, 0);
  const next = contPick();
  $("ppBox").innerHTML = `<div class="tile"><div class="cardhead"><h3 class="serif" style="margin:0">Session complete</h3><span class="score serif">${s}/${m}</span></div>
    <p class="muted">${m ? Math.round((s / m) * 100) + "% · " : ""}${res.length} answered${res.filter((r) => r.skipped).length ? ` · ${res.filter((r) => r.skipped).length} skipped` : ""}</p>${wasAdapt && scored.length ? `<p class="muted">Your level now: ${[...new Set(scored.map((r) => ppKind(r.q)))].map((k) => `<b>${lvShow(levelOf(k))} of 5</b> in ${k === "mcq" ? "multiple choice" : "written questions"}`).join(", ")}. The app estimates how hard each question is, because the exam boards don't publish it.</p>` : ""}
    <div class="gogrid" id="ppGain">${gainHTML()}</div>
    <div class="row"><button type="button" class="gold" id="ppCont">${esc(next.t)}</button><button type="button" class="ghost" id="ppAgain">New session</button><button type="button" class="ghost" id="ppProg">See my progress</button></div></div>
    ${res.map((r, i) => `<details class="tile review"><summary><b>${i + 1}.</b> ${esc(r.q.label)} <span class="pill ${r.ok || (r.m && r.s >= r.m) ? "gold" : ""}">${r.skipped ? "Skipped" : r.q.mcq ? (r.right ? (r.ok ? "Correct" : `You chose ${r.pick}, answer ${r.right}`) : `You chose ${r.pick}`) : r.err ? "Couldn't mark" : `${r.s ?? "?"}/${r.q.marks}`}</span></summary>
      <div class="rvshot" data-i="${i}"></div>${r.q.mcq && r.pick ? `<div class="md rvwhy" data-i="${i}"><button type="button" class="ghost small" data-why="${i}">See why</button></div>${r.a ? msBlock(r.a) : ""}` : r.d ? markedHTML(r.d, r.q.marks) + msBlock(r.a) : r.err ? `<p class="err">${esc(r.err)}</p>` : ""}</details>`).join("")}`;
  $("ppCont").addEventListener("click", () => contPick().fn()); $("ppAgain").addEventListener("click", ppReset); $("ppProg").addEventListener("click", () => show("progress"));
  $("ppBox").querySelectorAll("details.review").forEach((d, i) => d.addEventListener("toggle", () => { const el = d.querySelector(".rvshot"); if (d.open && !el.innerHTML) questionShots(res[i].q).then((x) => (el.innerHTML = shotsHTML(x, res[i].q.label))).catch(() => {}); }));
  $("ppBox").querySelectorAll("[data-why]").forEach((b) => b.addEventListener("click", async () => {
    const r = res[+b.dataset.why]; busy(b, true, "Explaining…");
    try { const a = r.a || await ppOfficial(r.q); const x = await explainMcq(r.q, r.pick, r.right || "", a); b.parentElement.innerHTML = x.html; if (!r.ok && r.right) addMistake({ question: r.q.text, kind: "written", marks: 1, markScheme: `Answer: ${r.right}\n${a.ms}`, explanation: x.d.why, topic: x.d.topic, source: r.q.label, answer: r.pick }); }
    catch (e) { b.parentElement.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  }));
}
function ppReset() { if (run) clearInterval(run.t); run = null; $("ppBox").innerHTML = ""; $("ppSetup").hidden = false; $("ppLead").textContent = "Set up your practice session"; fillPP(); }
onShow.pp = () => { if (!run) { $("ppSetup").hidden = false; fillPP(); } };

// ================= Report a wrong question =================
function reportBox(box, info) {
  const id = rid();
  box.insertAdjacentHTML("afterbegin", `<div class="tile report" id="rp${id}"><b>What's wrong with this question?</b><textarea id="rpT${id}" placeholder="For example: the mark scheme doesn't match, the picture is cut off, or the answer is wrong"></textarea><div class="row" style="margin-top:8px"><button type="button" class="small" id="rpS${id}">Send report</button><button type="button" class="ghost small" id="rpC${id}">Cancel</button></div></div>`);
  $("rpC" + id).addEventListener("click", () => $("rp" + id).remove());
  $("rpS" + id).addEventListener("click", async () => {
    try { const r = await fetch("/api/report", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...info, subject: ctx().label, note: $("rpT" + id).value }) }); if (!r.ok) throw new Error((await r.json()).error);
      $("rp" + id).innerHTML = "<b>Thanks, your report was sent.</b> The app's owner will check and fix it."; }
    catch (e) { toast("Couldn't send the report: " + e.message); }
  });
}

// ================= Script checker: mark a whole handwritten past paper =================
const sc = { imgs: [], texts: [], papers: [] };
// ---- Paper codes and versions (from the boards' own documents) ----
function paperVersion(name) {
  const n = String(name).toLowerCase().replace(/_/g, "-");
  let m = n.match(/^\d{4}-[msw]\d\d-qp-\d(\d)/); if (m) return { v: "v" + m[1], label: "Variant " + m[1] };
  m = n.match(/^[a-z0-9]+-([a-z0-9]+)-que-/);
  if (m && /r$/.test(m[1])) return { v: "R", label: "R paper (regional)" };
  if (m && /\da$/.test(m[1])) return { v: "A", label: "Version A" };
  return { v: "std", label: /^\d{4}-/.test(n) ? "" : "Standard version" };
}
// The paper version a student's plan prefers for this subject (Pearson International GCSE R papers or standard), if any.
function prefVersion() { return ((window.MYPLAN || {}).versions || {})[ctx().code] || ""; }
const unitOf = (name) => papers().find((p) => { try { return new RegExp(p.m, "i").test(name); } catch { return false; } })?.p || "";
function paperOption(p) {
  const v = paperVersion(p.name), cm = p.name.match(/^(\d{4})_[msw]\d\d_qp_(\d\d)/i), code = cm ? cm[1] + "/" + cm[2] : p.name.replace(/\.pdf$/i, "").replace(/[-_](que|qp)[-_].*$/i, "").replace(/[-_]/g, "/").toUpperCase(), u = unitOf(p.name);
  return `<option value="${esc(p.name)}" data-v="${v.v}">${esc(p.label)}${u ? " · " + esc(u.replace(/\s*\([A-Z0-9]+\)$/, "")) : ""} · ${esc(code)}${v.label && v.v !== "std" ? " · " + esc(v.label) : ""}${p.ms ? "" : " (no mark scheme)"}</option>`;
}
function fillRoomPapers() {
  const pv = prefVersion(), vs = [...new Set(sc.papers.map((p) => paperVersion(p.name).v))], f = vs.includes($("rmVer").value) ? $("rmVer").value : "", all = sc.papers.filter((p) => !f || paperVersion(p.name).v === f), list = pv ? [...all.filter((p) => paperVersion(p.name).v === pv), ...all.filter((p) => paperVersion(p.name).v !== pv)] : all, name = { std: "Standard version", R: "R papers (regional)", A: "Version A", v1: "Variant 1", v2: "Variant 2", v3: "Variant 3" };
  $("rmVer").innerHTML = `<option value="">All versions${pv && vs.includes(pv) ? ` (${name[pv]} first)` : ""}</option>` + vs.sort().map((v) => `<option value="${v}" ${v === f ? "selected" : ""}>${name[v] || v}${v === pv ? " · your version" : ""}</option>`).join("");
  $("rmVer").parentElement.hidden = vs.length < 2;
  const cur = $("rmPaper").value;
  $("rmPaper").innerHTML = list.length ? list.map(paperOption).join("") : '<option value="">No papers found for this subject</option>';
  if (list.some((p) => p.name === cur)) $("rmPaper").value = cur;
}
function drawRoomNote() {
  const c = ctx(), ps = papers(), cam = /cambridge/i.test(c.board), igcse = /igcse/i.test(c.key);
  const units = ps.length ? `<h4>The papers in ${esc(c.label || c.subject)}</h4><ul>${ps.map((p) => `<li>${esc(p.p)}${p.min ? ` <span class="muted">· ${p.min} min, ${p.marks} marks</span>` : ""}</li>`).join("")}</ul>` : "";
  const ver = cam
    ? `<h4>Variants (the last digit, e.g. 41, 42, 43)</h4><p>Cambridge writes up to three versions of each paper for the same series, called variants. They cover the same syllabus and have their own mark schemes. Which variant a school sits depends on its <b>administrative zone</b> (its time zone group) and that series' timetable. For example, the June 2027 timetable for zone 4 lists Physics (Extended) as 0625/42.</p><p>Cambridge doesn't publish a fixed country list for variants, so check your zone with <a href="https://www.cambridgeinternational.org/adminzone" target="_blank" rel="noopener">Cambridge's zone finder</a> and your zone's timetable, or ask your school. You can practise with any variant.</p>`
    : igcse
    ? `<h4>R papers (regional)</h4><p>Some International GCSE papers have an <b>R</b> version, e.g. 4PH1 1PR instead of 1P. Pearson's Information Manual says centres in these countries must use the R papers: Australia, Azerbaijan, Brunei, Cambodia, China, Hong Kong, India, Indonesia, Japan, Korea, Laos, Macau, Malaysia, Mongolia, Myanmar, New Zealand, <b>Oman</b>, Pakistan, Philippines, Singapore, Taiwan, Thailand, <b>United Arab Emirates</b> and Vietnam.</p><p><b>Middle East:</b> students in the UAE and Oman sit the R papers. Other Middle East countries (for example Saudi Arabia, Qatar, Kuwait, Bahrain, Egypt and Jordan) aren't on Pearson's list, so they sit the standard papers. R papers are offered in the June series only. Check with your school, because the list can change each year.</p><p class="muted small">Source: <a href="https://qualifications.pearson.com/content/dam/pdf/Support/Information-manual/6-international-gcse-2026-2027.pdf" target="_blank" rel="noopener">Pearson Information Manual 2026/27, International GCSE, section 2.6</a> (the 2025/26 manual has the same list).</p>`
    : `<h4>Version A (e.g. WPH11/01A)</h4><p>For some units, Pearson has published two versions of the same exam: <b>01</b> and <b>01A</b>. This started with Maths in summer 2025 and the sciences in October 2025. They cover the same specification, and each has its own mark scheme. Pearson's public documents (the Information Manual and timetables) don't say which centres sit which version, so ask your school which one you're entered for. You can practise with both.</p><p class="muted small">Sources checked: <a href="https://qualifications.pearson.com/content/dam/pdf/Support/Information-manual/4-international-a-level-2026-2027.pdf" target="_blank" rel="noopener">Pearson Information Manual 2026/27, International A Level</a>, and Pearson's IAL timetables.</p>`;
  $("rmNoteBox").innerHTML = units + `<h4>Reading a code</h4><p>${cam ? "<b>0625/42</b>: syllabus 0625, paper 4, variant 2. File names add the series: s = May/June, w = Oct/Nov, m = February/March." : igcse ? "<b>4PH1 1P</b>: specification 4PH1 (Physics), paper 1P. A paper ending in R, such as 1PR, is the regional version of the same paper." : "<b>WPH11/01</b>: unit WPH11 (W = International A Level, PH = Physics, the last digit = the unit number, so WPH11 is Unit 1), paper 01. <b>01A</b> is the second version of that paper."}</p>` + ver;
}
$("rmVer").addEventListener("change", () => { fillRoomPapers(); drawRoom(); });
// ---- AI walk-through: one question at a time, step by step, using that question's confirmed mark scheme ----
const walk = { q: null, msgs: [], ms: "", busy: false };
const WALK = `You are walking a student through ONE exam question, step by step, like a patient tutor sitting next to them.
- Start by explaining in plain words what the question is asking and what topic it tests. Don't solve it yet.
- Give one step at a time. Only give the next step, a hint or the full answer when the student asks for it.
- When asked for the full answer, give a complete full-mark answer and show where each mark comes from, using the mark scheme's marking points.
- Keep every step consistent with the official mark scheme when one is provided. If no confirmed mark scheme is provided, say once that your answer is your own and not the official one.
- If the question depends on a diagram, graph or table you can't see in the text or pictures, say so and ask the student to describe it. Never guess what a diagram shows.
- Keep replies short. Use LaTeX between \\( \\) for maths.`;
function walkOpen(on) { $("rmAi").hidden = !on; $("rmWrap").classList.toggle("ai", on); $("rmBox").classList.toggle("noms", on || $("rmMs").dataset.off === "1"); if (on) $("rmAiNum").focus(); }
$("rmAiBtn").addEventListener("click", () => walkOpen($("rmAi").hidden));
$("rmAiClose").addEventListener("click", () => walkOpen(false));
function walkDraw() { $("rmAiLog").innerHTML = walk.msgs.slice(1).map((m) => m.role === "user" ? `<div class="me">${esc(m.label || m.content)}</div>` : `<div class="bot md">${md(m.content)}</div>`).join(""); }
async function walkSend(text, label) {
  if (walk.busy || !walk.q) return; walk.busy = true;
  walk.msgs.push({ role: "user", content: text, label }); walkDraw();
  const out = document.createElement("div"); out.className = "bot md"; out.innerHTML = '<span class="spin"></span>'; $("rmAiLog").appendChild(out);
  try {
    const msgs = walk.msgs.map((m, i) => ({ role: m.role, content: i === 0 && walk.imgs?.length ? [...imgBlocks(walk.imgs), { type: "text", text: m.content }] : m.content }));
    const t = await streamChat({ effort: "medium", system: system(WALK), messages: msgs, onText: (t) => { out.innerHTML = md(t); } });
    walk.msgs.push({ role: "assistant", content: t }); walkDraw();
  } catch (e) { walk.msgs.pop(); walkDraw(); $("rmAiLog").insertAdjacentHTML("beforeend", `<p class="err">${esc(e.message)}</p>`); }
  walk.busy = false; $("rmAiLog").lastElementChild?.scrollIntoView({ block: "nearest" });
}
$("rmAiGo").addEventListener("click", async () => {
  const name = $("rmPaper").value, raw = $("rmAiNum").value.trim(), num = raw.match(/\d+/)?.[0]; if (!name || !num) { $("rmAiQ").innerHTML = '<p class="err">Pick a paper and type a question number.</p>'; return; }
  busy($("rmAiGo"), true, "Loading…"); $("rmAiQ").innerHTML = ""; $("rmAiLog").innerHTML = ""; walk.q = null;
  try {
    const r = await fetch("/api/pp/question", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: ctx().code, name, num }) }); const q = await r.json(); if (!r.ok) throw new Error(q.error);
    const a = await ppOfficial(q).catch(() => ({ ms: "" })); walk.ms = a.ms || "";
    // Pictures of the question when it relies on a diagram, graph or table (sent to a model that can read images).
    walk.imgs = []; if (/diagram|graph|figure|fig\.|table|shown|circuit|sketch|grid|axes/i.test(q.text)) { try { walk.imgs = (await questionShots(q)).slice(0, 3).map((s) => ({ media_type: "image/png", data: s.src.split(",")[1] })); } catch {} }
    walk.q = q;
    const part = raw.replace(/^\s*\d+\s*/, "");
    walk.msgs = [{ role: "user", content: `Question ${q.num}${part ? ", part " + part : ""} from ${name} (${q.marks || "?"} marks).\n\nQuestion text (read from the paper, symbols may be imperfect):\n${q.text}\n\n${walk.ms ? "Official mark scheme for this question (confirmed for this paper's series):\n" + walk.ms : "No confirmed official mark scheme is available for this question."}${walk.imgs.length ? "\n\nPictures of the question as printed are attached." : ""}\n\nThe student wants to be walked through ${part ? "part " + part : "this question"}. Begin.` }];
    $("rmAiQ").innerHTML = `<p class="small muted">Question ${esc(q.num)}${part ? " " + esc(part) : ""} · ${q.marks || "?"} marks · ${walk.ms ? "official mark scheme found" : "<b>no confirmed mark scheme: answers are the AI's own</b>"}${walk.imgs.length ? " · picture of the question sent" : ""}</p>`;
    $("rmAiBtns").hidden = $("rmAiAskRow").hidden = false;
    busy($("rmAiGo"), false); await walkSend(walk.msgs.pop().content, `Walk me through question ${q.num}${part ? " " + part : ""}`);
  } catch (e) { $("rmAiQ").innerHTML = `<p class="err">${esc(e.message)}</p>`; busy($("rmAiGo"), false); }
});
$("rmAiNum").addEventListener("keydown", (e) => { if (e.key === "Enter") $("rmAiGo").click(); });
$("rmAiBtns").addEventListener("click", (e) => { const b = e.target.closest("[data-ai]"); if (!b) return;
  const t = { hint: ["Give me a hint for the next step, without giving the answer.", "Hint"], next: ["Show me the next step.", "Next step"], lost: ["I don't understand the last step. Explain it more simply, with a small example if it helps.", "I don't get this step"], full: ["Show the full answer now, with where each mark comes from.", "Show full answer"] }[b.dataset.ai];
  walkSend(t[0], t[1]); });
$("rmAiSend").addEventListener("click", () => { const v = $("rmAiAsk").value.trim(); if (!v) return; $("rmAiAsk").value = ""; walkSend(v); });
$("rmAiAsk").addEventListener("keydown", (e) => { if (e.key === "Enter") $("rmAiSend").click(); });
$("rmPaper").addEventListener("change", () => { walk.q = null; $("rmAiQ").innerHTML = ""; $("rmAiLog").innerHTML = ""; $("rmAiBtns").hidden = $("rmAiAskRow").hidden = true; });
async function fillScript() {
  const sel = [$("scPaper"), $("rmPaper")];
  sel.forEach((s) => { if (!s.options.length || s.dataset.k !== ctx().key) s.innerHTML = '<option value="">Loading papers…</option>'; });
  try {
    if (sc.key !== ctx().key) { const r = await fetch(`/api/pp/papers?code=${encodeURIComponent(ctx().code || "")}&m=${encodeURIComponent(allPattern())}`); const j = await r.json(); if (!r.ok) throw new Error(j.error); sc.papers = j.papers; sc.key = ctx().key; }
    const opts = sc.papers.map((p) => paperOption(p)).join("");
    $("scPaper").innerHTML = '<option value="">Find it from my answers</option>' + opts; $("scPaper").dataset.k = ctx().key;
    $("rmPaper").dataset.k = ctx().key; fillRoomPapers(); drawRoomNote();
  } catch (e) { sel.forEach((s) => (s.innerHTML = '<option value="">Couldn\'t load the list of papers</option>')); }
}
function scDraw() { thumbs($("scThumbs"), sc.imgs); $("scFiles").textContent = sc.texts.length ? `${sc.texts.length} typed PDF${sc.texts.length > 1 ? "s" : ""} added.` : ""; $("scGo").disabled = !sc.imgs.length && !sc.texts.length; }
$("scUpload").addEventListener("click", () => $("scFile").click());
$("scFile").addEventListener("change", async (e) => {
  for (const f of e.target.files) {
    if (/^image\//.test(f.type)) sc.imgs.push(...await readImages([f]));
    else { const d = await fileForAI(f, (n) => { $("scFiles").textContent = "Reading " + f.name + ": " + n; }); if (d.imgs?.length) sc.imgs.push(...d.imgs); if (d.text) sc.texts.push(d.text); }
  }
  e.target.value = ""; sc.imgs = sc.imgs.slice(0, 30); scDraw();
});
const FIND_SCHEMA = { type: "object", additionalProperties: false, required: ["component", "year", "session"], properties: { component: { type: "string" }, year: { type: "integer" }, session: { type: "string" } } };
const SCRIPT_SCHEMA = { type: "object", additionalProperties: false, required: ["total", "max", "questions", "topics", "summary", "fixes"], properties: {
  total: { type: "integer" }, max: { type: "integer" }, grade: { type: "string" },
  questions: { type: "array", items: { type: "object", additionalProperties: false, required: ["number", "topic", "awarded", "max", "lost"], properties: { number: { type: "string" }, topic: { type: "string" }, awarded: { type: "integer" }, max: { type: "integer" }, lost: { type: "string" } } } },
  topics: { type: "array", items: { type: "object", additionalProperties: false, required: ["topic", "awarded", "max"], properties: { topic: { type: "string" }, awarded: { type: "integer" }, max: { type: "integer" } } } },
  summary: { type: "string" }, fixes: { type: "array", items: { type: "string" } } } };
function findPaper(f) {
  const comp = String(f.component || "").toLowerCase().replace(/\s+/g, ""), [unit, part] = comp.split("/");
  const sess = String(f.session || "").toLowerCase();
  const hits = sc.papers.filter((p) => { const n = p.name.toLowerCase(); return unit && n.includes(unit) && (!part || new RegExp(`[-_]${part}[-_r]|_qp_${part}`).test(n) || n.includes("_" + part + ".")); });
  return hits.find((p) => p.year === f.year && (!sess || p.session.toLowerCase().includes(sess.slice(0, 3)))) || hits.find((p) => p.year === f.year) || null;
}
$("scGo").addEventListener("click", async () => {
  $("scErr").textContent = ""; $("scOut").innerHTML = ""; const c = ctx();
  try {
    let name = $("scPaper").value;
    if (!name) {
      busy($("scGo"), true, "Finding the paper…");
      const f = await getJSON({ system: "You read exam paper details from photos.", schema: FIND_SCHEMA, effort: "low", images: sc.imgs.slice(0, 3),
        prompt: `These are a student's answers to a ${c.label} past paper. From any printed or written details (front cover, page headers, question topics), give the component code exactly as printed (for example "WPH11/01" or "0620/42"), the year, and the exam session (January, May/June, October/November...). Your best guess if not printed.${sc.texts.length ? "\n\nText from their PDF:\n" + sc.texts.join("\n").slice(0, 3000) : ""}` });
      const p = findPaper(f); if (!p) throw new Error(`It looks like ${f.component || "an unknown paper"} ${f.session} ${f.year || ""}, but that paper isn't on the board's website. Choose the paper from the list instead.`);
      name = p.name; $("scPaper").value = name;
    }
    busy($("scGo"), true, "Getting the paper and mark scheme…");
    const pr = await fetch("/api/pp/pair", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: c.code, name }) }); const pair = await pr.json(); if (!pr.ok) throw new Error(pair.error);
    if (!pair.ms) throw new Error("This paper has no public mark scheme, so it can't be marked strictly. Choose another paper.");
    busy($("scGo"), true, "Marking every question…");
    const sArgs = { system: system(EXAMINER), effort: "high", images: sc.imgs.slice(0, 20), files: [pair.qp],
      prompt: `Mark this student's whole script for the past paper ${name}. The paper and its official mark scheme are provided. Their answers are in the attached photos${sc.texts.length ? " and in this text:\n" + sc.texts.join("\n\n").slice(0, 40000) : ""}.\nMark every question in the paper (a question left blank scores 0). One entry in "questions" per numbered question or part, using the paper's numbering, with "lost" saying exactly which marking points were missed and why (empty if full marks). "max" is the paper's total. "topics" adds up marks per syllabus topic. "fixes" are the 3 changes that would gain the most marks, each quoting the student's own words. If grade boundaries are not known, leave "grade" empty.` };
    const d = await getJSON({ ...sArgs, schema: SCRIPT_SCHEMA, work: {} });
    // The app adds up the marks itself: the AI's own total can be wrong.
    for (const q of d.questions) q.awarded = clampMark(q.awarded, q.max);
    for (const t of d.topics) t.awarded = clampMark(t.awarded, t.max);
    if (d.questions.length) { d.total = d.questions.reduce((n, q) => n + q.awarded, 0); d.max = Math.max(d.max, d.questions.reduce((n, q) => n + q.max, 0)); }
    const label = sc.papers.find((p) => p.name === name)?.label || name;
    const view = (dc) => { $("scOut").innerHTML = `<div class="tile"><div class="cardhead"><h3 class="serif" style="margin:0">${esc(label)}</h3><span class="score serif">${d.total}/${d.max}</span></div><p class="muted">${Math.round((d.total / Math.max(1, d.max)) * 100)}%${d.grade ? " · about grade " + esc(d.grade) : ""} · marked against ${esc(pair.ms.split("/").pop())}</p>${dcPaperHTML(dc)}
      <div class="md">${md(d.summary)}</div>
      <h3>Biggest gains</h3><div class="md">${md(d.fixes.map((x) => "- " + x).join("\n"))}</div>
      <h3>By topic</h3>${d.topics.map((t) => { const p = Math.round((t.awarded / Math.max(1, t.max)) * 100); return `<div class="trow"><span>${esc(t.topic)}</span><div class="bar"><i style="width:${p}%;background:${heatColor(p)}"></i></div><b>${t.awarded}/${t.max}</b></div>`; }).join("")}
      <h3>Question by question</h3><table class="sctable"><tr><th>Q</th><th>Topic</th><th>Marks</th><th>Where marks were lost</th></tr>${d.questions.map((q) => `<tr><td>${esc(q.number)}</td><td>${esc(q.topic)}</td><td><b>${q.awarded}/${q.max}</b></td><td>${q.lost ? mdInline(q.lost) : '<span class="muted">Full marks</span>'}${q.dc ? `<div class="muted small">Double check: ${mdInline(q.dc)}</div>` : ""}</td></tr>`).join("")}</table></div>`; };
    view(null); busy($("scGo"), true, "Double-checking the marks…");
    const dc = await checkPaper(sArgs, d, (q) => q.lost); view(dc);
    saved.progress.push({ k: c.key, t: "MOCK: Script check " + label, s: d.total, m: d.max, g: d.grade || "", src: "script", d: Date.now() }); persist("progress");
    for (const t of d.topics) if (t.max) record(t.topic, t.awarded, t.max, "script");
  } catch (e) { $("scErr").textContent = e.message; }
  busy($("scGo"), false);
});
onShow.script = () => { fillScript(); scDraw(); };

// ================= Practice room: paper and mark scheme side by side =================
const viewURL = (name) => `/api/pp/view?code=${encodeURIComponent(ctx().code || "")}&name=${encodeURIComponent(name)}`;
// Phones and tablets can't show a PDF inside a page (Android shows nothing, iPhones only page 1), so the pages are drawn as pictures.
function drawPages(p) {
  const part = (t, c, name) => `<div class="pgpart ${c}"><b>${t}</b><div class="pgs" data-name="${esc(name)}"><p class="muted"><span class="spin"></span>Loading…</p></div></div>`;
  $("rmBox").innerHTML = part("Question paper", "", p.name) + (p.ms ? part("Mark scheme", "rmms", p.ms) : '<div class="tile empty rmms"><p class="muted">This paper has no public mark scheme.</p></div>');
  $("rmBox").classList.toggle("noms", $("rmMs").dataset.off === "1");
  for (const el of $("rmBox").querySelectorAll(".pgs")) (async () => {
    try {
      const lib = await loadPdfjs(), r = await fetch(viewURL(el.dataset.name)); if (!r.ok) throw new Error("paper " + r.status);
      const doc = await lib.getDocument({ data: new Uint8Array(await r.arrayBuffer()), isEvalSupported: false, useSystemFonts: false, standardFontDataUrl: "/vendor/standard_fonts/" }).promise;
      el.innerHTML = Array.from({ length: doc.numPages }, (_, i) => `<div class="pg" data-n="${i + 1}"></div>`).join("");
      const io = new IntersectionObserver((es) => es.forEach(async (x) => {
        if (!x.isIntersecting) return; io.unobserve(x.target); const n = +x.target.dataset.n;
        try { const page = await doc.getPage(n), vp = page.getViewport({ scale: 2 }), cv = document.createElement("canvas"); cv.width = vp.width; cv.height = vp.height;
          await page.render({ canvasContext: cv.getContext("2d"), viewport: vp }).promise; x.target.innerHTML = `<img class="pgimg" src="${cv.toDataURL("image/jpeg", 0.85)}" alt="Page ${n}">`; x.target.style.aspectRatio = "auto"; cv.width = 0; }
        catch { x.target.innerHTML = '<p class="muted">This page couldn\'t be drawn.</p>'; }
      }), { root: el, rootMargin: "600px" });
      el.querySelectorAll(".pg").forEach((g) => io.observe(g));
    } catch { el.innerHTML = `<p class="muted">Couldn't load it here. <a href="${viewURL(el.dataset.name)}" target="_blank" rel="noopener">Open it in a new tab</a></p>`; }
  })();
}
function drawRoom() {
  const p = sc.papers.find((x) => x.name === $("rmPaper").value);
  if (!p) { $("rmBox").innerHTML = ""; return; }
  if (matchMedia("(max-width:860px),(pointer:coarse)").matches) { drawPages(p); return; }
  $("rmBox").innerHTML = `<iframe class="pdf" src="${viewURL(p.name)}" title="Question paper"></iframe>${p.ms ? `<iframe class="pdf rmms" src="${viewURL(p.ms)}" title="Mark scheme"></iframe>` : '<div class="tile empty rmms"><p class="muted">This paper has no public mark scheme.</p></div>'}`;
  $("rmBox").classList.toggle("noms", $("rmMs").dataset.off === "1");
}
$("rmPaper").addEventListener("change", drawRoom);
$("rmLayout").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; $("rmLayout").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b)); $("rmBox").className = "room " + b.dataset.v + ($("rmMs").dataset.off === "1" ? " noms" : ""); });
$("rmMs").addEventListener("click", () => { const off = $("rmMs").dataset.off !== "1"; $("rmMs").dataset.off = off ? "1" : "0"; $("rmMs").textContent = off ? "Show mark scheme" : "Hide mark scheme"; $("rmBox").classList.toggle("noms", off); });
onShow.room = async () => { await fillScript(); if (!$("rmBox").innerHTML) drawRoom(); };

// ================= Topic heatmap =================
const heatColor = (p) => (p == null ? "var(--soft)" : p < 50 ? "var(--bad)" : p < 70 ? "var(--amber)" : "var(--gold)");
function topicStats() {
  const topics = getTopics(), rs = saved.progress.filter((r) => r.k === ctx().key && !/^MOCK:/.test(r.t) && r.src !== "cards");
  if (!topics) return null;
  const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  return topics.map((t) => {
    const n = norm(t.name), kws = (t.keywords || []).map(norm).filter(Boolean);
    const mine = rs.filter((r) => { const x = norm(r.t); return x && (canonTopic(ctx().key, r.t) === t.name || x.includes(n) || n.includes(x) || kws.some((k) => k.length > 3 && x.includes(k))); });
    const m = mine.reduce((a, r) => a + r.m, 0);
    return { name: t.name, n: mine.length, pct: m ? Math.round((mine.reduce((a, r) => a + r.s, 0) / m) * 100) : null };
  });
}
function heatHTML(compact) {
  const st = topicStats();
  if (!st) return `<p class="muted">See your accuracy on every syllabus topic.</p><button type="button" class="ghost small heatload">Load my syllabus topics</button>`;
  const sorted = [...st].sort((a, b) => (a.pct ?? 101) - (b.pct ?? 101));
  return `<div class="heat ${compact ? "compact" : ""}">${sorted.map((t) => `<button type="button" class="cell" data-t="${esc(t.name)}" style="--c:${heatColor(t.pct)}" title="${esc(t.name)}: ${t.pct == null ? "not practised yet" : t.pct + "% from " + t.n + " answers"}. Tap to practise."><span>${esc(t.name)}</span><b>${t.pct == null ? "–" : t.pct + "%"}</b></button>`).join("")}</div>
    <p class="muted heatkey"><i style="background:var(--bad)"></i>under 50% <i style="background:var(--amber)"></i>50–69% <i style="background:var(--gold)"></i>70%+ <i style="background:var(--soft)"></i>not practised. Weakest first. Tap a topic to practise it.</p>`;
}
function wireHeat(box) {
  box.querySelector(".heatload")?.addEventListener("click", async (e) => { busy(e.target, true, "Reading the syllabus…"); try { await topicList(); } catch (err) { toast(err.message); } box.innerHTML = heatHTML(box.id === "hmHeat"); wireHeat(box); });
  box.querySelectorAll(".cell").forEach((b) => b.addEventListener("click", () => { $("qTopic").value = b.dataset.t; show("quiz"); $("qGo").click(); }));
}

// ================= Dashboard =================
function renderHome() {
  const h = new Date().getHours(), name = (typeof me !== "undefined" && me?.name) ? me.name.split(" ")[0] : "";
  $("hmHello").textContent = saved.progress.length ? `${h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"}${name ? ", " + name : ""}.` : `Welcome to Study mate AI${name ? ", " + name : ""}.`;
  $("hmDate").textContent = new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }) + " · " + ctx().label;
  const done = local.get(dayKey(), 0); $("hmCount").textContent = `${done} of ${DAILY_GOAL} today`; $("hmMeter").style.width = Math.min(100, (done / DAILY_GOAL) * 100) + "%";
  const s = typeof stats === "function" ? stats() : null; $("hmSub").textContent = s ? `${s.points} points · ${seenList().length} past-paper questions seen` : "";
  $("hmHeat").innerHTML = heatHTML(true); wireHeat($("hmHeat"));
  const s1 = local.get("picked", false) || saved.progress.length > 0, s2 = saved.progress.some((r) => r.src === "pp"), s3 = local.get("sawProgress", false);
  [[s1, "gs1", 1], [s2, "gs2", 2], [s3, "gs3", 3]].forEach(([ok, id, n]) => { $(id).textContent = ok ? "✓" : n; $(id).classList.toggle("ok", ok); });
  $("gs1t").textContent = s1 ? `Studying ${ctx().label}. Change it any time.` : "Choose your board, level and subject.";
  $("hmStart").hidden = s1 && s2 && s3;
  renderPath(); renderGo();
}
document.querySelectorAll("#p-home [data-go]").forEach((b) => b.addEventListener("click", () => {
  const [k, kind] = b.dataset.go.split(":");
  if (k === "pp" && kind) { ses.format = kind; saveSes(); if (run) ppReset(); show("pp"); } else show(k);
}));
$("hmAskGo").addEventListener("click", () => { const v = $("hmAsk").value.trim(); show("ask"); if (v) { $("askIn").value = v; $("hmAsk").value = ""; $("askSend").click(); } });
$("hmAsk").addEventListener("keydown", (e) => { if (e.key === "Enter") $("hmAskGo").click(); });
onShow.home = renderHome;
document.addEventListener("visibilitychange", () => { if (!document.hidden && booted && $("p-home").classList.contains("on")) renderHome(); });   // a new day may have started

// ================= Continue button, estimated grade and streak (Dashboard, and after each session). No AI is used here. =================
const openKey = () => "ppOpen:" + ctx().key, dryKey = () => "ppDry:" + ctx().key;
// Remembers a practice session that isn't finished, so it can be picked up again after the app was closed. Timed ones aren't kept.
function saveOpen() {
  if (!run || run.over || run.timed) return; const left = run.n - run.i - (run.qs[run.i]?.done ? 1 : 0);
  local.set(openKey(), left > 0 ? { d: Date.now(), left, ses: { format: ses.format, topicMode: ses.topicMode, topics: ses.topics, src: ses.src, exp: ses.exp, minMarks: ses.minMarks || 0 } } : null);
}
const sesAbout = (x) => x.src === "mistakes" ? " from your mistakes" : x.src === "weak" ? " on your weak topics" : x.topicMode === "choose" && x.topics?.length === 1 ? " on " + x.topics[0] : x.topicMode === "choose" && x.topics?.length ? ` on ${x.topics.length} topics` : "";
const qs = (n) => `${n} question${n === 1 ? "" : "s"}`;
// What to do next in this subject: an unfinished session, the last topic until it's strong, the weakest one, mistakes, then a new topic.
function contPick() {
  const k = ctx().key, today = todayStr();
  if (run && !run.over) return { t: `Continue: question ${run.i + 1} of ${run.n}${sesAbout(ses)}`, d: "Your session is still open.", fn: () => show("pp") };
  const real = papers().some((p) => p.m), n = isEnglish() ? 1 : 5;
  const go = (opts) => () => { $("ppPaper").value = "all"; contAuto = true; startSession({ n, ...opts }); };
  const topic = (name, d) => real ? { t: `Continue: ${qs(n)} on ${name}`, d, fn: go({ topicMode: "choose", topics: [name] }) } : { t: `Continue: a short quiz on ${name}`, d, fn: () => { $("qTopic").value = name; show("quiz"); $("qGo").click(); } };
  const o = local.get(openKey(), null);
  if (real && o?.left > 0 && Date.now() - o.d < 7 * DAY) return { t: `Continue: ${qs(o.left)} left${sesAbout(o.ses)}`, d: "You stopped partway through. Pick up where you left off.", fn: go({ ...o.ses, n: o.left }) };
  const graded = saved.progress.filter((r) => r.k === k && !/^MOCK:/.test(r.t) && r.src !== "cards");
  if (!graded.length) return real ? { t: `Start: ${qs(n)}`, d: "A quick mix from real past papers, to see where you are.", fn: go({}) } : { t: "Start: a short quiz", d: "To see where you are.", fn: () => { $("qTopic").value = ""; show("quiz"); $("qGo").click(); } };
  const dry = local.get(dryKey(), {}), st = (topicStats() || []).filter((t) => !(Date.now() - dry[t.name] < 14 * DAY));
  const doneToday = (name) => graded.filter((r) => todayStr(new Date(r.d)) === today && canonTopic(k, r.t) === name).length;   // ten on one topic is enough for a day
  const open = st.filter((t) => t.pct != null && t.pct < 70 && doneToday(t.name) < 10).sort((a, b) => a.pct - b.pct);
  const names = new Set(st.map((t) => t.name)), last = graded.map((r) => canonTopic(k, r.t)).filter((t) => names.has(t)).at(-1), cur = open.find((t) => t.name === last);
  if (cur) return topic(cur.name, `Your last topic. You're at ${cur.pct}% on it, and 70% is the target.`);
  if (open[0]) return topic(open[0].name, `Your weakest topic, at ${open[0].pct}%.`);
  const miss = local.get(missKey(), []).length;
  if (real && miss >= 3) return { t: `Continue: put right ${Math.min(5, miss)} of your mistakes`, d: "Questions you got wrong before.", fn: go({ src: "mistakes", n: Math.min(5, miss) }) };
  const fresh = st.find((t) => t.pct == null); if (fresh) return topic(fresh.name, "A topic you haven't tried yet.");
  return real ? { t: `Continue: ${qs(n)}`, d: "A mix of all your topics.", fn: go({}) } : { t: "Continue: a short quiz", d: "A mix of all your topics.", fn: () => { $("qTopic").value = ""; show("quiz"); $("qGo").click(); } };
}
// The Continue button must never lead to an empty page: a topic with no new questions is put aside for two weeks and the next choice starts.
let contAuto = false;
function contSkip() {
  local.set(openKey(), null); const name = ses.topicMode === "choose" ? ses.topics[0] : "";
  if (name) { local.set(dryKey(), { ...local.get(dryKey(), {}), [name]: Date.now() }); toast(`No new questions on ${name} right now, so here's something else.`); }
  else if (ses.src === "mistakes") local.set(missKey(), []); else return false;   // even the mix is empty: show the usual choices
  contPick().fn(); return true;
}

// The grade estimate: the share of marks earned lately, set against the board's own published boundaries for this student's papers.
const GRADE_MARKS = 120, GRADE_MIN = 40;   // looks at about the last 120 marks, and says nothing before 40
function gradeLines() {
  const c = ctx(), B = (window.BOUNDS || {})[c.key]; let ps = papers(), m, g;
  if (ps.some((p) => /\((Extended|Higher)\)/.test(p.p))) ps = ps.filter((p) => !/\((Core|Foundation)\)/.test(p.p));
  if (c.code === "9709" && ps.some((p) => /^Paper 3/.test(p.p))) ps = ps.filter((p) => !/^Paper 2/.test(p.p));
  if (B?.units) {
    const rows = ps.map((p) => B.units[unitId(p)]).filter(Boolean); if (!rows.length) return null;
    const sum = (f) => rows.reduce((a, r) => a + f(r), 0); m = sum((r) => r.m); g = {};
    for (const x of Object.keys(rows[0].g)) if (x !== "A*" && rows.every((r) => r.g[x] != null)) g[x] = sum((r) => r.g[x]);
    if (!asOnly() && g.A != null) { if (B.star) g["A*"] = g.A + B.star * m; else if (rows.some((r) => r.g["A*"])) g["A*"] = sum((r) => r.g["A*"] ?? r.g.A); }
  } else if (B) {
    const R = ((window.MYPLAN || {}).versions || {})[c.code] === "R" && B.R, F = B.stdF && ps.length && ps.every((p) => /Foundation/.test(p.p));
    const x = B[(R ? "R" : "std") + (F ? "F" : "")]; m = x.m; g = x.g;
  } else return null;
  return { list: Object.entries(g).map(([x, v]) => ({ g: x, f: v / m })).sort((a, b) => b.f - a.f), ref: Math.max(...ps.map((p) => p.marks || 0)) || m };
}
function recentMarks(before = Infinity) {
  const k = ctx().key; let s = 0, m = 0, n = 0; const topics = new Set();
  for (let i = saved.progress.length - 1; i >= 0 && m < GRADE_MARKS; i--) { const r = saved.progress[i];
    if (r.k !== k || r.d >= before || /^MOCK:/.test(r.t) || ["cards", "explain", "code"].includes(r.src)) continue; s += r.s; m += r.m; n++; topics.add(canonTopic(k, r.t)); }
  return { s, m, n, f: m ? s / m : 0, topics };
}
function gradeNow(before) {
  const e = recentMarks(before), L = gradeLines(); if (e.m < GRADE_MIN) return { e, few: Math.ceil(GRADE_MIN - e.m) }; if (!L) return { e };
  const i = L.list.findIndex((x) => e.f >= x.f - 1e-9), at = i < 0 ? null : L.list[i], next = i < 0 ? L.list.at(-1) : L.list[i - 1] || null, marks = (f) => Math.max(1, Math.ceil(f * L.ref - 1e-6));
  return { e, L, at, next, need: next ? marks(next.f - e.f) : 0, fill: next ? (e.f - (at?.f || 0)) / (next.f - (at?.f || 0)) : 1 };
}
const aG = (g) => (/^[AEF8]/.test(g) ? "an " : "a ") + g;
function gradeHTML(before, since) {
  const G = gradeNow(), was = gradeNow(before), bar = (x) => `<div class="meter"><i style="width:${Math.round(Math.max(0.03, Math.min(1, x)) * 100)}%"></i></div>`;
  if (G.few) return `<span class="muted small">Estimated grade</span><b class="serif">Not enough answers yet</b>${bar(G.e.m / GRADE_MIN)}<small class="muted">About ${G.few} more mark${G.few === 1 ? "" : "s"} of questions and you'll see it.</small>`;
  if (!G.L) return `<span class="muted small">Your recent score</span><b class="serif">${Math.round(G.e.f * 100)}%</b>${bar(G.e.f)}<small class="muted">From your last ${G.e.m} marks. The app has no grade boundaries for this subject.</small>`;
  const head = G.at ? (G.next ? `You're at ${aG(G.at.g)}, ${G.need} mark${G.need === 1 ? "" : "s"} from ${aG(G.next.g)}` : `You're at ${aG(G.at.g)}, the top grade here`) : `${G.need} mark${G.need === 1 ? "" : "s"} from ${aG(G.next.g)}`;
  const diff = was.few || !was.L ? 0 : Math.round((G.e.f - was.e.f) * G.L.ref), st = topicStats(), seen = st ? st.filter((t) => G.e.topics.has(t.name)).length : 0;
  const move = diff ? `<small class="${diff > 0 ? "up" : "muted"}">${diff > 0 ? "▲" : "▼"} ${Math.abs(diff)} mark${Math.abs(diff) === 1 ? "" : "s"} ${diff > 0 ? "up" : "down"} ${since}</small>` : "";
  return `<span class="muted small">Estimated grade${G.e.m < 100 ? " (early)" : ""}</span><b class="serif">${head}</b>${bar(G.fill)}${move}<small class="muted">On ${G.L.ref === 80 ? "an" : "a"} ${G.L.ref}-mark paper, with ${esc(window.BOUNDS_SERIES)} boundaries. From your last ${G.e.m} marks${seen ? `, on ${seen} of ${st.length} topics` : ""}.</small>`;
}
function streakHTML() {
  const S = STREAK, more = S.goal - S.today, q = (n) => `${n} more question${n === 1 ? "" : "s"}`;
  const week = S.week.map(({ d, n }, i) => { const on = n >= S.goal, now = i === 6; return `<span class="${on ? "on" : now ? "now" : ""}" title="${spDate(d).toLocaleDateString(undefined, { weekday: "long" })}: ${n} question${n === 1 ? "" : "s"}"><i>${on ? "✓" : now && n ? n : ""}</i>${spDate(d).toLocaleDateString(undefined, { weekday: "narrow" })}</span>`; }).join("");
  const line = more <= 0 ? `Today counts. ${S.left ? "You can take one day off this week." : "Your day off this week is used."}` : !S.streak ? `${q(more)} today start${more === 1 ? "s" : ""} your streak. One day off a week is fine.` : S.left ? `${q(more)} to make today count.` : `${q(more)} today, or the streak starts again.`;
  const free = S.steps.filter((s) => s.free), owed = free.filter((s) => s.got && !s.given), goal = free.length ? free.at(-1) : S.steps[0], next = S.steps.find((s) => !s.got && s.n > S.streak), end = goal && !goal.got ? goal : null;
  const prize = (owed.length ? `<small class="up">🎁 You earned ${owed.map((s) => s.label).join(" and ")}. The owner adds it to your account.</small>` : "")
    + (end ? `<div class="meter"><i style="width:${Math.min(100, (S.streak / end.n) * 100)}%"></i></div><small><b>${S.streak} of ${end.n} days</b> to ${end.label}.${next && next !== end ? ` First: ${next.label} at ${next.n}.` : ""}</small>` : "");
  return `<span class="muted small">Streak</span><b class="serif">🔥 ${S.streak} day${S.streak === 1 ? "" : "s"}</b><div class="wk">${week}</div><small class="muted">${line}</small>${prize}`;
}
function renderGo() {
  const box = $("hmGo"); box.hidden = !(saved.progress.length || local.get("picked", false) || window.MYPLAN); if (box.hidden) return;
  const p = contPick(), d = new Date(); d.setHours(0, 0, 0, 0);
  $("hmGoBtn").textContent = p.t; $("hmGoBtn").onclick = p.fn; $("hmGoNote").textContent = p.d; $("hmGrade").innerHTML = gradeHTML(d.getTime(), "today"); $("hmStreak").innerHTML = streakHTML();
}
let gainFrom = 0;   // when the last practice session started, to show how far it moved the grade
const gainHTML = () => `<div>${gradeHTML(gainFrom, "in this session")}</div><div>${streakHTML()}</div>`;

// ================= Online Library: official papers from the board's site =================
let olList = [], olTimer = null;
async function renderOnlineLib(refresh = true) {
  if (!svc.online) return;
  try {
    if (refresh) { const r = await fetch("/api/pp/list?code=" + encodeURIComponent(ctx().code || "")); const j = await r.json(); if (!r.ok) throw new Error(j.error); olList = j.papers; olShowStatus(j.status); }
    const q = $("olQ").value.trim().toLowerCase();
    const rows = olList.filter((p) => !q || `${p.name} ${p.year} ${p.session} ${p.type} paper ${p.paper}`.toLowerCase().includes(q)).slice(0, 60);
    $("olList").innerHTML = rows.length ? rows.map((p) => `<div class="file"><div><b>${esc(p.session ? p.session + " " : "")}${p.year || ""} ${esc(p.type)}${p.paper ? " · Paper " + esc(p.paper) : ""}</b><div class="muted">${esc(p.name)}</div></div>${p.loaded ? '<span class="pill">Ready</span>' : `<button type="button" class="ghost small" data-ol="${esc(p.name)}">Add</button>`}</div>`).join("") : '<p class="muted">No papers match.</p>';
  } catch (e) { $("olStatus").textContent = e.message; }
}
function olShowStatus(st) {
  $("olStatus").textContent = st?.loading ? `Loading papers: ${st.done} of ${st.total}…` : st?.error ? "Couldn't load some papers: " + st.error : "";
  clearTimeout(olTimer); if (st?.loading) olTimer = setTimeout(async () => { const r = await fetch("/api/pp/status?code=" + encodeURIComponent(ctx().code || "")); const s2 = await r.json(); if (!s2.loading) renderOnlineLib(); else olShowStatus(s2); }, 1500);
}
async function olLoad(names) { const r = await fetch("/api/pp/load", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: ctx().code, names }) }); olShowStatus(await r.json()); }
$("olList").addEventListener("click", (e) => { const b = e.target.closest("[data-ol]"); if (b) { b.disabled = true; olLoad([b.dataset.ol]); } });
$("olNewest").addEventListener("click", () => olLoad(null));
$("olQ").addEventListener("input", () => renderOnlineLib(false));

// ================= Appearance: dark (default) or light =================
function applyTheme() { const light = local.get("theme", "dark") === "light"; document.documentElement.classList.toggle("light", light); $("themeLbl").textContent = light ? "☾" : "☀"; $("themeBtn").title = light ? "Switch to dark" : "Switch to light"; }
$("themeBtn").addEventListener("click", () => { local.set("theme", local.get("theme", "dark") === "light" ? "dark" : "light"); applyTheme(); });
applyTheme();

// ================= My subjects: board and level filters, one card per subject =================
let sjBoard = null, sjLevel = null;
function chooseSubject(bk, lk, i) {
  $("board").value = bk; sel.level = lk; fillLevels(); $("level").value = lk; sel.subject = i; fillSubjects(); $("subject").value = String(i); subjectChanged();
}
function renderSubjects() {
  sjBoard ||= $("board").value; const lv = DATA[sjBoard].levels; if (!lv[sjLevel]) sjLevel = lv[$("level").value] && sjBoard === $("board").value ? $("level").value : Object.keys(lv)[0];
  $("sjBoard").innerHTML = Object.entries(DATA).map(([k, b]) => `<button type="button" class="${k === sjBoard ? "on" : ""}" data-b="${k}">${esc(b.name.replace(/^Pearson /, ""))}</button>`).join("");
  $("sjLevel").innerHTML = Object.entries(lv).map(([k, l]) => `<button type="button" class="${k === sjLevel ? "on" : ""}" data-l="${k}">${esc(l.name.replace(/ \(.*\)/, ""))}</button>`).join("");
  const cur = ctx().key;
  $("sjGrid").innerHTML = lv[sjLevel].subjects.map(([n, c], i) => {
    const key = `${sjBoard}-${sjLevel}-${c || n}`, rs = saved.progress.filter((r) => r.k === key && !/^MOCK:/.test(r.t) && r.src !== "cards");
    const topics = getTopics(key), done = topics ? topics.filter((t) => rs.some((r) => canonTopic(key, r.t) === t.name || r.t.toLowerCase() === t.name.toLowerCase())).length : 0, total = topics?.length || 0;
    const acc = rs.length ? Math.round((rs.reduce((a, r) => a + r.s, 0) / rs.reduce((a, r) => a + r.m, 0)) * 100) : null;
    return `<div class="tile sj ${key === cur ? "cur" : ""}"><div class="cardhead"><span class="initials serif">${esc(n.replace(/[^A-Za-z ]/g, "").split(" ").filter(Boolean).slice(0, 2).map((w) => w[0]).join("") || n[0])}</span><span class="muted">${esc(DATA[sjBoard].name.split(" ").pop())} ${esc(lv[sjLevel].name.replace(/ \(.*\)/, "").replace("International A Level", "IAL"))}${c ? " · " + esc(c) : ""}</span></div>
      <h3>${esc(n)}</h3><p class="muted">${rs.length ? `${rs.length} answers marked · ${acc}% accuracy` : "No practice yet"}</p>
      <div class="meter"><i style="width:${total ? Math.min(100, (done / total) * 100) : 0}%"></i></div><p class="muted">${total ? `${Math.min(done, total)} of ${total} topics practised` : "Topics appear once you start"}</p>
      <div class="row" style="justify-content:space-between;align-items:center"><button type="button" class="linkbtn" data-go="${i}">Set up session →</button>${key === cur ? '<span class="pill gold">Studying now</span>' : `<button type="button" class="ghost small" data-pick="${i}">Choose</button>`}</div></div>`;
  }).join("");
}
$("sjBoard").addEventListener("click", (e) => { const b = e.target.closest("[data-b]"); if (!b) return; sjBoard = b.dataset.b; sjLevel = null; renderSubjects(); });
$("sjLevel").addEventListener("click", (e) => { const b = e.target.closest("[data-l]"); if (!b) return; sjLevel = b.dataset.l; renderSubjects(); });
$("sjGrid").addEventListener("click", (e) => {
  const b = e.target.closest("[data-go],[data-pick]"); if (!b) return;
  chooseSubject(sjBoard, sjLevel, +(b.dataset.go ?? b.dataset.pick)); local.set("picked", true);
  if (b.dataset.go != null) show("pp"); else renderSubjects();
});
onShow.subjects = renderSubjects;

// ================= Progress: today, key numbers, heatmap / written history / scripts =================
function progressTop() {
  const c = ctx(), rs = saved.progress.filter((r) => r.k === c.key && !/^MOCK:/.test(r.t) && r.src !== "cards"), m = rs.reduce((a, r) => a + r.m, 0);
  const done = local.get(dayKey(), 0); $("pgToday").textContent = done; $("pgTodayT").textContent = `/ ${DAILY_GOAL} today · ${Math.max(0, DAILY_GOAL - done)} to go`; $("pgTodayM").style.width = Math.min(100, (done / DAILY_GOAL) * 100) + "%";
  const st = topicStats() || [], tried = st.filter((t) => t.pct != null);
  $("kAcc").textContent = (m ? Math.round((rs.reduce((a, r) => a + r.s, 0) / m) * 100) : 0) + "%"; $("kAtt").textContent = rs.length;
  $("kCov").textContent = (st.length ? Math.round((tried.length / st.length) * 100) : 0) + "%";
  // Mastery: each topic's accuracy, trusted more as answers build up (5 answers = full weight), averaged over the whole syllabus.
  $("kMas").textContent = (st.length ? Math.round(st.reduce((a, t) => a + (t.pct == null ? 0 : t.pct * Math.min(1, t.n / 5)), 0) / st.length) : 0) + " / 100";
  pgTab(local.get("pgTab", "heat"));
}
function pgTab(v) {
  local.set("pgTab", v); $("pgTabs").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.v === v)); const box = $("pgTabBox"), c = ctx();
  if (v === "heat") { box.innerHTML = heatHTML(false); wireHeat(box); return; }
  if (v === "written") { const rs = saved.progress.filter((r) => r.k === c.key && ["pp", "mark", "quiz"].includes(r.src) && r.m > 1).slice(-40).reverse();
    box.innerHTML = rs.length ? rs.map((r) => `<div class="trow"><span>${esc(r.t)}<br><span class="muted">${new Date(r.d).toLocaleString()}</span></span><div class="bar"><i style="width:${Math.round((r.s / r.m) * 100)}%;background:${heatColor(Math.round((r.s / r.m) * 100))}"></i></div><b>${r.s}/${r.m}</b></div>`).join("") : '<p class="muted">Written answers you get marked appear here.</p>'; return; }
  const ms = saved.progress.filter((r) => r.k === c.key && /^MOCK:/.test(r.t)).slice(-30).reverse();
  box.innerHTML = ms.length ? ms.map((r) => `<div class="trow"><span>${esc(r.t.slice(6))}<br><span class="muted">${new Date(r.d).toLocaleDateString()}</span></span><div class="bar"><i style="width:${Math.round((r.s / r.m) * 100)}%"></i></div><b>${r.s}/${r.m}${r.g ? " " + esc(r.g) : ""}</b></div>`).join("") + '<div class="row" style="margin-top:10px"><button type="button" class="ghost small" id="pgScript">Check another script</button></div>' : '<p class="muted">Mock exams and scripts you get marked appear here.</p><button type="button" class="ghost small" id="pgScript">Check a script</button>';
  $("pgScript")?.addEventListener("click", () => show("script"));
}
$("pgTabs").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) pgTab(b.dataset.v); });

// ================= Suggest something =================
$("suggestBtn").addEventListener("click", () => { closeSide(); const pane = document.querySelector(".pane.on .paper") || document.querySelector(".pane.on"); if (pane) { reportBox(pane, { where: "Suggestion", source: tabName(local.get("tab", "home")), question: "" }); pane.querySelector(".report b").textContent = "What would make Study mate AI better?"; pane.querySelector(".report textarea").placeholder = "An idea, a bug, or something that's missing"; window.scrollTo(0, 0); document.querySelector(".maincol").scrollTo(0, 0); } });

// ================= Path to an A* (or a 9): one next step at a time, built from the student's own results =================
const goalGrade = () => /International GCSE/.test(ctx().level) ? "9" : asOnly() ? "A" : "A*";
const BOUNDARY_URL = () => /Pearson/.test(ctx().board) ? "https://qualifications.pearson.com/en/support/support-topics/results-certification/grade-boundaries.html"
  : /IGCSE/.test(ctx().level) ? "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-upper-secondary/cambridge-igcse/grade-threshold-tables/"
  : "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-advanced/cambridge-international-as-and-a-levels/grade-threshold-tables/";
function startSession(opts) { Object.assign(ses, { format: "any", topicMode: "mix", n: 10, time: 0, src: "unseen", exp: "now", exam: false, minMarks: 0 }, opts); saveSes(); if (run) ppReset(); show("pp"); $("ppGo").click(); }
function pathSteps() {
  const k = ctx().key, mine = saved.progress.filter((r) => r.k === k && r.src !== "cards"), pp = mine.filter((r) => r.src === "pp" || r.src === "quiz");
  const graded = mine.filter((r) => !/^MOCK:/.test(r.t)), acc = graded.reduce((a, r) => a + r.m, 0) ? Math.round((graded.reduce((a, r) => a + r.s, 0) / graded.reduce((a, r) => a + r.m, 0)) * 100) : null;
  const st = (topicStats() || []).filter((t) => t.pct != null).sort((a, b) => a.pct - b.pct), weak = st.find((t) => t.pct < 70);
  const ppMiss = local.get(missKey(), []).length, miss = Math.max(ppMiss, saved.mistakes.filter((m) => m.k === k && !m.fixed).length);
  const mocks = mine.filter((r) => /^MOCK:/.test(r.t)).sort((a, b) => b.d - a.d), last = mocks[0];
  const recentMock = last && Date.now() - last.d < 14 * DAY, checked = pp.length >= 10 || local.get("checked:" + k, false);
  return [
    { done: checked, t: "Take the starting check", d: checked ? `Done. Your accuracy so far is ${acc ?? "–"}%.` : "10 mixed past-paper questions to find where you are.", go: "Start the check", fn: () => { local.set("checked:" + k, true); startSession({ n: 10 }); } },
    { done: checked && !weak && st.length > 0, t: weak ? `Fix your weakest topic: ${weak.name}` : "Practise your weakest topics", d: weak ? `${weak.pct}% from ${weak.n} answers. Aim for 70% or more, then it drops off this list.` : st.length ? "No topic is below 70% right now." : "Load your syllabus topics (below) so this can find your weak spots.", go: "Practise it", fn: () => startSession({ src: "weak", n: 10 }) },
    { done: checked && miss === 0, t: "Redo your mistakes", d: miss ? `${miss} question${miss > 1 ? "s" : ""} you got wrong. They come back until you get them right.` : "Nothing to redo. Mistakes come back here until you get them right.", go: "Redo them", fn: () => ppMiss ? startSession({ src: "mistakes", n: Math.min(20, Math.max(5, ppMiss)) }) : show("mist") },
    { done: false, locked: (acc ?? 0) < 70, t: "Step up to harder questions", d: (acc ?? 0) >= 70 ? "Longer written questions worth 4 marks or more, the ones that separate the top grades." : `Unlocks at 70% accuracy${acc != null ? ` (you're at ${acc}%)` : ""}. Easier wins first.`, go: "Try them", fn: () => startSession({ format: "written", n: 5, minMarks: 4 }) },
    { done: recentMock, t: `Sit a strictly marked mock`, d: last ? `Latest: ${Math.round((last.s / last.m) * 100)}% (${last.s}/${last.m})${last.g ? `, estimated grade ${esc(last.g)}` : ""}, ${new Date(last.d).toLocaleDateString()}.${recentMock ? "" : " Time for another one."}` : "A full paper in the official format, every two weeks, to see the gap to the top grade.", go: "Sit a mock", fn: () => show("mock") },
  ];
}
function renderPath() {
  const k = ctx().key, steps = pathSteps(), now = steps.findIndex((s) => !s.done && !s.locked), g = goalGrade();
  $("ptGoal").textContent = g === "9" ? "a 9" : g === "A" ? "an A" : "an A*"; $("ptWhere").textContent = `${steps.filter((s) => s.done).length} of ${steps.length} done`;
  $("ptHead").textContent = now < 0 ? "You're on track. Keep the streak going." : "Here's what to do next.";
  $("ptSteps").innerHTML = steps.map((s, i) => `<div class="ptstep ${s.done ? "done" : ""} ${i === now ? "now" : ""}"><b class="n">${s.done ? "✓" : i + 1}</b><span><strong>${esc(s.t)}</strong><small>${s.d}</small></span>${s.locked ? '<span class="muted small">Locked for now</span>' : `<button type="button" class="${i === now ? "gold" : "ghost"} small go" data-pt="${i}">${esc(s.go)}</button>`}</div>`).join("");
  $("ptSteps").querySelectorAll("[data-pt]").forEach((b) => b.addEventListener("click", () => steps[+b.dataset.pt].fn()));
  const top = gradeLines()?.list.find((x) => x.g === g), tgt = local.get("target:" + k, "") || (top ? Math.ceil(top.f * 100) : ""), last = saved.progress.filter((r) => r.k === k && /^MOCK:/.test(r.t)).sort((a, b) => b.d - a.d)[0], pct = last ? Math.round((last.s / last.m) * 100) : null;
  $("ptNote").innerHTML = `<span class="ptgap">Marks you need for ${g === "9" ? "a 9" : g === "A" ? "an A" : "an A*"}: <input type="number" min="30" max="100" id="ptTarget" value="${esc(String(tgt))}" placeholder="%"> %
    ${tgt && pct != null ? `<b>${pct >= +tgt ? "Your latest mock is above it." : `Your latest mock is ${+tgt - pct} percentage points short.`}</b>` : ""}</span>
    ${top ? `${esc(window.BOUNDS_SERIES)} boundaries are filled in. They` : "Boundaries"} change every exam series, so check the real one for your paper in the <a href="${BOUNDARY_URL()}" target="_blank" rel="noopener">board's grade boundaries</a>. Grades shown in the app are estimates, not promises.`;
  $("ptTarget").addEventListener("change", (e) => { local.set("target:" + k, e.target.value); renderPath(); });
}

// ================= Check calculations with code =================
// Finds worked lines like "0.20 × (−4.0 − 6.0) = −2.0" in an answer, works them out exactly, and flags any that are wrong.
function calcEval(src) {
  let s = src.replace(/\\left|\\right|\\,|\\;|\\!|\s+/g, "").replace(/\\(times|cdot)/g, "*").replace(/[×·⋅]/g, "*").replace(/\\div|÷/g, "/").replace(/[−–]/g, "-")
    .replace(/\\pi|π/g, "(pi)").replace(/\\sqrt\{([^{}]+)\}/g, "sqrt($1)").replace(/√\(?([\d.]+)\)?/g, "sqrt($1)").replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, "(($1)/($2))")
    .replace(/\^\{([^{}]+)\}/g, "^($1)").replace(/[{}]/g, "").replace(/²/g, "^2").replace(/³/g, "^3").replace(/\\(sin|cos|tan|ln|log)/g, "$1")
    .replace(/(\d+\.?\d*)\*10\^\(?(-?\d+)\)?/g, "($1e$2)");   // "500 × 10^-9" is one number
  if (!/^[\d.+\-*/^()a-z,]+$/.test(s) || /[a-z]/.test(s.replace(/sqrt|sin|cos|tan|ln|log|pi|e(?=[\d+-])/g, ""))) return null;
  let i = 0; const peek = () => s[i];
  const num = () => { const m = s.slice(i).match(/^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/); if (!m) throw 0; i += m[0].length; return parseFloat(m[0]); };
  const prim = () => {
    if (peek() === "(") { i++; const v = add(); if (s[i++] !== ")") throw 0; return v; }
    if (peek() === "-") { i++; return -pow(); } if (peek() === "+") { i++; return pow(); }
    const f = s.slice(i).match(/^(sqrt|sin|cos|tan|ln|log|pi)/);
    if (f) { i += f[0].length; if (f[1] === "pi") return Math.PI; const a = prim(); const deg = (x) => (x * Math.PI) / 180;
      return { sqrt: Math.sqrt, sin: (x) => Math.sin(deg(x)), cos: (x) => Math.cos(deg(x)), tan: (x) => Math.tan(deg(x)), ln: Math.log, log: Math.log10 }[f[1]](a); }
    return num();
  };
  const pow = () => { const b = prim(); if (peek() === "^") { i++; return Math.pow(b, pow()); } return b; };
  const mul = () => { let v = pow(); while (peek() === "*" || peek() === "/" || peek() === "(") { const o = peek() === "(" ? "*" : s[i++]; const r = pow(); v = o === "*" ? v * r : v / r; } return v; };
  const add = () => { let v = mul(); while (peek() === "+" || peek() === "-") { const o = s[i++]; const r = mul(); v = o === "+" ? v + r : v - r; } return v; };
  try { const v = add(); return i === s.length && Number.isFinite(v) ? v : null; } catch { return null; }
}
function calcCheck(text) {
  const lines = String(text || "").split("\n"); lines.pop();      // the last line may still be arriving
  const out = { n: 0, bad: [] }, seen = new Set();
  for (const line of lines) {
    const clean = line.replace(/\\\(|\\\)|\\\[|\\\]|\$/g, " ").replace(/\*\*/g, "");
    for (const m of clean.matchAll(/([0-9.(\\√π][0-9.+\-−–×÷*/^()\s{}\\a-z²³√π·,]*?[0-9)}²³])\s*=\s*([−–-]?\d[\d,]*\.?\d*)(?:\s*[×x*]\s*10\^?\{?([−–-]?\d+)\}?)?/g)) {
      const expr = m[1].trim(); if (!/[+\-−–×÷*/^√]|\\(times|div|frac|sqrt)|sqrt|sin|cos|tan/.test(expr.replace(/^[−–-]/, "")) || seen.has(expr)) continue;
      if (/\d\s*-\s*\d+\s*-\s*\d{2,}/.test(expr) && !/[×÷*/^]/.test(expr)) continue;   // looks like a date or a range
      const v = calcEval(expr); if (v == null) continue; seen.add(expr);
      const ans = parseFloat(m[2].replace(/,/g, "").replace(/[−–]/, "-")) * (m[3] ? Math.pow(10, +m[3].replace(/[−–]/, "-")) : 1);
      const dp = (m[2].split(".")[1] || "").length, tol = Math.max(Math.abs(v) * 0.006, m[3] ? 0 : 0.5 * Math.pow(10, -dp) + 1e-9);
      out.n++; if (Math.abs(v - ans) > tol && Math.abs(Math.abs(v) - Math.abs(ans)) > tol) out.bad.push({ expr, said: m[2] + (m[3] ? " × 10^" + m[3] : ""), got: +v.toPrecision(5) });
    }
  }
  return out;
}
function calcNote(text) {
  const c = calcCheck(text); if (!c.n) return "";
  return c.bad.length ? `<div class="calcnote bad">⚠ Calculation check: ${c.bad.slice(0, 3).map((b) => `<b>${esc(b.expr)}</b> works out to <b>${b.got}</b>, not ${esc(b.said)}`).join("; ")}. Check this step before you trust the answer.</div>`
    : `<div class="calcnote">✓ ${c.n} calculation${c.n > 1 ? "s" : ""} checked by the app</div>`;
}

// ================= Install on a phone or computer (works like an app) =================
if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) navigator.serviceWorker.register("/sw.js").catch(() => {});
let installEvt = null;
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvt = e; $("accInstall").hidden = false; });
$("accInstall").addEventListener("click", async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice.catch(() => {}); installEvt = null; $("accInstall").hidden = true; });
if (/iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone && !local.get("iosTip", false)) setTimeout(() => { if (document.body.classList.contains("locked")) return; toast("Tip: tap Share, then Add to Home Screen, to use Study mate AI like an app."); local.set("iosTip", true); }, 9000);

// ================= Owner only: test the marking against official mark schemes =================
// For a few real past-paper questions it marks (1) the official mark-scheme answer, which should get full marks,
// (2) a blank answer, which should get 0, and (3) the official answer again, to see if the marking is consistent.
async function markOnly(q, answer) {
  const a = await ppOfficial(q);
  const d = await getJSON({ system: system(EXAMINER), schema: MARK_SCHEMA, effort: "medium", prompt:
    `Mark this answer to a real past-paper question (${q.label}, ${q.marks} marks).\n\nQuestion (text read from the paper, symbols may be imperfect):\n${q.text}\n\nOfficial mark scheme extract:\n${a.ms || "(not available)"}\n\nStudent's answer:\n${answer}\n\n${MARK_RULES}` });
  const dc = await checkMark({ question: q.text, markScheme: a.ms, answer, marks: q.marks, got: Math.min(d.awarded, q.marks), first: d.points.map((p) => (p.got ? "✓ " : "✗ ") + p.point).join("\n") });
  return dc.got;
}
$("accTest").addEventListener("click", async () => {
  const box = $("accTestOut"); box.innerHTML = `<div class="box" style="margin:0"><p>This marks 4 real ${esc(ctx().label)} questions 3 times each: the official answer (should get full marks), a blank answer (should get 0), and the official answer again (should get the same mark). Each mark includes the double check students get, so it uses about 24 to 36 of today's AI requests.</p><div class="row"><button type="button" class="small" id="mtGo">Run the test</button><button type="button" class="ghost small" id="mtNo">Cancel</button></div><div id="mtRes"></div></div>`;
  $("mtNo").addEventListener("click", () => (box.innerHTML = ""));
  $("mtGo").addEventListener("click", async () => {
    const res = $("mtRes"); busy($("mtGo"), true, "Testing…");
    try {
      const r = await fetch("/api/pp/practice", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: ctx().code, prefer: prefVersion(), m: allPattern(), kind: "written", n: 10, seen: [] }) });
      const j = await r.json(); if (!r.ok) throw new Error(j.error);
      const qs = []; for (const q of j.questions) { if (qs.length >= 4) break; try { const a = await ppOfficial(q); if (a.ms && a.ms.length > 80) { q.msText = a.ms; qs.push(q); } } catch {} }
      if (!qs.length) throw new Error("Couldn't find written questions with a mark scheme for this subject.");
      const rows = []; let ok = 0, n = 0;
      for (const q of qs) {
        res.innerHTML = `<p class="muted"><span class="spin"></span>Marking ${esc(q.label)}…</p>` + table(rows);
        const model = `(The official answer, written as a student would)\n${q.msText.slice(0, 3000)}`;
        const full = await markOnly(q, model).catch(() => null), blank = await markOnly(q, "I don't know.").catch(() => null), again = await markOnly(q, model).catch(() => null);
        const checks = [full === q.marks, blank === 0, full != null && full === again]; ok += checks.filter(Boolean).length; n += 3;
        rows.push({ q, full, blank, again, checks });
      }
      res.innerHTML = `<p><b>${ok} of ${n} checks passed (${Math.round((ok / n) * 100)}%).</b> ${ok === n ? "The marking agreed with the official mark schemes every time." : "Where it didn't, look at the question: the mark scheme extract may have been read badly, or the model was too harsh or too generous."}</p>` + table(rows) +
        `<p class="muted">This is a quick check with known answers, not a full study. Run it again another day or on another subject for a bigger picture.</p>`;
      local.set("markTest", { d: Date.now(), ok, n, subject: ctx().label });
    } catch (e) { res.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
    busy($("mtGo"), false);
  });
  function table(rows) { const c = (v, good) => `<td class="${good ? "" : "err"}">${v ?? "error"}</td>`; return rows.length ? `<table class="sctable"><tr><th>Question</th><th>Official answer</th><th>Blank</th><th>Again</th></tr>${rows.map((r) => `<tr><td>${esc(r.q.label)}</td>${c(`${r.full}/${r.q.marks}`, r.checks[0])}${c(`${r.blank}/${r.q.marks}`, r.checks[1])}${c(`${r.again}/${r.q.marks}`, r.checks[2])}</tr>`).join("")}</table>` : ""; }
});

// ================= Exam timetable (all subjects) and grade calculator =================
const TIMETABLE_URL = () => /Pearson/.test(ctx().board) ? "https://qualifications.pearson.com/en/support/support-topics/exams/exam-timetables.html" : "https://www.cambridgeinternational.org/timetables";
function renderTimetable() {
  $("ttOfficial").href = TIMETABLE_URL();
  const list = saved.exams.filter((x) => new Date(x.date + "T23:59") >= Date.now() - 2 * DAY).sort((a, b) => (a.date + (a.sess || "AM")).localeCompare(b.date + (b.sess || "AM")));
  $("ttIcs").hidden = !list.length;
  if (!list.length) { $("ttList").innerHTML = '<p class="muted">Add your exams above and they appear here, in date order, with any clashes marked.</p>'; return; }
  const wk = (d) => { const x = new Date(d + "T12:00"); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }, groups = {};
  for (const x of list) (groups[wk(x.date).toISOString().slice(0, 10)] ||= []).push(x);
  const clash = (x) => list.filter((y) => y.date === x.date && (y.sess || "AM") === (x.sess || "AM")).length > 1, sameDay = (x) => list.filter((y) => y.date === x.date).length;
  $("ttList").innerHTML = Object.entries(groups).map(([w, xs]) => `<div class="ttweek"><h4>Week of ${new Date(w + "T12:00").toLocaleDateString(undefined, { day: "numeric", month: "long" })}</h4>${xs.map((x, i) => {
    const prev = list[list.indexOf(x) - 1], gap = prev ? Math.round((new Date(x.date) - new Date(prev.date)) / DAY) : null;
    return `<div class="ttrow ${clash(x) ? "clash" : ""}"><span>${new Date(x.date + "T12:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })} · ${x.sess === "PM" ? "Afternoon" : "Morning"}</span><span><b>${esc(x.label)}</b> <span class="muted">${esc(x.paper)}</span>${clash(x) ? " <b>· Clash: ask your exams officer</b>" : sameDay(x) > 1 ? ' <span class="muted">· two exams this day</span>' : ""}</span><span class="muted">${gap != null && gap > 0 ? gap + " day" + (gap > 1 ? "s" : "") + " after the last" : ""}</span></div>`; }).join("")}</div>`).join("");
}
$("ttIcs").addEventListener("click", () => {
  const pad = (d) => d.replace(/-/g, ""), now = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const ev = saved.exams.map((x) => { const t = x.sess === "PM" ? ["T130000", "T160000"] : ["T090000", "T120000"];
    return `BEGIN:VEVENT\r\nUID:${x.id}@studymate\r\nDTSTAMP:${now}\r\nDTSTART:${pad(x.date)}${t[0]}\r\nDTEND:${pad(x.date)}${t[1]}\r\nSUMMARY:${(x.label + " " + x.paper).replace(/[,;\\]/g, " ")}\r\nDESCRIPTION:Check the exact start time on your statement of entry.\r\nBEGIN:VALARM\r\nTRIGGER:-P1D\r\nACTION:DISPLAY\r\nDESCRIPTION:Exam tomorrow\r\nEND:VALARM\r\nEND:VEVENT`; }).join("\r\n");
  const blob = new Blob([`BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Study mate AI//Exams//EN\r\n${ev}\r\nEND:VCALENDAR\r\n`], { type: "text/calendar" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "my-exams.ics"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast("Calendar file downloaded. Open it to add your exams, with a reminder the day before. Morning and afternoon times are approximate.");
});
const gradeScale = () => /International GCSE/.test(ctx().level) ? ["9", "8", "7", "6", "5", "4"] : asOnly() ? ["A", "B", "C", "D", "E"] : ["A*", "A", "B", "C", "D", "E"];
function renderGradeCalc() {
  const k = ctx().key, ps = papers().length ? papers() : [{ p: "Whole exam", marks: 100 }], st = local.get("gc:" + k, { marks: {}, max: {}, bounds: {} });
  $("gcLink").href = BOUNDARY_URL();
  const lastMock = (p) => saved.progress.filter((r) => r.k === k && r.t === "MOCK: " + p.p).sort((a, b) => b.d - a.d)[0];
  $("gcPapers").innerHTML = `<div class="gcrow muted"><span>Paper</span><span>Your mark</span><span>Out of</span></div>` + ps.map((p, i) => { const m = st.marks[i] ?? lastMock(p)?.s ?? "";
    return `<div class="gcrow"><span>${esc(p.p)}</span><input type="number" min="0" data-gm="${i}" value="${esc(String(m))}"><input type="number" min="1" data-gx="${i}" value="${esc(String(st.max[i] ?? p.marks ?? ""))}"></div>`; }).join("");
  const tot = ps.reduce((a, p, i) => a + (+(st.max[i] ?? p.marks) || 0), 0);
  $("gcBounds").innerHTML = `<p class="muted" style="margin:12px 0 0">Lowest total mark for each grade (out of ${tot}). In the boundary table, use the row for your option or paper combination.</p><div class="gcb">${gradeScale().map((g) => `<label>${g}<input type="number" min="0" data-gb="${g}" value="${esc(String(st.bounds[g] ?? ""))}"></label>`).join("")}</div>`;
  gcCalc();
}
function gcCalc() {
  const k = ctx().key, ps = papers().length ? papers() : [{ p: "Whole exam", marks: 100 }], st = { marks: {}, max: {}, bounds: {} };
  $("gcPapers").querySelectorAll("[data-gm]").forEach((i) => { if (i.value !== "") st.marks[i.dataset.gm] = +i.value; });
  $("gcPapers").querySelectorAll("[data-gx]").forEach((i) => { if (i.value !== "") st.max[i.dataset.gx] = +i.value; });
  $("gcBounds").querySelectorAll("[data-gb]").forEach((i) => { if (i.value !== "") st.bounds[i.dataset.gb] = +i.value; });
  local.set("gc:" + k, st);
  const done = Object.keys(st.marks).length, total = Object.values(st.marks).reduce((a, b) => a + b, 0), max = ps.reduce((a, p, i) => a + (st.max[i] || 0), 0);
  const sc = gradeScale().filter((g) => st.bounds[g] != null);
  if (!done) { $("gcOut").innerHTML = ""; return; }
  let html = `<p style="margin-top:12px"><b class="score serif">${total}/${max}</b> <span class="muted">(${Math.round((total / Math.max(1, max)) * 100)}%${done < ps.length ? `, ${done} of ${ps.length} papers filled in` : ""})</span></p>`;
  if (sc.length) {
    const got = sc.find((g) => total >= st.bounds[g]), idx = got ? sc.indexOf(got) : sc.length, next = idx > 0 ? sc[idx - 1] : null;
    html += `<div class="verdict ${got === sc[0] ? "good" : ""}">${got ? `That's grade <b>${got}</b> with these boundaries.` : `That's below ${sc.at(-1)} with these boundaries.`}${next ? ` You need <b>${st.bounds[next] - total}</b> more mark${st.bounds[next] - total > 1 ? "s" : ""} for ${next}.` : ""}</div>`;
    if (/Pearson/.test(ctx().board) && !/International GCSE/.test(ctx().level)) html += `<p class="muted">Pearson A Level grades are worked out from UMS points across units, so treat this raw-mark result as a guide.</p>`;
  } else html += '<p class="muted">Add the grade boundaries to see your grade.</p>';
  $("gcOut").innerHTML = html + '<p class="muted">An estimate from the numbers you typed, not an official result.</p>';
}
$("gcBox").addEventListener("input", (e) => { if (e.target.matches("input")) gcCalc(); });

// ================= Owner: link from Settings to the Users page =================
function renderLimits() { $("limBox").hidden = !document.body.classList.contains("owner"); }
$("limOpen").addEventListener("click", () => { dlg.close(); show("users"); });

// ================= Owner: Users page =================
// Everything here is also checked on the server: only the owner gets any of it. Shows usage and progress, never chats or answers.
let usersData = null;
const ago = (t) => { if (!t) return "never"; const m = Math.round((Date.now() - t) / 60000); return m < 2 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " days ago"; };
const dstr = (t) => (t ? new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "–");
async function renderUsers() {
  const r = await fetch("/api/users"), j = await r.json().catch(() => ({}));
  if (j.locked) return showUsersLock();
  $("usLock").hidden = true; $("usMain").hidden = false;
  if (!r.ok) { $("usList").innerHTML = `<p class="err">${esc(j.error || "Only the owner and admins can see this page.")}</p>`; return; }
  usersData = j; const own = j.role === "owner";
  $("usOwnerBar").hidden = !own; $("usLogBox").hidden = !own;
  $("usDef").disabled = $("usDefSave").disabled = !own; if (!own) { $("usInv").disabled = $("usInvSave").disabled = true; }
  $("usLog").innerHTML = (j.log || []).length ? j.log.map((x) => `<div class="trow"><span><b>@${esc(x.by)}</b> ${esc(x.action)} ${esc(x.target)}</span><span class="muted">${ago(x.d)}</span></div>`).join("") : '<p class="muted">Nothing yet.</p>';
  $("usGenBox").hidden = !own; $("usGenAll").checked = usersData.gen.all; $("usGenCap").value = usersData.gen.cap; $("usGenEach").value = usersData.gen.each;
  $("usGenNote").textContent = usersData.online ? `${usersData.gen.used} used today by the whole app. Only you see this number: each person sees just their own messages left. These come out of the same daily AI requests as the study tools, so a low number keeps more for studying.` : "The daily share applies on the website. The app on this computer has no limit.";
  $("usDef").value = usersData.def; $("usInv").value = usersData.invite; $("usInv").disabled = $("usInvSave").disabled = usersData.inviteFixed;
  $("usInvNote").textContent = usersData.inviteFixed ? "Set as INVITE_CODE in Render's settings, so change it there." : "Leave it empty to stop new sign-ups.";
  if (usersData.role === "admin") { $("usDefNote").textContent = "Only the owner can change the default."; $("usInvNote").textContent = "Only the owner can change the invite code."; }
  else $("usDefNote").textContent = !usersData.online ? "Limits apply on the website. The app on this computer has no limit." : usersData.env && !usersData.saved ? `Using ${usersData.env} from DAILY_LIMIT in Render until you save a number here. After that, this number is used.` : "Counts reset at midnight UTC.";
  const today = usersData.users.reduce((a, u) => a + u.used, 0);
  $("usStats").innerHTML = `<div><b>${usersData.users.length}</b>students</div><div><b>${usersData.users.filter((u) => u.seen && Date.now() - u.seen < 7 * DAY).length}</b>active this week</div><div><b>${today}</b>AI requests today</div><div><b>${usersData.users.filter((u) => u.paused).length}</b>paused</div>`;
  drawUsers(); $("usAiNote").hidden = true; $("usPaidBox").hidden = !own; if (own) { aiLeft(); paidBox(); }
}
// The paid backup AI: today's spending, its daily limit and its switch.
const usd = (v) => "$" + v.toFixed(2);
function drawPaid(j) {
  if (!Number.isFinite(j.spent)) { $("usPaidNow").textContent = j.error || "Couldn't load this just now."; $("usPaidNote").textContent = ""; return; }
  $("usPaidOn").checked = j.on; $("usPaidCap").value = j.cap.toFixed(2);
  const at = new Date(); at.setUTCHours(24, 0, 0, 0); const hm = at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  $("usPaidNow").innerHTML = `<b>${j.spent > 0 && j.spent < 0.01 ? "Less than $0.01" : usd(j.spent)}</b> of ${usd(j.cap)} spent today${j.credit != null ? `<br><b>${j.credit < 0 ? "-" + usd(-j.credit) : usd(j.credit)}</b> OpenRouter credit left` : ""}`;
  $("usPaidNote").textContent = { ready: `Ready. At the limit, the app goes back to the usual AI until ${hm} your time.`, off: "Off. Only the usual AI is used.", nokey: "There's no OpenRouter key yet, so it can't be used.",
    limit: `Today's limit is reached. The app uses the usual AI until ${hm} your time.`, unknown: "Couldn't check your credit with OpenRouter, so the paid backup isn't used until that works.",
    nocredit: "Not enough OpenRouter credit, so only the usual AI is used." }[j.state] + (j.state === "off" || j.state === "nokey" ? "" : ` It always leaves ${usd(j.keep)} of credit, because the usual AI stops too if the credit goes below $0.`);
}
async function paidBox() { $("usPaidNow").textContent = "Checking…"; drawPaid(await fetch("/api/users/paid").then((r) => r.json()).catch(() => ({}))); }
$("usPaidSave").addEventListener("click", async () => { const r = await post("/api/users/paid", { on: $("usPaidOn").checked, cap: $("usPaidCap").value }); if (Number.isFinite(r.spent)) { drawPaid(r); toast(r.on ? `Saved. The paid backup can spend up to ${usd(r.cap)} a day.` : "Saved. The paid backup is off."); } else toast(r.error || "Couldn't save."); });
// The exact number left today, from OpenRouter. It's asked for separately so a slow answer doesn't hold up the page.
async function aiLeft() {
  $("usAiLeft")?.remove();
  const box = document.createElement("div"), note = $("usAiNote"); note.hidden = true; box.id = "usAiLeft"; box.innerHTML = '<b>…</b>AI requests left today'; $("usStats").append(box);
  const j = await fetch("/api/users/ai").then((r) => r.json()).catch(() => ({ error: "Couldn't get the number from OpenRouter just now." }));
  if (!box.isConnected) return;   // the page was drawn again meanwhile
  if (j.none) return box.remove();
  const ok = Number.isFinite(j.left), at = new Date(); at.setUTCHours(24, 0, 0, 0);
  box.firstChild.textContent = ok ? `${j.left} of ${j.limit}` : "–";
  const hm = (t) => t.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  note.textContent = ok ? `The number left is OpenRouter's own count for the whole app, checked at ${hm(new Date())}. It renews every day at ${hm(at)} your time. Only you see it. ` : (j.error || "Couldn't get the number from OpenRouter just now.") + " ";
  const again = document.createElement("button"); again.type = "button"; again.className = "linkbtn"; again.textContent = "Check again"; again.addEventListener("click", aiLeft); note.append(again);
  note.hidden = false;
}
const endsLabel = (u) => (u.lenDays ? `<span class="muted">${u.lenDays} days after first sign-in</span>` : !u.ends ? '<span class="muted">No end</span>' : u.ended ? '<span class="pill">Ended</span>' : `${Math.ceil((u.ends - Date.now()) / DAY)} days left`);
function drawUsers() {
  const q = $("usQ").value.trim().toLowerCase(), list = usersData.users.filter((u) => !q || (u.name + " " + u.user).toLowerCase().includes(q)).sort((a, b) => (b.seen || 0) - (a.seen || 0));
  $("usList").innerHTML = list.length ? `<table class="sctable ustable"><tr><th>Student</th><th>Joined</th><th>Ends</th><th>Last active</th><th>AI today</th><th></th></tr>${list.map((u) => `<tr class="${u.paused ? "paused" : ""}">
    <td><b>${esc(u.name)}</b>${u.owner ? ' <span class="pill gold">Owner</span>' : u.role === "admin" ? ' <span class="pill gold">Admin</span>' : ""}${u.paused ? ' <span class="pill">Paused</span>' : ""}${(u.owed || []).map((w) => ` <span class="pill gold">🎁 Earned ${esc(w.label)}</span>`).join("")}<div class="muted">@${esc(u.user)}${u.plan ? " · " + esc(planLabel(u.plan)) : ""}</div></td><td>${dstr(u.joined)}</td><td>${endsLabel(u)}</td><td>${ago(u.seen)}</td>
    <td>${u.used} of ${u.limit}${u.own != null ? ' <span class="muted">(own)</span>' : ""}</td><td><button type="button" class="ghost small" data-us="${esc(u.id)}">Open</button></td></tr>`).join("")}</table>` : '<p class="muted">No students match.</p>';
}
async function openUser(id) {
  const box = $("usOne"); box.hidden = false; box.innerHTML = '<p class="muted"><span class="spin"></span>Loading…</p>'; box.scrollIntoView({ behavior: "smooth", block: "start" });
  const r = await fetch("/api/users/one?id=" + encodeURIComponent(id)); const u = await r.json(); if (!r.ok) { box.innerHTML = `<p class="err">${esc(u.error)}</p>`; return; }
  const days = Array.from({ length: 30 }, (_, i) => new Date(Date.now() - (29 - i) * DAY).toISOString().slice(0, 10));
  const maxA = Math.max(1, ...days.map((d) => u.activity[d] || 0)), maxU = Math.max(1, ...days.map((d) => u.usage[d] || 0));
  const bars = (src, max, label) => `<div class="usbars" aria-label="${label}">${days.map((d) => `<i style="height:${Math.round(((src[d] || 0) / max) * 100)}%" title="${new Date(d + "T12:00").toLocaleDateString(undefined, { day: "numeric", month: "short" })}: ${src[d] || 0}"></i>`).join("")}</div>`;
  const kl = (k) => (typeof keyLabel === "function" ? keyLabel(k) : k);
  box.innerHTML = `<div class="cardhead"><div><h3 class="serif" style="margin:0">${esc(u.name)} <span class="muted">@${esc(u.user)}</span></h3><p class="muted" style="margin:4px 0 0">Joined ${dstr(u.joined)} · last active ${ago(u.seen)} · signed in on ${u.sessions} device${u.sessions === 1 ? "" : "s"} · recovery code ${u.hasCode ? "saved" : "not set"}${u.paused ? " · <b>paused</b>" : ""}</p></div><button type="button" class="iconbtn" id="usClose" aria-label="Close">✕</button></div>
    <div class="kpis"><div><b class="big">${u.answers}</b><span>questions answered</span></div><div><b class="big">${u.accuracy ?? "–"}${u.accuracy != null ? "%" : ""}</b><span>accuracy</span></div><div><b class="big">${u.week}</b><span>answered this week</span></div><div><b class="big">${u.mistakesOpen}</b><span>mistakes to fix (${u.mistakesFixed} fixed)</span></div></div>
    <div class="grid2"><div><h4>Study activity, last 30 days</h4>${bars(u.activity, maxA, "Study activity")}</div><div><h4>AI requests, last 30 days</h4>${bars(u.usage, maxU, "AI requests")}<p class="muted">Today: ${u.used} of ${u.limit}</p></div></div>
    <div class="grid2"><div><h4>Subjects</h4>${u.subjects.length ? u.subjects.map((x) => `<div class="trow"><span>${esc(kl(x.k))}</span><div class="bar"><i style="width:${x.pct || 0}%"></i></div><b>${x.pct ?? "–"}%</b></div><div class="muted small">${x.n} answers · last ${ago(x.last)}</div>`).join("") : '<p class="muted">Nothing yet.</p>'}</div>
      <div><h4>Weakest topics</h4>${u.weak.length ? u.weak.map((t) => `<div class="trow"><span>${esc(t.t)} <span class="muted small">${esc(kl(t.k))}</span></span><b>${t.pct}%</b></div>`).join("") : '<p class="muted">Not enough answers yet.</p>'}</div></div>
    <h4>Streak</h4><p>${u.streak.streak} day${u.streak.streak === 1 ? "" : "s"} now, best ${u.streak.best}. ${u.streak.today >= u.streak.goal ? "Today counts." : `${u.streak.today} of ${u.streak.goal} questions today.`} <span class="muted small">Counted from work the server handled, not from the student's device.</span></p>
    ${u.streak.steps.filter((s) => s.got).map((s) => { const w = u.owed.find((x) => x.id === s.id), when = dstr(Date.parse(s.got + "T12:00")); return `<div class="row" style="align-items:center;margin-bottom:8px"><span>${s.free ? "🎁" : "🏅"} Reached ${s.n} days on ${when}: ${esc(s.label)}${s.given ? ", added" : ""}</span>${w ? `<button type="button" class="small" data-act="reward" data-reward="${w.id}" data-days="${w.days}">Add the ${w.days} free days</button>` : ""}</div>`; }).join("")}
    <h4>Exam plan</h4>${u.examPlan ? `<p>${u.examPlan.done} of ${u.examPlan.total} tasks done (${u.examPlan.dueDone} of the ${u.examPlan.due} due by today) · mocks ${u.examPlan.mocksDone} of ${u.examPlan.mocks} · ${esc((SERIES.find((x) => x[0] === u.examPlan.series) || [, u.examPlan.series])[1])}</p>${u.examPlan.exams.length ? `<p class="muted small">${u.examPlan.exams.map((x) => `${esc(kl(x.k))}: ${esc(x.paper)} on ${esc(x.date)}`).join(" · ")}</p>` : ""}` : '<p class="muted">No exam plan made yet.</p>'}
    <h4>Mocks and checked papers</h4>${u.mocks.length ? `<table class="sctable"><tr><th>Paper</th><th>Date</th><th>Score</th><th>Estimated grade</th></tr>${u.mocks.map((m) => `<tr><td>${esc(kl(m.k))}: ${esc(m.t)}</td><td>${dstr(m.d)}</td><td>${m.s}/${m.m} (${Math.round((m.s / Math.max(1, m.m)) * 100)}%)</td><td>${esc(m.g || "–")}</td></tr>`).join("")}</table>` : '<p class="muted">None yet.</p>'}
    <h4>Manage</h4>
    <div><b>Study plan:</b> ${esc(planLabel(u.plan))}</div><div id="usPlan" style="margin:6px 0 12px"></div>
    <div class="row"><label style="width:200px">Daily AI limit<input type="number" min="0" max="2000" id="usLim" value="${u.own ?? ""}" placeholder="Default (${usersData.def})"></label><button type="button" class="small" data-act="limit">Save limit</button></div>
    ${u.role === "admin" || u.owner ? "" : `<div class="row" style="margin-top:10px"><span><b>Account:</b> ${u.started ? "started " + dstr(u.started) : "not signed in yet"} · ${u.lenDays ? `ends ${u.lenDays} days after first sign-in` : u.ends ? (u.ended ? "ended " : "ends ") + dstr(u.ends) + (u.ended ? " (they can't sign in or use the AI; progress is kept)" : ` (${Math.ceil((u.ends - Date.now()) / DAY)} days left)`) : "no end date"}</span>
      <button type="button" class="small" data-act="extend" data-days="30">Add 30 days</button><button type="button" class="ghost small" data-act="extend" data-days="ask">Add days…</button>${u.ends || u.lenDays ? '<button type="button" class="ghost small" data-act="extend" data-days="0">Remove end date</button>' : ""}</div>`}
    <div class="row" style="margin-top:10px"><label style="width:200px">New password<input type="password" id="usPw" autocomplete="new-password" placeholder="At least 8 characters"></label><button type="button" class="ghost small" data-act="password">Reset password</button></div>
    ${usersData.role === "owner" && u.id !== usersData.me && !u.owner ? `<div class="row" style="margin-top:10px"><span><b>Role:</b> ${u.role === "admin" ? "Admin (can open this page and manage students, without the page password)" : "Student"}</span><button type="button" class="ghost small" data-act="role" data-role="${u.role === "admin" ? "student" : "admin"}">${u.role === "admin" ? "Remove admin" : "Make admin"}</button></div>` : ""}
    ${u.id === usersData.me || u.owner || (usersData.role === "admin" && u.role === "admin") ? `<p class="muted">${u.id === usersData.me ? "This is your own account, so it can't be paused, signed out or deleted from here." : "Only the owner can manage this account."}</p>` : `<div class="row" style="margin-top:10px">
      <button type="button" class="ghost small" data-act="${u.paused ? "resume" : "pause"}">${u.paused ? "Resume access" : "Pause access"}</button>
      <button type="button" class="ghost small" data-act="signout">Sign out everywhere</button>
      <button type="button" class="ghost small danger" data-act="delete">Delete account…</button></div>`}
    <div class="err" id="usErr"></div><p class="muted small">Chats, written answers and photos stay private and aren't shown here.</p>`;
  $("usClose").addEventListener("click", () => (box.hidden = true));
  if (u.id === usersData.me) $("usPlan").innerHTML = '<p class="muted small">You always see everything.</p>';
  else planEditor($("usPlan"), u.plan, async (plan) => { const r = await post("/api/users/action", { id: u.id, action: "plan", plan }); if (r.ok) { toast(plan ? "Plan saved. It applies next time they open the app." : "Plan removed: they see everything."); openUser(u.id); renderUsers(); } else $("usErr").textContent = r.error || "Couldn't save."; }, "Save plan");
  box.querySelectorAll("[data-act]").forEach((b) => b.addEventListener("click", async () => {
    const act = b.dataset.act, body = { id: u.id, action: act, role: b.dataset.role, reward: b.dataset.reward };
    if (act === "role" && b.dataset.role === "admin" && !confirm(`Make ${u.name} an admin? They'll be able to open this page without the page password and manage students (not you or other admins).`)) return;
    if (act === "limit") body.value = $("usLim").value;
    if (act === "extend") { body.days = b.dataset.days === "ask" ? prompt("How many days to add?", "30") : b.dataset.days; if (body.days == null || body.days === "") return; }
    if (act === "password") { body.password = $("usPw").value; if (body.password.length < 8) { $("usErr").textContent = "Use at least 8 characters."; return; } }
    if (act === "delete") { body.confirm = prompt(`This deletes ${u.name}'s account (@${u.user}). They won't be able to sign in. Type DELETE to confirm.`) || ""; if (!body.confirm) return; }
    if (act === "pause" && !confirm(`Pause ${u.name}? They're signed out and can't sign in until you resume them.`)) return;
    const r = await post("/api/users/action", body);
    if (!r.ok) { $("usErr").textContent = r.error || "Couldn't do that."; return; }
    toast({ role: b.dataset.role === "admin" ? "They're an admin now." : "Admin removed. It applies straight away.", limit: "Limit saved.", reward: `Added ${b.dataset.days} free days.`, password: "Password reset. Tell the student: they'll choose their own when they sign in.", extend: body.days === "0" ? "End date removed." : `Added ${body.days} days. Access works straight away.`, pause: "Access paused.", resume: "Access resumed.", signout: "Signed out on every device.", delete: "Account deleted." }[act]);
    await renderUsers(); if (act === "delete") $("usOne").hidden = true; else openUser(u.id);
  }));
}
$("usList").addEventListener("click", (e) => { const b = e.target.closest("[data-us]"); if (b) openUser(b.dataset.us); });
$("usQ").addEventListener("input", () => usersData && drawUsers());
$("usDefSave").addEventListener("click", async () => { const r = await post("/api/limits", { def: $("usDef").value }); if (r.students) { toast("Default limit saved."); renderUsers(); } else toast(r.error || "Couldn't save."); });
$("usInvSave").addEventListener("click", async () => { const r = await post("/api/invite", { invite: $("usInv").value.trim() }); if (r.ok) { toast("Invite code saved."); renderUsers(); } else toast(r.error || "Couldn't save."); });
$("usInvPlan").addEventListener("click", () => {
  const box = $("usInvPlanBox"); if (!box.hidden) { box.hidden = true; return; } box.hidden = false;
  planEditor(box, null, async (plan) => {
    const c = $("usInv").value.trim(); if (!c) return toast("Set an invite code first.");
    if (!plan) return toast("Pick at least one board and level.");
    const r = await post("/api/users/planlink", { plan }); if (!r.token) return toast(r.error || "Couldn't make the link.");
    const link = location.origin + "/?invite=" + encodeURIComponent(c) + "&plan=" + r.token;
    navigator.clipboard?.writeText(link).then(() => toast(`Invite link for ${planLabel(plan)} copied.`), () => toast("Invite link: " + link));
  }, "Copy invite link with this plan");
});
$("usInvCopy").addEventListener("click", () => { const c = $("usInv").value.trim(); if (!c) return toast("Set an invite code first."); const link = location.origin + "/?invite=" + encodeURIComponent(c); navigator.clipboard?.writeText(link).then(() => toast("Invite link copied. Send it only to students you trust."), () => toast("Invite link: " + link)); });
let nuPlan = null;
$("nuDate").addEventListener("input", () => (document.querySelector('input[name=nuEnd][value=date]').checked = true));
$("nuDays").addEventListener("input", () => (document.querySelector('input[name=nuEnd][value=days]').checked = true));
$("nuPlanBtn").addEventListener("click", () => {
  const box = $("nuPlanBox"); if (!box.hidden) { box.hidden = true; return; } box.hidden = false;
  planEditor(box, nuPlan, (plan) => { nuPlan = plan; box.hidden = true; $("nuPlanBtn").textContent = "Study plan: " + (plan ? planLabel(plan) : "everything"); }, "Use this plan");
});
$("nuGo").addEventListener("click", async () => {
  $("nuErr").textContent = ""; $("nuDone").innerHTML = "";
  const byDate = document.querySelector('input[name=nuEnd]:checked').value === "date", dv = $("nuDate").value;
  if (byDate && !dv) { $("nuErr").textContent = "Pick the end date."; return; }
  const endAt = byDate ? (([y, m, d]) => new Date(y, m - 1, d, 23, 59, 59, 999).getTime())(dv.split("-").map(Number)) : 0;
  const r = await post("/api/users/create", { name: $("nuName").value, user: $("nuUser").value, days: $("nuDays").value, endAt, tz: new Date().getTimezoneOffset(), limit: $("nuLim").value, plan: nuPlan });
  if (!r.ok) { $("nuErr").textContent = r.error || "Couldn't make the account."; return; }
  const link = location.origin + "/";
  $("nuDone").innerHTML = `<div class="box" style="margin:10px 0 0"><p style="margin-top:0"><b>Account made.</b> Send these to the student. The password is shown only now, and they'll choose their own when they first sign in.${r.ends ? ` The account works until <b>${dstr(r.ends)}</b>.` : r.lenDays ? ` The account works for <b>${r.lenDays} days</b>, counted from their first sign-in.` : ""}</p>
    <div class="codebox" id="nuText">Website: ${esc(link)}\nUsername: ${esc(r.user)}\nTemporary password: ${esc(r.password)}</div><div class="row"><button type="button" class="ghost small" id="nuCopy">Copy</button></div></div>`;
  const txt = `Website: ${link}\nUsername: ${r.user}\nTemporary password: ${r.password}`;
  $("nuText").textContent = txt; $("nuText").style.whiteSpace = "pre-line";
  $("nuCopy").addEventListener("click", () => navigator.clipboard?.writeText(txt).then(() => toast("Copied.")));
  $("nuName").value = $("nuUser").value = $("nuLim").value = ""; $("nuDays").value = 30; $("nuDate").value = ""; nuPlan = null; $("nuPlanBtn").textContent = "Study plan: everything";
  renderUsers();
});
// The owner's lock screen: create the page password the first time, unlock it, or reset it with the recovery code.
async function showUsersLock(mode) {
  const st = await (await fetch("/api/users/lock")).json().catch(() => ({}));
  mode ||= st.set ? "unlock" : "set";
  $("usMain").hidden = true; const box = $("usLock"); box.hidden = false;
  const f = (id, label, ac) => `<label>${label}<input type="password" id="${id}" autocomplete="${ac}"></label>`;
  box.innerHTML = `<h3 class="serif" style="margin-top:0">${mode === "unlock" ? "Enter the page password" : mode === "set" ? "Create a page password" : mode === "change" ? "Change the page password" : "Reset the page password"}</h3>
    <p class="muted">${mode === "unlock" ? "This page has its own password, separate from your sign-in. It stays open for 30 minutes on this device." : mode === "set" ? "The Users page gets its own password, so nobody can open it with just your sign-in. Make it different from your account password." : mode === "change" ? "Every device will need the new password." : "Use the recovery code you saved for your account, and choose a page password that's different from your account password. You'll get a new recovery code afterwards."}</p>
    ${mode === "unlock" ? f("lkPw", "Page password", "off") : ""}
    ${mode === "set" ? f("lkAcc", "Your account password", "current-password") : ""}${mode === "change" ? f("lkOld", "Current page password", "off") : ""}
    ${mode === "forgot" ? `<label>Recovery code<input id="lkCode" autocomplete="off" placeholder="XXXX-XXXX-XXXX-XXXX"></label>` : ""}
    ${mode !== "unlock" ? f("lkNew", "New page password (at least 8 characters)", "new-password") : ""}
    <div class="err" id="lkErr"></div>
    <div class="row" style="margin-top:10px"><button type="button" class="gold small" id="lkGo">${mode === "unlock" ? "Open the page" : "Save"}</button>${mode === "unlock" ? '<button type="button" class="linkbtn" id="lkForgot">Forgot it?</button>' : mode !== "set" ? '<button type="button" class="ghost small" id="lkBack">Back</button>' : ""}</div>`;
  box.querySelector("input")?.focus();
  $("lkForgot")?.addEventListener("click", () => showUsersLock("forgot")); $("lkBack")?.addEventListener("click", () => (mode === "change" ? renderUsers() : showUsersLock("unlock")));
  box.onkeydown = (e) => { if (e.key === "Enter") $("lkGo")?.click(); };
  $("lkGo").addEventListener("click", async () => {
    const body = mode === "unlock" ? { op: "unlock", password: $("lkPw").value } : { op: "set", password: $("lkNew").value, account: $("lkAcc")?.value, old: $("lkOld")?.value, code: $("lkCode")?.value };
    const r = await post("/api/users/lock", body); if (!r.ok) { $("lkErr").textContent = r.error || "Couldn't do that."; return; }
    if (r.code) { box.innerHTML = `<h3 class="serif" style="margin-top:0">Page password reset</h3><p>Your recovery code was used up. Here's your new one. Save it somewhere safe: it won't be shown again.</p><div class="codebox">${esc(r.code)}</div><div class="row" style="margin-top:10px"><button type="button" class="gold small" id="lkDone">Continue</button></div>`; $("lkDone").addEventListener("click", renderUsers); return; }
    toast(mode === "unlock" ? "Unlocked for 30 minutes." : "Page password saved."); renderUsers();
  });
}
$("usLockNow").addEventListener("click", async () => { await post("/api/users/lock", { op: "lock" }); $("usOne").hidden = true; showUsersLock("unlock"); });
$("usPwChange").addEventListener("click", () => showUsersLock("change"));
onShow.users = () => { if (!document.body.classList.contains("owner")) return show("home"); renderUsers(); };

// ================= Chats and notes saved to the student's account =================
// Everything is still kept on the device first, so nothing waits for the internet. When the student has said yes, changes are
// also sent to their account, and anything from their other devices comes back. The newest copy of a chat or note wins.
const SYNC_KINDS = ["chats", "notes", "sheet", "night"], KEEP = 50;
let syncChoice = null, syncBusy = false, syncAgain = false, syncTimer = null, syncAt = 0, syncFull = false;
function mineGet(kind, k) {
  if (kind === "chats" || kind === "notes") return local.get(kind + ":" + k, []).filter((x) => x && x.id && (kind === "notes" || Array.isArray(x.msgs)));
  const text = local.get(kind + ":" + k, ""); return text ? [{ id: kind, d: local.get(kind + "At:" + k, 1), text }] : [];
}
function mineSet(kind, k, list) {
  if (kind === "chats" || kind === "notes") return local.set(kind + ":" + k, list);
  local.set(kind + ":" + k, list[0]?.text || ""); local.set(kind + "At:" + k, list[0]?.d || 1);
}
function saveText(kind, text, k = ctx().key) { local.set(kind + ":" + k, text); local.set(kind + "At:" + k, Date.now()); syncSoon(); }
function forgetItem(kind, id, k = ctx().key) { const l = local.get("syncDel:" + k, {}); (l[kind] ||= []).push(id); local.set("syncDel:" + k, l); syncSoon(); }
const syncWait = new Set();
function syncSoon(ms = 1500, k = ctx().key) { if (syncChoice !== "account") return; syncWait.add(k); clearTimeout(syncTimer); syncTimer = setTimeout(async () => { const l = [...syncWait]; syncWait.clear(); for (const x of l) await syncNow(x).catch(() => {}); }, ms); }
// What this device knows is on the account is forgotten when saving is turned off (or was turned off and on somewhere else),
// otherwise the emptied account would look like "everything was deleted".
function forgetSynced() { for (const x of Object.keys(localStorage)) if (x.startsWith(lkey("synced:")) || x.startsWith(lkey("syncDel:"))) localStorage.removeItem(x); }
async function syncNow(k = ctx().key) {
  if (syncChoice !== "account") return; if (syncBusy) { syncWait.add(k); syncAgain = true; return; }
  syncBusy = true;
  try {
    const known = local.get("synced:" + k, {}), del = local.get("syncDel:" + k, {}), put = {}, have = {};
    for (const kind of SYNC_KINDS) { const l = mineGet(kind, k); have[kind] = Object.fromEntries(l.map((x) => [x.id, x.d])); put[kind] = l.filter((x) => known[kind]?.[x.id] !== x.d); }
    const r = await post("/api/mydata", { k, put, have, del }); if (!r.ok) { if (r.off) { syncChoice = "device"; forgetSynced(); renderSyncBox(); } return; }
    if (local.get("syncEpoch", 0) !== r.epoch) { forgetSynced(); local.set("syncEpoch", r.epoch); syncAgain = true; return; }
    const left = local.get("syncDel:" + k, {});
    for (const kind of SYNC_KINDS) {
      const ids = r.ids[kind] || {}, got = new Map((r.items[kind] || []).map((x) => [x.id, x])), out = [], gone = new Set(r.gone[kind] || []);
      left[kind] = (left[kind] || []).filter((id) => !(del[kind] || []).includes(id));
      for (const x of mineGet(kind, k)) {   // read again: the student may have written something while this was on its way
        const s = ids[x.id];
        if (s === undefined) { if (known[kind]?.[x.id] === x.d || (gone.has(x.id) && have[kind][x.id] === x.d)) continue; out.push(x); }   // deleted on another device, or not saved yet
        else if (got.has(x.id) && s > x.d) { out.push(got.get(x.id)); got.delete(x.id); } else { if (s < x.d && have[kind][x.id] === x.d && !r.full) x.d = s; out.push(x); got.delete(x.id); }   // the account's clock counts if this device's is ahead
      }
      for (const [id, x] of got) if (!left[kind].includes(id)) out.push(x);
      mineSet(kind, k, out.sort((a, b) => b.d - a.d).slice(0, kind === "chats" || kind === "notes" ? KEEP : 1));
      known[kind] = ids;
    }
    local.set("synced:" + k, known); local.set("syncDel:" + k, left); syncAt = Date.now();
    if (r.full && !syncFull) toast("Your account's space for chats and notes is full, so the newest ones are only on this device. Delete some old chats to make room.", 9000);
    syncFull = !!r.full;
    if (k === GEN_KEY && genOn()) renderGenList(); if (k === ctx().key) { renderChatCount(); if ($("p-notes").classList.contains("on")) renderNotesList(); if ($("p-sheets").classList.contains("on")) showSheet(); }
  } finally { syncBusy = false; if (syncAgain) { syncAgain = false; syncSoon(200, k); } }
}
// Every subject that has something on this device (used once, when the student turns saving on).
async function syncAll() {
  const keys = new Set([ctx().key, GEN_KEY]);
  for (const x of Object.keys(localStorage)) { const m = x.startsWith(lkey("")) && x.slice(lkey("").length).match(/^(?:chats|notes|sheet|night):(.+)$/); if (m) keys.add(m[1]); }
  for (const k of keys) { while (syncBusy) await new Promise((ok) => setTimeout(ok, 100)); try { await syncNow(k); } catch {} }
}
async function chooseSync(choice) {
  const r = await post("/api/mydata", { choice }); if (!r.ok) { toast(r.error || "Couldn't save your choice. Check your internet."); return false; }
  syncChoice = choice;
  forgetSynced(); local.set("syncEpoch", r.epoch);
  renderSyncBox(); if (choice === "account") syncAll().then(() => toast("Your chats and notes are saved to your account. Sign in on any phone or computer to see them.")); return true;
}
function renderSyncBox() {
  const on = syncChoice === "account";
  $("syncBox").innerHTML = `<h3>Your chats and notes</h3><p class="muted">${on ? "Saved to your account, so they are there when you sign in on another phone or browser." : "Kept only on this device. If you lose it, change browser or clear your history, they are gone."}</p>
    <button type="button" class="ghost small" id="syncBtn">${on ? "Keep on my devices only" : "Save to my account"}</button>`;
  $("syncBtn").addEventListener("click", async () => {
    if (on && $("syncBtn").dataset.sure !== "1") { $("syncBtn").dataset.sure = "1"; $("syncBtn").textContent = "Yes, delete the copies on my account"; toast("This device keeps its own copy. The copies on your account are deleted."); return; }
    busy($("syncBtn"), true); await chooseSync(on ? "device" : "account"); renderSyncBox();
  });
}
async function startSync() {
  let r = null; try { r = await (await fetch("/api/mydata")).json(); } catch {}
  syncChoice = r?.choice || null; renderSyncBox();
  if (syncChoice === "account") syncAll(); else if (r && !syncChoice) $("syncDlg").showModal();   // older versions promised chats stay on the device, so ask before anything is sent
}
$("syncYes").addEventListener("click", async () => { busy($("syncYes"), true, "Saving…"); const ok = await chooseSync("account"); busy($("syncYes"), false); if (ok) $("syncDlg").close(); });
$("syncNo").addEventListener("click", async () => { if (await chooseSync("device")) $("syncDlg").close(); });
document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - syncAt > 60000) syncSoon(100); });
addEventListener("online", () => syncSoon(500));

// ================= Ready-made revision notes =================
// Written once and shipped with the app (public/notes), so opening them uses no AI. map.txt says which pages belong to each
// official topic. In a notes file: "## id | title", "# heading", "- point", "= formula | meaning", "~ graph", "! common mistake", "? exam tip".
const NOTE_FILES = { gp: "igcse-physics", gc: "igcse-chemistry", gb: "igcse-biology", gm: "igcse-maths", cs: "computing", it: "computing", ap: "alevel-physics", ac: "alevel-chemistry", ab: "alevel-biology", am: "alevel-maths", mm: "alevel-maths", ms: "alevel-maths", md: "alevel-maths", ib: "ial-as", ic: "ial-as", im: "ial-as" };
const noteFiles = {}; let noteMap = null;
const getText = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error("Couldn't load the notes. Check your internet and try again."); return r.text(); };
function parseNotes(src) {
  const out = {}; let b = null, part = null;
  for (const l of src.split("\n")) {
    if (l.startsWith("## ")) { const [id, title] = l.slice(3).split(" | "); b = out[id.trim()] = { id: id.trim(), title: title.trim(), parts: [], miss: [], tips: [] }; part = null; continue; }
    if (!b || !l.trim()) continue; const v = l.slice(2).trim();
    if (l[0] === "#") b.parts.push(part = { h: v, items: [] });
    else if (l[0] === "!") b.miss.push(v); else if (l[0] === "?") b.tips.push(v);
    else { if (!part) b.parts.push(part = { h: b.title, items: [] }); part.items.push({ t: l[0], v }); }
  }
  return out;
}
async function loadNoteMap() {
  return (noteMap ||= getText("/notes/map.txt").then((t) => { const m = {}; let cur = null; for (const l of t.split("\n")) { if (l.startsWith("@@ ")) cur = m[l.slice(3).trim()] = {}; else if (cur && l.includes(" = ")) { const i = l.lastIndexOf(" = "); cur[l.slice(0, i)] = l.slice(i + 3).trim().split(","); } } return m; }).catch((e) => { noteMap = null; throw e; }));
}
async function topicNotes(name, key = ctx().key) {
  const ids = (await loadNoteMap())[key]?.[name] || [], out = [];
  for (const id of ids) { const f = NOTE_FILES[id.slice(0, 2)]; const all = await (noteFiles[f] ||= getText(`/notes/${f}.txt`).then(parseNotes).catch((e) => { delete noteFiles[f]; throw e; })); if (all[id]) out.push(all[id]); }
  return out;
}
const eqParts = (v) => { const i = v.lastIndexOf(" | "); return i < 0 ? [v, ""] : [v.slice(0, i), v.slice(i + 3).trim()]; };
const eqHTML = (v) => { const [f, say] = eqParts(v); return `<div class="neq"><div>${tex(f.replace(/^\s*\\\(|\\\)\s*$/g, ""), true)}</div>${say ? `<span class="muted">${mdInline(say)}</span>` : ""}</div>`; };
function blockHTML(b, many) {
  return (many ? `<h2 class="nb">${esc(b.title)}</h2>` : "") + b.parts.map((p) => {
    let o = `<h3>${mdInline(p.h)}</h3>`, ul = false;
    for (const it of p.items) { if (it.t === "-") { if (!ul) { o += "<ul>"; ul = true; } o += `<li>${mdInline(it.v)}</li>`; } else { if (ul) { o += "</ul>"; ul = false; } o += it.t === "=" ? eqHTML(it.v) : drawGraph(it.v); } }
    return o + (ul ? "</ul>" : "");
  }).join("") + b.miss.map((x) => `<div class="nmiss"><b>Common mistake</b> ${mdInline(x)}</div>`).join("") + b.tips.map((x) => `<div class="fixbox"><b>Exam tip</b> ${mdInline(x)}</div>`).join("");
}
// Flashcards straight from the notes: every "Term: meaning" point.
const noteCards = (blocks) => blocks.flatMap((b) => b.parts.flatMap((p) => p.items.filter((i) => i.t === "-").map((i) => i.v.match(/^([A-Z][^:.;]{2,60}): (.{8,})$/)).filter(Boolean).map((m) => [`${b.title}: ${m[1]}`, m[2]])));
// The same, plus the formulas whose description names what they work out.
const ownCards = (blocks) => [...noteCards(blocks), ...blocks.flatMap((b) => b.parts.flatMap((p) => p.items.filter((i) => i.t === "=").map((i) => eqParts(i.v)).filter(([, say]) => /^[A-Za-z][^;:|]{3,70}$/.test(say) && !/^(while|where|when|for|in|if|with|and|or|so|only|because)\b/i.test(say)).map(([f, say]) => [`${b.title}: write the formula (${say})`, f])))];
const lessonDone = (name, mode) => saved.lessons.some((x) => x.k === ctx().key && x.t === name && (!mode || x.m === mode));
function topicTiles(lessons, q) {
  const st = Object.fromEntries((topicStats() || []).map((t) => [t.name, t])), list = (officialTopics() || []).filter((t) => t.name.toLowerCase().includes(q.trim().toLowerCase()));
  if (!list.length) return '<p class="muted">No topics match.</p>';
  return `<div class="rvlist">${list.map((t) => `<div class="file rvrow"><div><b>${esc(t.name)}</b><span class="muted">${esc(topicUnits(t))}${st[t.name]?.pct != null ? ` · your accuracy ${st[t.name].pct}%` : ""}${lessons && lessonDone(t.name) ? ' · <span class="ok">finished ✓</span>' : ""}</span></div><div class="row">${lessons
    ? `<button type="button" class="small gold" data-les="watch" data-t="${esc(t.name)}">▶ Watch</button><button type="button" class="ghost small" data-les="listen" data-t="${esc(t.name)}">🎧 Listen</button>`
    : `<button type="button" class="small" data-rev="${esc(t.name)}">Open notes</button>`}</div></div>`).join("")}</div>`;
}
const noNotes = () => `<div class="tile empty"><b>There are no ready-made notes for ${esc(ctx().subject)} yet.</b><p class="muted">You can still make notes on any topic with the Notes maker. It uses one of your AI requests for the day.</p><button type="button" class="small" data-mknotes>Open Notes maker</button></div>`;
let rvTopic = null;
function renderRev() {
  $("rvTitle").textContent = "Revision notes"; $("rvOne").innerHTML = ""; $("rvAll").hidden = false; rvTopic = null;
  $("rvLead").textContent = `${ctx().label}. Short notes for each topic: key facts, formulas, common mistakes and an exam tip. They don't use your AI requests.`;
  $("rvQ").hidden = !officialTopics(); $("rvList").innerHTML = officialTopics() ? topicTiles(false, $("rvQ").value) : noNotes();
}
async function openRev(name) {
  $("rvAll").hidden = true; rvTopic = name; $("rvOne").innerHTML = '<p class="muted"><span class="spin"></span>Opening…</p>'; $("rvLead").textContent = ctx().label; $("rvTitle").textContent = name.replace(/ \([A-Z]\d\)$/, "");
  try {
    const bl = await topicNotes(name), cards = noteCards(bl); if (rvTopic !== name) return;
    $("rvOne").innerHTML = `<div class="row noprint"><button type="button" class="linkbtn" data-rvback>← All topics</button></div>
      <div class="row noprint rvacts"><button type="button" class="small gold" data-les="watch" data-t="${esc(name)}">▶ Watch</button><button type="button" class="ghost small" data-les="listen" data-t="${esc(name)}">🎧 Listen</button><button type="button" class="ghost small" data-rvprac>Practise this topic</button>${cards.length ? `<button type="button" class="ghost small" data-rvcards>Add ${cards.length} flashcard${cards.length === 1 ? "" : "s"}</button>` : ""}<button type="button" class="ghost small" data-rvprint>Print</button></div>
      <div class="tile md rvnotes">${bl.length ? bl.map((b) => blockHTML(b, bl.length > 1)).join("") : '<p class="muted">These notes are missing. Please report it.</p>'}</div>
      <p class="muted small">Written with AI for this app, following the syllabus topic list. Not published or checked by the exam board. <button type="button" class="linkbtn noprint" data-rvreport>Found a mistake? Report it</button></p><div id="rvRep"></div>`;
    $("rvOne").querySelector("[data-rvprac]").addEventListener("click", () => startSession({ topicMode: "choose", topics: [name], n: 10 }));
    $("rvOne").querySelector("[data-rvprint]").addEventListener("click", () => window.print());
    $("rvOne").querySelector("[data-rvreport]").addEventListener("click", () => reportBox($("rvRep"), { where: "Revision notes", source: name, question: bl.map((b) => b.title).join(", ") }));
    $("rvOne").querySelector("[data-rvcards]")?.addEventListener("click", (e) => { const n = saved.deck.length; cards.forEach(([f, b]) => addCard(f, b)); const added = saved.deck.length - n; toast(added ? `Added ${added} flashcard${added === 1 ? "" : "s"}. Review them in Flashcards.` : "You already have these flashcards."); e.target.disabled = true; });
  } catch (e) { $("rvOne").innerHTML = `<div class="row"><button type="button" class="linkbtn" data-rvback>← All topics</button></div><p class="err">${esc(e.message)}</p>`; }
}
function renderLessons() {
  $("lsLead").textContent = `${ctx().label}. Watch slides with a voice explaining them, or just listen. They don't use your AI requests.`;
  $("lsQ").hidden = !officialTopics(); $("lsList").innerHTML = officialTopics() ? topicTiles(true, $("lsQ").value) : noNotes();
}
$("rvQ").addEventListener("input", renderRev); $("lsQ").addEventListener("input", renderLessons);
for (const id of ["p-rev", "p-lessons"]) $(id).addEventListener("click", (e) => {
  const r = e.target.closest("[data-rev]"), l = e.target.closest("[data-les]");
  if (r) { openRev(r.dataset.rev); document.querySelector(".maincol").scrollTop = 0; } else if (l) openLesson(l.dataset.t, l.dataset.les);
  else if (e.target.closest("[data-rvback]")) renderRev(); else if (e.target.closest("[data-mknotes]")) show("notes");
});
onShow.rev = renderRev; onShow.lessons = renderLessons;

// ================= Lessons: the notes as narrated slides (Watch) or sound only (Listen) =================
// The voice is the phone's or computer's own, so there is nothing to download and no AI is used.
function lessonSlides(name, blocks) {
  const short = name.replace(/ \([A-Z]\d\)$/, ""), S = [{ kind: "cover", top: ctx().label, title: short, items: blocks.length > 1 ? blocks.map((b) => ({ html: esc(b.title) })) : [], say: `${short}. ${blocks.length > 1 ? "In this lesson: " + blocks.map((b) => b.title).join(", ") + "." : ""}` }];
  for (const b of blocks) {
    for (const p of b.parts) {
      let cur = null; const head = p.h === b.title ? b.title : p.h, fresh = (kind) => { S.push(cur = { kind, top: b.title, title: head, items: [], say: S.at(-1).title === head && S.at(-1).top === b.title ? "" : head + "." }); };
      for (const it of p.items) {
        if (it.t === "-") { const long = cur ? cur.items.reduce((a, x) => a + x.len, 0) + it.v.length : 0; if (!cur || cur.kind !== "points" || cur.items.length >= 4 || long > 420) fresh("points"); cur.items.push({ html: mdInline(it.v), say: it.v, len: it.v.length }); }
        else if (it.t === "=") { const [f, m] = eqParts(it.v); if (!cur || cur.kind !== "eq" || cur.items.length >= 3) fresh("eq"); cur.items.push({ html: eqHTML(it.v), say: `${f}. ${m}`, len: 60 }); }
        else { fresh("graph"); let t = ""; try { const g = JSON.parse(it.v); t = `${g.title || "Look at this graph"}. ${g.xlabel ? `${g.ylabel || "The vertical axis"} is plotted against ${g.xlabel}.` : ""}`; } catch {} cur.items.push({ html: drawGraph(it.v), say: t, len: 60 }); }
      }
    }
    if (b.miss.length || b.tips.length) S.push({ kind: "tips", top: b.title, title: "In the exam", say: "", items: [...b.miss.map((x) => ({ html: `<div class="nmiss"><b>Common mistake</b> ${mdInline(x)}</div>`, say: "A common mistake. " + x })), ...b.tips.map((x) => ({ html: `<div class="fixbox"><b>Exam tip</b> ${mdInline(x)}</div>`, say: "Exam tip. " + x }))] });
  }
  S.push({ kind: "end", top: ctx().label, title: "That's the lesson", items: [], say: "That's the end of this lesson. Now try some questions on it." });
  return S;
}
let les = null;   // { name, mode, slides, s: slide, i: item (-1 = title), playing, turn }
const lsRate = () => +local.get("lsRate", 1) || 1;
async function openLesson(name, mode) {
  if (speechSynthesisOK()) speechSynthesis.cancel();
  $("lsSlide").innerHTML = '<p class="muted"><span class="spin"></span>Getting the lesson ready…</p>'; if (!$("lsDlg").open) $("lsDlg").showModal();
  try { const bl = await topicNotes(name); if (!bl.length) throw new Error("There is no lesson for this topic yet.");
    les = { name, mode, key: ctx().key, slides: lessonSlides(name, bl), s: 0, i: -1, playing: true, turn: 0 }; $("lsSpeed").value = String(lsRate()); $("lsCap").checked = local.get("lsCap", true); setLesMode(mode); keepAwake(true); lesPlay(); }
  catch (e) { les = null; $("lsSlide").innerHTML = `<p class="err">${esc(e.message)}</p>`; }
}
const speechSynthesisOK = () => "speechSynthesis" in window;
function setLesMode(m) { les.mode = m; $("lsDlg").classList.toggle("listen", m === "listen"); $("lsMode").textContent = m === "listen" ? "Show slides" : "Sound only"; drawLes(); }
function drawLes() {
  const S = les.slides[les.s], shown = S.kind === "cover" || S.kind === "end" ? S.items.length : les.i + 1;
  $("lsSlide").className = "lsslide " + S.kind;
  $("lsSlide").innerHTML = `<p class="eyebrow">${esc(S.top)}</p><h2 class="serif">${mdInline(S.title)}</h2>${S.items.length ? `<div class="lsitems">${S.items.map((x, n) => `<div class="lsitem ${n < shown ? "" : "wait"} ${n === les.i ? "now" : ""}">${x.html}</div>`).join("")}</div>` : ""}${S.kind === "end" ? '<div class="row lsend"><button type="button" class="gold" id="lsPrac">Practise this topic</button><button type="button" class="ghost" id="lsNotes">Read the notes</button><button type="button" class="ghost" id="lsAgain">Play again</button></div>' : ""}`;
  $("lsPrac")?.addEventListener("click", () => { const n = les.name; $("lsDlg").close(); startSession({ topicMode: "choose", topics: [n], n: 10 }); });
  $("lsNotes")?.addEventListener("click", () => { const n = les.name; $("lsDlg").close(); show("rev"); openRev(n); });
  $("lsAgain")?.addEventListener("click", () => { les.s = 0; les.i = -1; les.playing = true; lesPlay(); });
  $("lsBar").style.width = ((les.s + 1) / les.slides.length) * 100 + "%"; $("lsCount").textContent = `${les.s + 1} / ${les.slides.length}`;
  $("lsPlay").textContent = les.playing ? "⏸ Pause" : "▶ Play"; $("lsPlay").setAttribute("aria-label", les.playing ? "Pause" : "Play");
}
function lesPlay() {
  const L = les; if (!L) return; const turn = ++L.turn, S = L.slides[L.s], x = L.i < 0 ? S : S.items[L.i]; drawLes();
  const said = plainForSpeech(x.say || ""); $("lsCaption").hidden = !$("lsCap").checked || !said; $("lsCaption").textContent = said;
  if (S.kind === "end" && !lessonDone(L.name, L.mode)) { saved.lessons.push({ k: L.key, t: L.name, m: L.mode, d: Date.now() }); persist("lessons"); if ($("p-lessons").classList.contains("on")) renderLessons(); }
  if (!L.playing) return;
  sayAll(said, () => les === L && L.turn === turn && L.playing, () => setTimeout(() => { if (les === L && L.turn === turn && L.playing) lesStep(1, true); }, said ? 350 : 50));
}
function lesStep(dir, auto) {
  const L = les; if (!L) return; const S = L.slides[L.s];
  if (auto && L.i < S.items.length - 1 && S.kind !== "cover") L.i++;
  else { const n = L.s + dir; if (n < 0 || n >= L.slides.length) { if (auto) { L.playing = false; keepAwake(false); drawLes(); } else { L.i = -1; lesStop(); lesPlay(); } return; } L.s = n; L.i = -1; }
  if (!auto) lesStop(); lesPlay();
}
function lesStop() { if (les) les.turn++; if (speechSynthesisOK()) speechSynthesis.cancel(); }
// Says a piece of text in short sentences (browsers cut off long ones). If the device has no voice, it waits about as long as
// reading takes, so the slides and captions still work.
function sayAll(text, alive, done) {
  const parts = speechParts(text), rate = lsRate(); let n = 0;
  const voices = speechSynthesisOK() ? speechSynthesis.getVoices() : [], voice = voices.find((v) => /en-GB/i.test(v.lang)) || voices.find((v) => /^en/i.test(v.lang));
  const next = () => {
    if (!alive()) return; if (n >= parts.length) return done();
    const p = parts[n++], ms = (p.split(/\s+/).length / (2.6 * rate)) * 1000 + 400; let over = false, guard; const end = () => { if (over) return; over = true; clearTimeout(guard); next(); };
    if (!speechSynthesisOK() || !voices.length) { guard = setTimeout(end, ms); return; }
    const u = new SpeechSynthesisUtterance(p); if (voice) { u.voice = voice; u.lang = voice.lang; } u.rate = rate; u.onend = end; u.onerror = end; guard = setTimeout(end, ms * 3 + 6000); speechSynthesis.speak(u);
  };
  next();
}
let wake = null, wantWake = false;
async function keepAwake(on) { wantWake = on; try { if (on && "wakeLock" in navigator && !wake) { wake = await navigator.wakeLock.request("screen"); wake.addEventListener("release", () => (wake = null)); if (!wantWake) keepAwake(false); } else if (!on && wake) await wake.release(); } catch {} }
document.addEventListener("visibilitychange", () => { if (!document.hidden && les?.playing) keepAwake(true); });
$("lsPlay").addEventListener("click", () => { if (!les) return; if (les.playing) { les.playing = false; lesStop(); keepAwake(false); drawLes(); } else { if (les.s === les.slides.length - 1) { les.s = 0; les.i = -1; } les.playing = true; keepAwake(true); lesPlay(); } });
$("lsPrev").addEventListener("click", () => { if (les) { if (les.i > 0) les.s++; lesStep(-1); } }); $("lsNext").addEventListener("click", () => lesStep(1));   // Back restarts the slide first, like a music player
$("lsSpeed").addEventListener("change", () => { local.set("lsRate", +$("lsSpeed").value); if (les?.playing) { lesStop(); lesPlay(); } });
$("lsCap").addEventListener("change", () => { local.set("lsCap", $("lsCap").checked); $("lsCaption").hidden = !$("lsCap").checked || !$("lsCaption").textContent; });
$("lsMode").addEventListener("click", () => les && setLesMode(les.mode === "listen" ? "watch" : "listen"));
$("lsX").addEventListener("click", () => $("lsDlg").close());
$("lsDlg").addEventListener("close", () => { lesStop(); les = null; keepAwake(false); });
$("lsDlg").addEventListener("keydown", (e) => { if (/SELECT|INPUT|BUTTON/.test(e.target.tagName) && e.key === " ") return; if (e.key === " ") { e.preventDefault(); $("lsPlay").click(); } else if (e.key === "ArrowRight") lesStep(1); else if (e.key === "ArrowLeft") $("lsPrev").click(); });
if (speechSynthesisOK()) speechSynthesis.getVoices();   // some browsers only load the voices after being asked once

// ================= Practice that gets harder or easier =================
// The boards don't publish how hard each question is, so the app estimates it from the marks, the command words, how far into
// the paper it comes and how much there is to read. The student's level (1 to 5, per subject) moves after every answer.
const LV_START = 2.5, LV_NAMES = ["", "Foundation", "Core", "Exam standard", "Challenging", "Top grade"];
const lvRow = (kind) => saved.level.find((x) => x.k === ctx().key && x.f === kind);
const levelOf = (kind) => lvRow(kind)?.v ?? LV_START;
const lvShow = (v) => Math.max(1, Math.min(5, Math.round(v)));
function questionLevel(q) {
  const t = String(q.text || ""), low = t.toLowerCase(), n = +String(q.num).replace(/\D/g, "") || 1, clamp = (v, a, b) => Math.max(a, Math.min(b, v)); let v;
  if (q.mcq) v = 3 + clamp((n - 14) / 20, -0.8, 0.8) + clamp((t.length - 260) / 350, -0.7, 0.9) + (/\b(not|except|incorrect)\b/i.test(t) ? 0.2 : 0) + (/\b1,? 2 and 3\b|\b[12] and [23] only\b/i.test(t) ? 0.5 : 0) + ((t.match(/\d+(\.\d+)?/g) || []).length > 14 ? 0.3 : 0);
  else {
    const hard = (low.match(/\b(evaluate|discuss|deduce|suggest|explain|justify|show that|prove|derive|hence|determine|predict|comment on)\b/g) || []).length, easy = (low.match(/\b(state|name|give|identify|label|write down|complete|list|define|tick)\b/g) || []).length;
    const parts = [...t.matchAll(/\[(\d{1,2})\]|\((\d{1,2})\)\s*(?:\n|$)/g)].map((m) => +(m[1] || m[2])).filter((x) => x > 0 && x < 20), top = parts.length ? Math.max(...parts) : Math.min(q.marks, 8);
    v = 3 + clamp((top - 3) * 0.32, -0.7, 1.5) + (hard + easy ? 0.9 * ((hard - easy) / (hard + easy)) : 0) + clamp((n - 5) * 0.1, -0.5, 0.9);
  }
  return clamp(v, 1, 5);
}
// frac is the share of the marks earned. Getting a hard one wrong, or an easy one right, moves the level less.
function moveLevel(kind, frac, diff) {
  const now = levelOf(kind), up = frac >= 0.8, down = frac < 0.5; let v = now;
  if (up) v += diff != null && diff < now - 0.8 ? 0.15 : 0.4; else if (down) v -= diff != null && diff > now + 0.8 ? 0.2 : 0.5;
  v = Math.max(1, Math.min(5, Math.round(v * 100) / 100));
  const r = lvRow(kind); if (r) { r.v = v; r.n++; r.d = Date.now(); } else saved.level.push({ k: ctx().key, f: kind, v, n: 1, d: Date.now() });
  persist("level"); return v > now ? 1 : v < now ? -1 : 0;
}
const adaptOn = () => ses.diff !== "any" && !ses.exam && ses.src !== "mistakes";
const ppKind = (q) => (q.mcq ? "mcq" : "written");
// Takes the waiting question closest to the student's level (with a small push upwards), and puts it next.
function adaptPick() {
  if (!run?.adapt || !run.pool.length || run.qs.length >= run.n) return;
  const gap = (q) => Math.abs(q.lv - (levelOf(ppKind(q)) + 0.1)); let best = 0; run.pool.forEach((q, i) => { if (gap(q) < gap(run.pool[best])) best = i; });
  run.qs.push(run.pool.splice(best, 1)[0]);
}
function adaptAfter(q, frac) {
  if (!run?.adapt || q.lvDone) return ""; q.lvDone = true; const m = moveLevel(ppKind(q), frac, q.lv), v = levelOf(ppKind(q));
  return `<p class="muted small lvmove">${m > 0 ? "▲ Next one will be a bit harder." : m < 0 ? "▼ Next one will be a bit easier." : "Staying at this level."} Your level: ${lvShow(v)} of 5 (${LV_NAMES[lvShow(v)]}).</p>`;
}
const quizLevel = () => { const v = lvShow(levelOf("quiz")); return `a difficulty matched to this student, who is working at level ${v} of 5 (1 = foundation recall, 3 = normal exam standard, 5 = the hardest A* questions). Start a little below that, make each question slightly harder than the last, and end about one level above it,`; };

// ================= Write answers on the screen with a pen or finger =================
let pen = null;   // { strokes, h, tool, color, width, done, penSeen }
const PEN_H = 1700, PEN_MAX = 6800, penWidth = () => (innerWidth < 700 ? 800 : 1400);   // a phone gets a narrower page, so the lines and the writing aren't tiny
function openPen({ title = "Write your answer", question = "", strokes = [], h = PEN_H, w = penWidth(), done }) {
  pen = { strokes: strokes.slice(), past: [], undone: [], h, w, tool: "pen", color: "#14204a", size: 1, done, penSeen: false, act: new Map(), cur: null };
  $("pnTitle").textContent = title; $("pnQ").innerHTML = question; $("pnQWrap").hidden = !question; $("pnQWrap").open = true;
  $("pnDlg").querySelectorAll("[data-tool]").forEach((b) => b.classList.toggle("on", b.dataset.tool === "pen")); $("pnDlg").querySelectorAll("[data-ink]").forEach((b, i) => b.classList.toggle("on", !i));
  $("pnDlg").showModal(); $("pnPage").scrollTop = 0; penSize(); penBtns();
}
function penSize() { const c = $("pnCanvas"); c.width = pen.w; c.height = pen.h; penDraw(); }
function penLine(x, s, from = 0) {
  const p = s.pts; x.globalCompositeOperation = "source-over"; x.strokeStyle = x.fillStyle = s.color; x.lineCap = x.lineJoin = "round";
  if (p.length === 1) { x.beginPath(); x.arc(p[0][0], p[0][1], s.w * 0.6, 0, 7); x.fill(); return; }
  for (let i = Math.max(1, from); i < p.length; i++) { const a = p[i - 1], b = p[i], m = i > 1 ? [(p[i - 2][0] + a[0]) / 2, (p[i - 2][1] + a[1]) / 2] : a, e = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; x.lineWidth = s.w * (0.45 + 1.1 * b[2]); x.beginPath(); x.moveTo(m[0], m[1]); x.quadraticCurveTo(a[0], a[1], e[0], e[1]); if (i === p.length - 1) x.lineTo(b[0], b[1]); x.stroke(); }
}
function penPaper(x, w, h) { x.globalCompositeOperation = "source-over"; x.fillStyle = "#fff"; x.fillRect(0, 0, w, h); x.fillStyle = "#d9e2f2"; for (let y = 90; y < h; y += 68) x.fillRect(0, y, w, 2); }
function penDraw() { const x = $("pnCanvas").getContext("2d"); penPaper(x, pen.w, pen.h); pen.strokes.forEach((s) => penLine(x, s)); }
function penBtns() { $("pnUndo").disabled = !pen.past.length; $("pnRedo").disabled = !pen.undone.length; $("pnDone").disabled = !pen.strokes.length; }
function penAt(e) { const r = $("pnCanvas").getBoundingClientRect(), k = pen.w / r.width; return [(e.clientX - r.left) * k, (e.clientY - r.top) * k, e.pointerType === "pen" && e.pressure ? e.pressure : 0.5]; }
function penErase(p) { const n = pen.strokes.length; pen.strokes = pen.strokes.filter((s) => !s.pts.some((q, i) => { const a = s.pts[Math.max(0, i - 1)], dx = q[0] - a[0], dy = q[1] - a[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0; return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy) < 24; })); if (pen.strokes.length !== n) penDraw(); }
{
  const cv = $("pnCanvas");
  cv.addEventListener("pointerdown", (e) => {
    if (!pen || (e.pointerType === "mouse" && e.button)) return; e.preventDefault(); try { cv.setPointerCapture(e.pointerId); } catch {}
    if (e.pointerType === "pen") { if (!pen.penSeen) { pen.penSeen = true; if (pen.cur?.touch) { pen.strokes.pop(); pen.past.pop(); pen.cur = null; penDraw(); } } }
    pen.act.set(e.pointerId, { y: e.clientY, touch: e.pointerType === "touch" });
    // With a pen in use, a resting hand never draws; one finger scrolls. Without a pen, one finger writes and two scroll.
    const touches = [...pen.act.values()].filter((a) => a.touch).length;
    if (e.pointerType === "touch" && (pen.penSeen || touches > 1)) { if (pen.cur?.touch) { pen.strokes = pen.past.pop(); pen.cur = null; penDraw(); } return; }
    if (pen.tool === "erase" || e.buttons === 32) { pen.past.push(pen.strokes); pen.undone = []; pen.strokes = pen.strokes.slice(); pen.cur = { id: e.pointerId, erase: true }; penErase(penAt(e)); return; }
    const s = { color: pen.color, w: 3.4 * pen.size, pts: [penAt(e)] }; pen.past.push(pen.strokes); pen.undone = []; pen.strokes = [...pen.strokes, s]; pen.cur = { id: e.pointerId, s, touch: e.pointerType === "touch" }; penLine(cv.getContext("2d"), s);
  });
  cv.addEventListener("pointermove", (e) => {
    if (!pen) return; const a = pen.act.get(e.pointerId); if (!a) return; e.preventDefault();
    if (pen.cur?.id === e.pointerId) {
      if (pen.cur.erase) return penErase(penAt(e));
      const p = pen.cur.s.pts, n = p.length; for (const m of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) { const q = penAt(m), l = p[p.length - 1]; if (Math.hypot(q[0] - l[0], q[1] - l[1]) > 1.5) p.push(q); }
      if (p.length > n) penLine(cv.getContext("2d"), pen.cur.s, n);
    } else if (a.touch) { const first = [...pen.act.values()].find((x) => x.touch); if (first === a) $("pnPage").scrollTop -= e.clientY - a.y; a.y = e.clientY; }
  });
  const up = (e) => { if (!pen) return; pen.act.delete(e.pointerId); if (pen.cur?.id === e.pointerId) { if (pen.cur.erase && pen.past.at(-1).length === pen.strokes.length) pen.past.pop(); pen.cur = null; penBtns(); } };
  cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
}
$("pnDlg").addEventListener("click", (e) => {
  const t = e.target.closest("[data-tool]"), c = e.target.closest("[data-ink]");
  if (t) { pen.tool = t.dataset.tool; $("pnDlg").querySelectorAll("[data-tool]").forEach((b) => b.classList.toggle("on", b === t)); }
  if (c) { pen.color = c.dataset.ink; pen.tool = "pen"; $("pnDlg").querySelectorAll("[data-ink]").forEach((b) => b.classList.toggle("on", b === c)); $("pnDlg").querySelectorAll("[data-tool]").forEach((b) => b.classList.toggle("on", b.dataset.tool === "pen")); }
});
$("pnSize").addEventListener("change", () => (pen.size = +$("pnSize").value));
$("pnUndo").addEventListener("click", () => { pen.undone.push(pen.strokes); pen.strokes = pen.past.pop(); penDraw(); penBtns(); });
$("pnRedo").addEventListener("click", () => { pen.past.push(pen.strokes); pen.strokes = pen.undone.pop(); penDraw(); penBtns(); });
$("pnMore").addEventListener("click", () => { pen.h = Math.min(PEN_MAX, pen.h + 1000); penSize(); $("pnPage").scrollTop = 1e6; $("pnMore").disabled = pen.h >= PEN_MAX; });
$("pnDone").addEventListener("click", () => { const p = pen; $("pnDlg").close("ok"); p.done(penImage(p)); });
$("pnX").addEventListener("click", () => { if (pen.strokes.length && $("pnX").dataset.sure !== "1") { $("pnX").dataset.sure = "1"; $("pnX").textContent = "Throw it away?"; return; } $("pnDlg").close(); });
$("pnDlg").addEventListener("cancel", (e) => { if (pen?.strokes.length) { e.preventDefault(); $("pnX").click(); } });
$("pnDlg").addEventListener("close", () => { pen = null; $("pnX").dataset.sure = ""; $("pnX").textContent = "Cancel"; $("pnMore").disabled = false; });
// The page as a picture, cut to where the writing is, with the strokes kept so it can be opened again and changed.
function penImage(p) {
  const all = p.strokes.flatMap((s) => s.pts), top = Math.max(0, Math.min(...all.map((q) => q[1])) - 50), bot = Math.min(p.h, Math.max(...all.map((q) => q[1])) + 50);
  const c = document.createElement("canvas"); c.width = p.w; c.height = Math.max(200, Math.round(bot - top)); const x = c.getContext("2d"); x.translate(0, -top); penPaper(x, p.w, p.h); p.strokes.forEach((s) => penLine(x, s));
  const url = c.toDataURL("image/jpeg", 0.9); return { url, media_type: "image/jpeg", data: url.split(",")[1], pen: { strokes: p.strokes, h: p.h, w: p.w } };
}
// Adds a handwritten page to a list of photos (practice, mocks, Mark my work and the tutor all send photos the same way).
function penInto(imgs, box, question = "") { openPen({ question, done: (im) => { imgs.push(im); thumbs(box, imgs); } }); }
// Or turns the handwriting into text in an answer box (quizzes and typed mocks). This uses one AI request.
function penToText(ta, question = "", btn, apply) {
  openPen({ question, done: async (im) => { if (btn) busy(btn, true, "Reading your handwriting…");
    try { const t = await readHandwriting([im]); if (apply) apply(t); else ta.value = (ta.value.trim() ? ta.value.trim() + "\n" : "") + t; toast("Check what we read from your writing, and fix anything we got wrong."); } catch (e) { toast(e.message); }
    if (btn) busy(btn, false); } });
}
const PEN_BTN = '<svg class="ico" viewBox="0 0 24 24" style="width:16px;height:16px;vertical-align:-3px;margin-right:6px"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>Write by hand';
$("askPen").addEventListener("click", () => penInto(askImgs, $("askThumbs")));
$("mPen").addEventListener("click", () => penInto(mImgs, $("mThumbs"), esc($("mQ").value)));

// ================= AI chat: a general assistant, nothing to do with the syllabus =================
// Its chats are kept like the tutor's, under the key "general" instead of a subject, so they save to the account the same way.
const GEN_KEY = "general", genOn = () => $("p-gen").classList.contains("on");
const GEN_IDEAS = ["Help me write a message", "Give me ideas for the weekend", "Explain something in the news simply", "Translate something for me", "Help me fix some code"];
let gen = { id: null, msgs: [] }, genFiles = [], genInfo = { models: [], left: null }, genStop = null;
const genChats = () => local.get("chats:" + GEN_KEY, []);
const genModel = () => genInfo.models.find((m) => m.id === local.get("genModel", "auto")) || genInfo.models[0];
$("genIdeas").innerHTML = GEN_IDEAS.map((s) => `<button type="button">${esc(s)}</button>`).join("");
$("genIdeas").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { $("genIn").value = b.textContent + ": "; genGrow(); $("genIn").focus(); } });
const genGrow = () => { const t = $("genIn"); t.style.height = "auto"; t.style.height = Math.min(220, t.scrollHeight) + "px"; };
$("genIn").addEventListener("input", genGrow);
onShow.gen = async () => {
  renderGen(); renderGenList(); syncSoon(100, GEN_KEY);
  const r = await fetch("/api/general").catch(() => null); if (!r) return;
  if (r.status === 403) { if (genOn()) show("home"); return; }
  if (r.ok) { genInfo = await r.json(); drawGenModel(); }
};
function drawGenModel() {
  const m = genModel(); $("genModelName").textContent = m ? m.label : "No models yet";
  $("genNote").textContent = "AI can make mistakes, and some models may keep what you send. Don't share private details." + (genInfo.left != null ? ` ${genInfo.left} message${genInfo.left === 1 ? "" : "s"} left today.` : "");
  const by = {}; for (const x of genInfo.models) (by[x.maker] ||= []).push(x);
  $("genModels").innerHTML = Object.entries(by).map(([maker, l]) => `${maker ? `<span class="muted small">${esc(maker)}</span>` : ""}${l.map((x) => `<button type="button" role="option" data-m="${esc(x.id)}" aria-selected="${x === m}"><b>${esc(x.label)}</b><small>${x.id === "auto" ? "Picks a model that's working now" : [x.paid && "uses your Claude credit", x.vision && "reads photos", x.long && "handles long files"].filter(Boolean).join(" · ")}</small></button>`).join("")}`).join("");
}
const genPick = (open) => { $("genModels").hidden = !open; $("genModelBtn").setAttribute("aria-expanded", open); if (open) ($("genModels").querySelector('[aria-selected="true"]') || $("genModels").querySelector("button"))?.focus(); };
$("genModelBtn").addEventListener("click", () => genPick($("genModels").hidden));
$("genModels").addEventListener("click", (e) => { const b = e.target.closest("[data-m]"); if (!b) return; local.set("genModel", b.dataset.m); drawGenModel(); genPick(false); $("genIn").focus(); });
$("genModels").addEventListener("keydown", (e) => {
  if (e.key === "Escape") { genPick(false); $("genModelBtn").focus(); }
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const l = [...$("genModels").querySelectorAll("button")], i = l.indexOf(document.activeElement); l[(i + (e.key === "ArrowDown" ? 1 : -1) + l.length) % l.length]?.focus(); }
});
document.addEventListener("click", (e) => { if (!$("genModels").hidden && !e.target.closest(".modelwrap")) genPick(false); });

const genActs = (m, last) => `<div class="acts noprint">${m.model ? `<span class="by">${esc(m.model)}</span>` : ""}<button type="button" class="ghost small" data-g="copy">Copy</button>${speakBtn()}${last ? '<button type="button" class="ghost small" data-g="again">Try again</button>' : ""}</div>`;
function renderGen() {
  const l = gen.msgs; $("genHero").hidden = l.length > 0;
  $("genLog").innerHTML = l.map((m, i) => m.role === "user"
    ? `<div class="msg me">${(m.docs || []).map(docChip).join("")}${Array.isArray(m.imgs) ? m.imgs.map((x) => `<img src="${x.url}" alt="Your photo">`).join("") : m.imgs ? `<span style="opacity:.8">[${m.imgs} photo${m.imgs > 1 ? "s" : ""}]</span><br>` : ""}${esc(m.text).replace(/\n/g, "<br>")}</div>`
    : `<div class="msg ai md" data-n="${i}">${m.wait ? (m.text ? md(m.text) : '<span class="spin"></span>Thinking…') : md(m.text) + genActs(m, i === l.length - 1 && !genStop)}</div>`).join("");
}
$("genLog").addEventListener("click", (e) => {
  const b = e.target.closest("button"), n = b?.closest("[data-n]")?.dataset.n, m = gen.msgs[n]; if (!m) return;
  if (b.dataset.g === "copy") navigator.clipboard?.writeText(m.text).then(() => toast("Copied."), () => toast("Couldn't copy."));
  else if (b.dataset.g === "again") { gen.msgs.splice(+n); genAnswer(); }
  else if (b.classList.contains("spk")) { if (spkBtn === b) toggleSpeak(null, b); else { if (spkBtn) spkBtn.textContent = "🔊 Read aloud"; speak(m.text, b); } }
});
function saveGen(c) {
  const h = genChats(), msgs = c.msgs.slice(-40).map((m) => ({ role: m.role, text: m.text, imgs: m.imgs ? (m.imgs.length ?? m.imgs) : 0, docs: m.docs?.map((d) => d.name || d), model: m.model }));
  c.id ||= rid(); local.set("chats:" + GEN_KEY, [{ id: c.id, d: Date.now(), msgs }, ...h.filter((x) => x.id !== c.id)].slice(0, KEEP)); renderGenList(); syncSoon(1500, GEN_KEY);
}
function newGen() { gen = { id: null, msgs: [] }; genFiles = []; drawGenFiles(); renderGen(); renderGenList(); $("genIn").focus(); }
function openGen(id) { const c = genChats().find((x) => x.id === id); if (!c) return; if (gen.id !== id) gen = { id, msgs: c.msgs }; renderGen(); renderGenList(); setTimeout(() => $("genLog").lastElementChild?.scrollIntoView({ block: "end" }), 30); }
// The AI chats' own list, inside the AI chat page (the tutor's chats stay in the menu). On phones a button opens it.
const genTitle = (c) => { const m = c.msgs.find((x) => x.role === "user"); return (m?.text || "Chat").slice(0, 80); };
function renderGenList() {
  const all = genChats(), q = $("genFind").value.trim().toLowerCase(), l = q ? all.filter((c) => c.msgs.some((m) => String(m.text).toLowerCase().includes(q))) : all;
  $("genCount").textContent = all.length ? ` (${all.length})` : ""; $("genFind").hidden = all.length < 5 && !q;
  const today = todayStr(), yest = todayStr(new Date(Date.now() - DAY)), when = (d) => { const t = todayStr(new Date(d)); return t === today ? "Today" : t === yest ? "Yesterday" : "Earlier"; }; let head = "";
  $("genList").innerHTML = l.length ? l.map((c) => { const w = when(c.d), h = w !== head ? `<span class="muted small">${(head = w)}</span>` : ""; return `${h}<div class="genrow${c.id === gen.id ? " on" : ""}"><button type="button" class="chatitem" data-open="${esc(c.id)}">${esc(genTitle(c))}</button><button type="button" class="genx" data-del="${esc(c.id)}" aria-label="Delete ${esc(genTitle(c))}" title="Delete">×</button></div>`; }).join("")
    : `<span class="muted small">${q ? "No chats match." : "Your AI chats are kept here."}</span>`;
}
const genSide = (open) => { $("genSide").classList.toggle("open", open); $("genShow").setAttribute("aria-expanded", open); };
$("genShow").addEventListener("click", () => genSide(!$("genSide").classList.contains("open")));
$("genFind").addEventListener("input", renderGenList);
$("genNewSide").addEventListener("click", () => { closeSide(); genSide(false); show("gen"); newGen(); });
$("genNew").addEventListener("click", () => { genSide(false); newGen(); });
$("genList").addEventListener("click", (e) => {
  const o = e.target.closest("[data-open]"), d = e.target.closest("[data-del]")?.dataset.del;
  if (o) { genSide(false); openGen(o.dataset.open); }
  if (!d || !confirm("Delete this chat?")) return;
  local.set("chats:" + GEN_KEY, genChats().filter((x) => x.id !== d)); forgetItem("chats", d, GEN_KEY);
  if (gen.id === d) { genStop?.abort(); gen.gone = true; newGen(); } else renderGenList();
});

async function genSend() {
  if (genStop) return;
  if (genFiles.some((f) => f.loading)) return toast("Wait for the file to finish reading.");
  const text = $("genIn").value.trim(); if (!text && !genFiles.length) return;
  const imgs = genFiles.filter((f) => f.url), docs = genFiles.filter((f) => !f.url); genFiles = []; drawGenFiles(); $("genIn").value = ""; genGrow();
  gen.msgs.push({ role: "user", text: text || (docs.length ? "Tell me about this file." : "Tell me about this picture."), imgs, docs }); genAnswer();
}
async function genAnswer() {
  const c = gen, out = { role: "assistant", text: "", wait: true }, stop = (genStop = new AbortController()), from = Math.max(0, c.msgs.length - 20);
  // Files are sent with the last few messages only, so a long chat stays small enough to send.
  const messages = c.msgs.slice(from).map((m, i, l) => {
    const near = i >= l.length - 5, docs = (m.docs || []).filter((d) => typeof d === "object"), names = (m.docs || []).filter((d) => typeof d === "string" || !near).map((d) => d.name || d);
    const pics = near ? [...(Array.isArray(m.imgs) ? m.imgs : []), ...docs.flatMap((d) => d.imgs || [])] : [];
    const t = (near ? docs.map((d) => d.text ? `<document name="${d.name}">\n${d.text}\n</document>\n\n` : `(The file "${d.name}" is a scan: its pages are the attached pictures, in order.)\n\n`).join("") : "") + names.map((n) => `(Earlier I shared the file "${n}", which is no longer attached.)\n\n`).join("") + m.text;
    return { role: m.role, content: pics.length ? [...imgBlocks(pics), { type: "text", text: t }] : t };
  }).filter((m) => m.content);
  while (messages[0]?.role === "assistant") messages.shift();
  c.msgs.push(out); renderGen(); genBtn(); $("genLog").lastElementChild.scrollIntoView({ block: "nearest" });
  const box = document.querySelector(".maincol"); let failed = "";
  try {
    const res = await fetch("/api/general", { method: "POST", signal: stop.signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: genModel()?.id, messages }) });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Request failed.");
    if (genInfo.left != null) genInfo.left = Math.max(0, genInfo.left - 1);
    out.model = decodeURIComponent(res.headers.get("X-Model") || "");
    const rd = res.body.getReader(), dec = new TextDecoder();
    for (;;) { const { done, value } = await rd.read(); if (done) break; out.text += dec.decode(value, { stream: true });
      if (gen === c) { const low = box.scrollHeight - box.scrollTop - box.clientHeight < 120; $("genLog").lastElementChild.innerHTML = md(out.text); if (low) box.scrollTop = box.scrollHeight; } }
    if (!out.text) failed = "No answer came back. Try again.";
  } catch (e) { if (!stop.signal.aborted) failed = e.message; }
  genStop = null; delete out.wait;
  if (!out.text) {   // nothing came back: give the message back to the person instead of keeping an empty answer
    c.msgs.pop(); const mine = c.msgs.pop();
    if (gen === c && !$("genIn").value) { $("genIn").value = mine.text; genFiles = [...(Array.isArray(mine.imgs) ? mine.imgs : []), ...(mine.docs || []).filter((d) => typeof d === "object")]; drawGenFiles(); genGrow(); }
    if (failed) toast(failed, 9000);
  }
  if (c.msgs.length && !c.gone) saveGen(c);
  if (gen === c) renderGen(); genBtn(); drawGenModel();
}
function genBtn() { $("genSend").innerHTML = `<svg class="ico" viewBox="0 0 24 24">${genStop ? '<rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor"/>' : '<path d="M12 19V5M5 12l7-7 7 7"/>'}</svg>`; $("genSend").setAttribute("aria-label", genStop ? "Stop" : "Send"); }
$("genSend").addEventListener("click", () => (genStop ? genStop.abort() : genSend()));
$("genIn").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); genSend(); } });

function drawGenFiles() {
  $("genFiles").innerHTML = genFiles.map((f, n) => `<span class="doc">${f.url ? `<img src="${f.url}" alt="Your photo">` : `📄 <b title="${esc(f.name)}">${esc(f.name)}</b> <span class="muted">${f.loading ? '<span class="spin"></span>' : ""}${esc(f.note)}</span>`}<button type="button" class="ghost" data-n="${n}" aria-label="Remove file">×</button></span>`).join("");
}
$("genFiles").addEventListener("click", (e) => { const b = e.target.closest("[data-n]"); if (b) { genFiles.splice(+b.dataset.n, 1); drawGenFiles(); } });
async function genAdd(files) {
  const l = [...files], pics = l.filter((f) => /^image\/(png|jpeg|webp|gif)$/.test(f.type));
  if (pics.length) { genFiles.push(...await readImages(pics)); drawGenFiles(); }
  for (const f of l.filter((x) => !pics.includes(x))) {
    if (!/\.(pdf|txt|md|csv|json|js|py|html|css|java|c|cpp)$/i.test(f.name)) { toast(`Can't read ${f.name}. Use a photo, a PDF or a text file.`); continue; }
    const d = { name: f.name, text: "", imgs: [], loading: true, note: "" }; genFiles.push(d); drawGenFiles();
    try { Object.assign(d, await fileForAI(f, (n) => { d.note = n; drawGenFiles(); }), { loading: false }); } catch (e) { genFiles = genFiles.filter((x) => x !== d); toast(`Couldn't read ${f.name}: ${e.message}`); }
    drawGenFiles();
  }
}
$("genAttach").addEventListener("click", () => $("genFile").click());
$("genFile").addEventListener("change", (e) => { genAdd(e.target.files); e.target.value = ""; });
$("genIn").addEventListener("paste", (e) => { if (e.clipboardData.files.length) genAdd(e.clipboardData.files); });
{ const c = document.querySelector("#p-gen .composer"); c.addEventListener("dragover", (e) => { e.preventDefault(); c.classList.add("drop"); }); c.addEventListener("dragleave", () => c.classList.remove("drop")); c.addEventListener("drop", (e) => { e.preventDefault(); c.classList.remove("drop"); genAdd(e.dataTransfer.files); }); }
// The owner's settings for it, on the Users page.
$("usGenSave").addEventListener("click", async () => { const r = await post("/api/limits", { gen: { all: $("usGenAll").checked, cap: $("usGenCap").value, each: $("usGenEach").value } }); if (r.ok) { toast($("usGenAll").checked ? "Saved. Students see AI chat the next time they open the app." : "Saved. Only you see AI chat."); renderUsers(); } else toast(r.error || "Couldn't save."); });

// ================= Study reminders =================
let rmd = null;
const DAYN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], pushOK = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const swReady = () => Promise.race([navigator.serviceWorker.ready, new Promise((_, bad) => setTimeout(() => bad(new Error("The app isn't ready for reminders yet. Reload the page and try again.")), 8000))]);
const mySub = async () => { try { return pushOK() ? await (await swReady()).pushManager.getSubscription() : null; } catch { return null; } };
async function renderReminders() {
  try { rmd = await (await fetch("/api/reminders")).json(); } catch { return; }
  const sub = await mySub(), here = rmd.on && !!sub, ios = isIOS() && !pushOK();
  $("rmdBox").innerHTML = `<div class="row"><label>Time<input type="time" id="rmTime" value="${esc(rmd.time)}"></label><div><span class="muted">Days</span><div class="pills" id="rmDays">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<button type="button" data-d="${d}" class="${rmd.days.includes(d) ? "on" : ""}" aria-pressed="${rmd.days.includes(d)}">${DAYN[d]}</button>`).join("")}</div></div></div>
    ${pushOK() ? `<div class="row" style="margin-top:12px">${here ? '<span class="pill gold">On for this device</span><button type="button" class="ghost small" id="rmTest">Send a test now</button><button type="button" class="ghost small" id="rmOff">Turn off</button>' : `<button type="button" class="gold small" id="rmOn">Turn on for this device</button>${rmd.on ? `<span class="muted">Already on for ${rmd.devices} other device${rmd.devices === 1 ? "" : "s"}.</span>` : ""}`}</div>`
      : ios ? '<div class="fixbox"><b>On an iPhone or iPad</b>, tap Share, then <b>Add to Home Screen</b>. Open Study mate AI from the new icon and come back here to turn reminders on.</div>' : '<p class="muted">This browser can\'t show reminders. Use your calendar instead.</p>'}
    <div class="err" id="rmErr"></div>
    <p class="muted small">You only get one if you haven't studied yet that day. ${rmd.online ? "It can arrive up to about half an hour late." : "On this computer, it only works while the app is running."} Want it at the exact minute? <button type="button" class="linkbtn" id="rmIcs">Add it to your calendar</button></p>`;
  const say = (r) => { $("rmErr").textContent = r.ok ? "" : r.error || "Couldn't save."; return r.ok; }, tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  $("rmTime").addEventListener("change", async () => { if (say(await post("/api/reminders", { time: $("rmTime").value, tz }))) { rmd.time = $("rmTime").value; if (rmd.on) toast(`Reminder time changed to ${rmd.time}.`); } });
  $("rmDays").addEventListener("click", async (e) => { const b = e.target.closest("[data-d]"); if (!b) return; const d = +b.dataset.d, days = rmd.days.includes(d) ? rmd.days.filter((x) => x !== d) : [...rmd.days, d]; const r = await post("/api/reminders", { days, tz }); if (say(r)) { rmd.days = r.days; b.classList.toggle("on", r.days.includes(d)); b.setAttribute("aria-pressed", r.days.includes(d)); } });
  $("rmOn")?.addEventListener("click", async () => {
    busy($("rmOn"), true, "Turning on…");
    try {
      if ((await Notification.requestPermission()) !== "granted") throw new Error("Notifications are blocked. Allow them for this site in your browser's settings, then try again.");
      const reg = await swReady(), key = Uint8Array.from(atob(rmd.key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
      const old = await reg.pushManager.getSubscription(); if (old && old.options?.applicationServerKey && String(new Uint8Array(old.options.applicationServerKey)) !== String(key)) await old.unsubscribe();
      const s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }), r = await post("/api/reminders", { on: true, endpoint: s.endpoint, time: $("rmTime").value, tz });
      if (!r.ok) throw new Error(r.error || "Couldn't turn reminders on."); await renderReminders(); toast(`Reminders are on for ${r.time}. Press "Send a test now" to see one.`);
    } catch (e) { busy($("rmOn"), false); $("rmErr").textContent = /push service|registration failed/i.test(e.message) ? "This browser couldn't reach its reminder service. Try Chrome, or add it to your calendar instead." : e.message; }
  });
  $("rmOff")?.addEventListener("click", async () => { const s = await mySub(), others = rmd.devices > 1; await post("/api/reminders", { drop: s?.endpoint, on: others }); await s?.unsubscribe().catch(() => {}); await renderReminders(); toast(others ? "Reminders are off for this device. Your other devices still get them." : "Reminders are off."); });
  $("rmTest")?.addEventListener("click", async () => { busy($("rmTest"), true, "Sending…"); const s = await mySub(), r = await post("/api/reminders/test", { endpoint: s?.endpoint }); busy($("rmTest"), false); if (say(r)) toast("Sent. It should appear in a few seconds."); });
  $("rmIcs").addEventListener("click", () => {
    const [h, m] = rmd.time.split(":"), names = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"], first = new Date(); while (!rmd.days.includes(first.getDay())) first.setDate(first.getDate() + 1);
    const at = todayStr(first).replace(/-/g, "") + "T" + h + m + "00", now = new Date().toISOString().replace(/[-:]|\.\d+/g, "");
    const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Study mate AI//EN", "BEGIN:VEVENT", `UID:study-${rid()}@studymate`, `DTSTAMP:${now}`, `DTSTART:${at}`, "DURATION:PT30M", `RRULE:FREQ=WEEKLY;BYDAY=${rmd.days.map((d) => names[d]).join(",")}`, "SUMMARY:Study time", `DESCRIPTION:Open Study mate AI: ${location.origin}`, "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Study time", "TRIGGER:PT0M", "END:VALARM", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([ics], { type: "text/calendar" })); a.download = "study-reminder.ics"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });
}
$("accRemind").addEventListener("click", () => { dlg.close(); show("plan"); $("rmdWrap").scrollIntoView({ behavior: "smooth", block: "center" }); });
{ const old = onShow.plan; onShow.plan = () => { const r = old?.(); renderReminders(); return r; }; }
if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", (e) => { if (e.data?.go && booted) show(String(e.data.go)); });

// ================= Study plans: a student sees only the boards, levels and subjects the owner chose =================
const trackName = (t) => { const [b, l] = t.split("/"); return DATA_ALL[b] ? `${DATA_ALL[b].name.split(" ")[0] === "Pearson" ? "Edexcel" : "Cambridge"} ${DATA_ALL[b].levels[l]?.name || l}` : t; };
const planLabel = (pl) => pl?.tracks?.length ? pl.tracks.map(trackName).join(" and ") + (pl.subjects?.length ? ` (${pl.subjects.length} subject${pl.subjects.length > 1 ? "s" : ""})` : "") + (pl.units ? `, chosen units in ${Object.keys(pl.units).length}` : "") + (pl.versions ? `, R/standard paper version set in ${Object.keys(pl.versions).length}` : "") + (pl.series ? `, ${(SERIES.find((x) => x[0] === pl.series) || [, pl.series])[1]}` : "") : "everything";
function planCodes(tracks, subjects) { const out = []; for (const t of tracks) { const [b, l] = t.split("/"); for (const [, c] of DATA_ALL[b]?.levels[l]?.subjects || []) if (c && (!subjects.length || subjects.includes(c))) out.push(c); } return out; }
function applyPlan(pl) {
  window.MYPLAN = pl;
  const keep = new Set(pl.tracks || []), subs = pl.subjects || [];
  // Chosen units: only those papers show anywhere (practice, mocks, Practice room). Progress is never deleted.
  for (const [c, l] of Object.entries(pl.units || {})) for (const k of Object.keys(window.PAPERS || {})) if (k.endsWith("-" + c)) { const f = window.PAPERS[k].filter((p) => l.includes(unitId(p))); if (f.length) window.PAPERS[k] = f; }
  for (const b of Object.keys(DATA)) {
    for (const l of Object.keys(DATA[b].levels)) {
      if (!keep.has(b + "/" + l)) { delete DATA[b].levels[l]; continue; }
      if (subs.length) DATA[b].levels[l].subjects = DATA[b].levels[l].subjects.filter(([, c]) => subs.includes(c));
      if (!DATA[b].levels[l].subjects.length) delete DATA[b].levels[l];
    }
    if (!Object.keys(DATA[b].levels).length) delete DATA[b];
  }
  if (!Object.keys(DATA).length) { Object.assign(DATA, JSON.parse(JSON.stringify(DATA_ALL))); return; }   // a broken plan never locks a student out
  if (!DATA[sel.board]) { sel.board = Object.keys(DATA)[0]; sel.level = Object.keys(DATA[sel.board].levels)[0]; sel.subject = 0; }
  fill(); subjectChanged();
  const oneBoard = Object.keys(DATA).length === 1, oneLevel = oneBoard && Object.keys(Object.values(DATA)[0].levels).length === 1;
  $("board").closest("label").hidden = oneBoard; $("level").closest("label").hidden = oneLevel;
  document.body.classList.add("planned");
  // Tools that only make sense for some subjects are shown only when the plan has one of them.
  const names = Object.values(DATA).flatMap((B) => Object.values(B.levels).flatMap((L) => L.subjects.map(([n]) => n.toLowerCase()))).join(" | ");
  const has = (re) => re.test(names), NEED = {
    code: /computer|ict|information tech/, prac: /physics|chemistry|biology|science/,
    essay: /english|literature|history|geography|economics|business|sociology|psychology|global|law/,
    sheets: /math|physics|chemistry|biology|science|economics|accounting/, cmd: /./,
  };
  for (const [k, re] of Object.entries(NEED)) { const b = document.querySelector(`#tabs [data-k="${k}"]`); if (b) b.hidden = !has(re); }
}
const SERIES = (() => { const y = new Date().getFullYear(), out = []; for (let k = y; k <= y + 2; k++) out.push([k + "-01", "January " + k], [k + "-03", "February/March " + k], [k + "-06", "May/June " + k], [k + "-10", "October " + k], [k + "-11", "October/November " + k]); const now = new Date(), cur = now.getFullYear() * 100 + now.getMonth() + 1; return out.filter(([v]) => +v.replace("-", "") >= cur); })();
const R_CODES = ["4PH1", "4CH1", "4BI1", "4MA1", "4EA1", "4ES1", "4IT1"];   // Pearson International GCSEs that have R papers (none for 4CP0)
function planEditor(box, plan, onSave, saveLabel) {
  const tr = new Set(plan?.tracks || []), sb = new Set(plan?.subjects || []);
  const units = Object.fromEntries(Object.entries(plan?.units || {}).map(([c, l]) => [c, new Set(l)])), targets = { ...(plan?.targets || {}) }, versions = { ...(plan?.versions || {}) }; let series = plan?.series || "";
  const papersOf = (t, c) => { const [b, l] = t.split("/"); return (window.PAPERS || {})[`${b}-${l}-${c}`] || []; };
  const subjOpts = () => [...tr].flatMap((t) => { const [b, l] = t.split("/"); return (DATA_ALL[b]?.levels[l]?.subjects || []).filter(([, c]) => c).map(([n, c]) => ({ t, n, c })); });
  const draw = () => {
    const tracks = [...tr], ticked = subjOpts().filter((x) => sb.has(x.c));
    const settings = ticked.map(({ t, n, c }) => {
      const ps = papersOf(t, c), ids = ps.map(unitId), on = units[c] || new Set(ids), grades = /^edexcel\/igcse/.test(t) ? ["9", "8", "7", "6", "5", "4"] : ["A*", "A", "B", "C", "D", "E"];
      const tiers = [["Core", /\(Core\)/], ["Extended", /\(Extended\)/], ["Foundation", /\(Foundation\)/], ["Higher", /\(Higher\)/]].filter(([, re]) => ps.some((p) => re.test(p.p)));
      return `<details class="subset" data-c="${c}"><summary><b>${esc(n)}</b> <span class="muted small">${units[c] ? `${units[c].size} of ${ids.length} units` : "all units"}${targets[c] ? " · target " + esc(targets[c]) : ""}</span></summary>
        ${ps.length ? `<div class="planpick">${ps.map((p) => `<label class="tick"><input type="checkbox" data-un="${c}" value="${esc(unitId(p))}" ${on.has(unitId(p)) ? "checked" : ""}> ${esc(p.p)}</label>`).join("")}</div>` : '<p class="muted small">No unit list for this subject yet.</p>'}
        ${tiers.length ? `<div class="row" style="gap:6px;margin:4px 0">${tiers.map(([nm]) => `<button type="button" class="ghost small" data-tier="${nm}" data-c="${c}">Only ${nm}</button>`).join("")}<button type="button" class="ghost small" data-tier="" data-c="${c}">All</button></div>` : ""}
        <div class="row" style="gap:10px"><label style="max-width:200px">Target grade<select data-tg="${c}"><option value="">Not set</option>${grades.map((g) => `<option ${targets[c] === g ? "selected" : ""}>${g}</option>`).join("")}</select></label>
        ${t === "edexcel/igcse" && R_CODES.includes(c) ? `<label style="max-width:330px">Paper version<select data-pv="${c}"><option value="">Not set (all versions mixed)</option><option value="R" ${versions[c] === "R" ? "selected" : ""}>R papers first (e.g. UAE, Oman)</option><option value="std" ${versions[c] === "std" ? "selected" : ""}>Standard papers first</option></select></label>` : ""}</div>
        ${t === "edexcel/igcse" && R_CODES.includes(c) ? '<p class="muted small">Pearson sets R papers, in June only, for some countries (its Information Manual lists them; Oman and the UAE are on it). The chosen version comes first in practice, mocks and the Practice room; the other version is still used after it.</p>' : ""}</details>`; }).join("");
    box.innerHTML = `<div class="planpick">${Object.entries(DATA_ALL).flatMap(([b, B]) => Object.keys(B.levels).map((l) => `<label class="tick"><input type="checkbox" data-tr="${b}/${l}" ${tr.has(b + "/" + l) ? "checked" : ""}> ${esc(trackName(b + "/" + l))}</label>`)).join("")}</div>
      ${tracks.length ? `<p class="muted small" style="margin:8px 0 4px">Subjects (leave all unticked for every subject in these):</p><div class="planpick">${subjOpts().map(({ n, c }) => `<label class="tick"><input type="checkbox" data-sb="${c}" ${sb.has(c) ? "checked" : ""}> ${esc(n)} <span class="muted">${c}</span></label>`).join("")}</div>
        ${ticked.length ? `<p class="muted small" style="margin:8px 0 4px">Units and settings (optional, all units by default):</p>${settings}` : '<p class="muted small">Tick a subject to choose its units, tier or target grade.</p>'}
        <label style="max-width:260px;margin-top:6px">Exam series<select data-series><option value="">Not set</option>${SERIES.map(([v, t]) => `<option value="${v}" ${series === v ? "selected" : ""}>${t}</option>`).join("")}</select></label>` : '<p class="muted small">No plan: sees every board and level.</p>'}
      <div class="row" style="margin-top:8px"><button type="button" class="small" data-plansave>${saveLabel}</button></div>`;
    const keepOpen = new Set([...box.querySelectorAll("details.subset[open]")].map((d) => d.dataset.c));
    box.querySelectorAll("[data-tr]").forEach((i) => i.addEventListener("change", () => { i.checked ? tr.add(i.dataset.tr) : tr.delete(i.dataset.tr); draw(); }));
    box.querySelectorAll("[data-sb]").forEach((i) => i.addEventListener("change", () => { i.checked ? sb.add(i.dataset.sb) : sb.delete(i.dataset.sb); draw(); }));
    box.querySelectorAll("[data-un]").forEach((i) => i.addEventListener("change", () => { const c = i.dataset.un, all = [...box.querySelectorAll(`[data-un="${c}"]`)], on = all.filter((x) => x.checked).map((x) => x.value);
      if (!on.length) { i.checked = true; return; } units[c] = new Set(on); if (on.length === all.length) delete units[c]; i.closest("details").querySelector("summary .muted").textContent = units[c] ? `${on.length} of ${all.length} units` : "all units"; }));
    box.querySelectorAll("[data-tier]").forEach((bt) => bt.addEventListener("click", () => { const c = bt.dataset.c, re = new RegExp("\\(" + bt.dataset.tier + "\\)"), all = [...box.querySelectorAll(`[data-un="${c}"]`)];
      all.forEach((x) => { const p = papersOf(subjOpts().find((o) => o.c === c).t, c).find((q) => unitId(q) === x.value); x.checked = !bt.dataset.tier || re.test(p?.p || ""); });
      const on = all.filter((x) => x.checked).map((x) => x.value); if (on.length && on.length < all.length) units[c] = new Set(on); else delete units[c]; draw(); box.querySelector(`details.subset[data-c="${c}"]`)?.setAttribute("open", ""); }));
    box.querySelectorAll("[data-tg]").forEach((sl) => sl.addEventListener("change", () => { if (sl.value) targets[sl.dataset.tg] = sl.value; else delete targets[sl.dataset.tg]; }));
    box.querySelectorAll("[data-pv]").forEach((sl) => sl.addEventListener("change", () => { if (sl.value) versions[sl.dataset.pv] = sl.value; else delete versions[sl.dataset.pv]; }));
    box.querySelector("[data-series]")?.addEventListener("change", (e) => (series = e.target.value));
    void keepOpen;
    box.querySelector("[data-plansave]").addEventListener("click", () => { const tracks = [...tr]; const codes = planCodes(tracks, []), subjects = [...sb].filter((c) => codes.includes(c));
      if (!tracks.length) return onSave(null);
      const out = { tracks, subjects, codes: planCodes(tracks, subjects) };
      const u = Object.fromEntries(Object.entries(units).filter(([c]) => subjects.includes(c)).map(([c, set]) => [c, [...set]])); if (Object.keys(u).length) out.units = u;
      const tg = Object.fromEntries(Object.entries(targets).filter(([c]) => subjects.includes(c))); if (Object.keys(tg).length) out.targets = tg;
      const pv = Object.fromEntries(Object.entries(versions).filter(([c]) => subjects.includes(c))); if (Object.keys(pv).length) out.versions = pv;
      if (series) out.series = series; onSave(out); });
  };
  draw();
}

(async () => {
  const newDevice = local.get("sel", null) == null; let info = null; try { info = await (await fetch("/api/account/info")).json(); } catch {}
  if (!info?.user) { showAuth(info); return; }
  if (info.user.id !== PROFILE) { localStorage.setItem("sm:profile", JSON.stringify(info.user.id)); location.reload(); return; }
  if (info.user.mustChange) { firstPassword(info.user); return; }
  me = info.user; profiles = [me]; renderMe();
  if (me.ends) { const left = Math.ceil((me.ends - Date.now()) / DAY); if (left <= 5) setTimeout(() => toast(`Your account ends in ${left} day${left === 1 ? "" : "s"} (${dstr(me.ends)}). Ask the owner or an admin if you need more time.`, 9000), 1500); } if (!info.admin && me.plan) applyPlan(me.plan); $("accInvite").hidden = true; $("accTest").hidden = !info.admin; document.body.classList.toggle("owner", !!info.staff);
  if (!info.hasCode) setTimeout(() => toast("Tip: get a recovery code in Settings, in case you forget your password."), 4000);
  await Promise.all([loadSaved(), loadStreak()]); if (newDevice && saved.progress.length) goKey(saved.progress.at(-1).k); migrateSeen(); renderCountdown(); loadChat(); checkStatus(); updatePoints(); booted = true;
  const go = new URLSearchParams(location.search).get("go"); if (go) history.replaceState(null, "", location.pathname);   // opened from a reminder
  let back = false; try { back = !!sessionStorage.getItem("sm:open"); sessionStorage.setItem("sm:open", "1"); } catch {}   // a new visit opens on the Dashboard; a refresh stays where it was
  show(go || (back ? local.get("tab", "home") : "home")); startSync();
  loadLibFiles();
})();
}
