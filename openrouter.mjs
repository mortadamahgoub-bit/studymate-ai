// OpenRouter support: lets Study mate AI run on an OpenRouter key (sk-or-...), including the free models.
// OpenRouter speaks the OpenAI chat-completions format, so this converts the app's messages to that format.

import { PAID_MODEL, MAX_OUT, tokensIn, priceOf } from "./paid.mjs";

export const OR_URL = process.env.OPENROUTER_URL || "https://openrouter.ai/api/v1";

// Free models (checked December 2026). vision = can read photos.
export const OR_MODELS = [
  { id: "auto", label: "Best AI for each job (recommended)", vision: true },
  { id: "z-ai/glm-5.3:free", label: "GLM 5.3 (strong all-rounder)", vision: false },
  { id: "nvidia/nemotron-3-ultra-550b-a55b:free", label: "Nemotron 3 Ultra (strong reasoning)", vision: false },
  { id: "google/gemma-4-31b-it:free", label: "Gemma 4 31B (reads photos)", vision: true },
  { id: "nvidia/nemotron-3.5-super-vl:free", label: "Nemotron 3.5 Super VL (reads photos)", vision: true },
  { id: "openrouter/free", label: "Auto: any model that's available (reads photos)", vision: true },
];
export const OR_DEFAULT = "auto";
// Super VL comes before GLM so that a second examiner on Nemotron Ultra doesn't fall back to the model that marked first.
const TEXT_BACKUPS = ["nvidia/nemotron-3.5-super-vl:free", "z-ai/glm-5.3:free", "openrouter/free"];
const VISION_BACKUPS = ["google/gemma-4-31b-it:free", "nvidia/nemotron-3.5-super-vl:free", "openrouter/free"];

const hasImages = (messages) => messages.some((m) => Array.isArray(m.content) && m.content.some((c) => c.type === "image"));
const knownVision = (id) => OR_MODELS.find((m) => m.id === id)?.vision ?? catalogue.find((m) => m.id === id)?.vision;

// "auto" picks by job: quick chat answers, careful marking and maths, or reading photos.
// Each list is tried in order; OpenRouter moves to the next one if a model is busy or down.
const JOBS = {
  chat: ["z-ai/glm-5.3:free", "nvidia/nemotron-3-ultra-550b-a55b:free", "openrouter/free"],
  fast: ["z-ai/glm-5.3:free", "nvidia/nemotron-3.5-super-vl:free", "nvidia/nemotron-3-ultra-550b-a55b:free"],
  // GLM first: on OpenRouter's own pages (30 December 2026) it answered 99.9% of requests over 3 days, Nemotron 3 Ultra about 8%.
  strong: ["z-ai/glm-5.3:free", "nvidia/nemotron-3-ultra-550b-a55b:free", "nvidia/nemotron-3.5-super-vl:free"],
  vision: VISION_BACKUPS,
};
// Free models come and go, so the list of ones OpenRouter offers right now is checked twice a day.
let live = null, liveAt = 0, catalogue = [], names = new Map();
export async function refreshFree() {
  if (Date.now() - liveAt < 12 * 3600000) return; liveAt = Date.now();
  try { const r = await fetch(OR_URL + "/models", { signal: AbortSignal.timeout(15000) }); const j = await r.json(); const ids = (j.data || []).map((m) => m.id); if (ids.length) { live = new Set(ids); readCatalogue(j.data); } else liveAt = Date.now() - 11.9 * 3600000; }
  catch { liveAt = Date.now() - 11.9 * 3600000; }   // try again in a few minutes
}
// The free chat models OpenRouter has right now, for the general chat's model list. Models that only sort, check or rank text can't chat, so they're left out.
const NOT_CHAT = /guard|safety|moderat|decider|decision|toolcall|embed|rerank|router|raven|span-|ocr|translat|lyria/i;
const tidyName = (n) => String(n || "").replace(/\s*\(free\)\s*$/i, "").trim();
function readCatalogue(data) {
  names = new Map(); const out = [];
  for (const m of data) {
    const full = tidyName(m.name || m.id), cut = full.indexOf(": "), maker = cut > 0 ? full.slice(0, cut) : "", label = cut > 0 ? full.slice(cut + 2) : full;
    names.set(m.id, label); if (m.canonical_slug && !names.has(m.canonical_slug)) names.set(m.canonical_slug, label);
    const inp = m.architecture?.input_modalities || ["text"], outp = m.architecture?.output_modalities || ["text"];
    if (!String(m.id).endsWith(":free") || m.id.startsWith("~") || NOT_CHAT.test(m.id) || !inp.includes("text") || outp.some((x) => x !== "text")) continue;
    if (m.expiration_date && new Date(m.expiration_date) < new Date()) continue;
    out.push({ id: m.id, label, maker, vision: inp.includes("image"), long: (m.context_length || 0) >= 200000 });
  }
  catalogue = out.sort((a, b) => (a.maker + a.label).localeCompare(b.maker + b.label));
}
// Used until OpenRouter's own list has been read, or if it can't be reached.
const BUILT_IN = [
  { id: "google/gemma-4-31b-it:free", label: "Gemma 4 31B", maker: "Google", vision: true },
  { id: "nvidia/nemotron-3-ultra-550b-a55b:free", label: "Nemotron 3 Ultra", maker: "NVIDIA", vision: false },
  { id: "nvidia/nemotron-3.5-super-vl:free", label: "Nemotron 3.5 Super VL", maker: "NVIDIA", vision: true },
  { id: "z-ai/glm-5.3:free", label: "GLM 5.3", maker: "Z.ai", vision: false },
];
export async function chatModels() {
  await refreshFree();
  return [{ id: "auto", label: "Auto", maker: "", vision: true }, ...(catalogue.length ? catalogue : BUILT_IN)];
}
export const modelName = (id) => names.get(id) || BUILT_IN.find((m) => m.id === id)?.label || String(id || "").split("/").pop().replace(/:free$/, "");
const offered = (id) => !live || id === "openrouter/free" || live.has(id);

// The model to ask first, plus up to two backups OpenRouter tries if that one is busy or down.
export function modelList(model, messages, job = "chat") {
  refreshFree();
  const img = hasImages(messages);
  if (!model || model === "auto" || !model.includes("/")) return [...new Set([...(JOBS[img ? "vision" : job] || JOBS.chat).filter(offered), "openrouter/free"])].slice(0, 3);
  let first = model;
  if (img && knownVision(first) === false) first = VISION_BACKUPS[0];
  const backups = first.endsWith(":free") || first === "openrouter/free" ? (img ? VISION_BACKUPS : TEXT_BACKUPS) : [];
  return [first, ...backups.filter((m) => m !== first && offered(m))].slice(0, 3);
}

// Anthropic-style messages -> OpenAI-style messages.
export function toOpenAI(system, messages) {
  const out = system ? [{ role: "system", content: system }] : [];
  for (const m of messages || []) {
    if (typeof m.content === "string") { out.push({ role: m.role, content: m.content }); continue; }
    out.push({ role: m.role, content: (m.content || []).map((c) =>
      c.type === "image" ? { type: "image_url", image_url: { url: `data:${c.source.media_type};base64,${c.source.data}` } }
        : { type: "text", text: c.text || "" }) });
  }
  return out;
}

export class ORError extends Error {
  // own: the message was written for the student, so show it instead of guessing one from the status.
  constructor(status, message, own = false) { super(message); this.status = status; this.own = own; }
}
export function orErrText(e) {
  if (e?.own) return e.message;
  const s = e?.status;
  if (s === 401) return "Your OpenRouter key was not accepted. Open Settings and paste a valid key from openrouter.ai/keys.";
  if (s === 402) return "That model needs OpenRouter credit. Pick another model in Settings, or add credit at openrouter.ai.";
  if (s === 429) return "The AI is busy or has reached its limit (about 20 a minute, plus a daily cap). Wait a minute and try again, or pick another model in Settings. Adding $10 of credit on OpenRouter raises the daily cap.";
  if (s === 408 || s === 502 || s === 503) return "The AI didn't answer in time. Try again, or pick another model in Settings.";
  if (e?.cause?.code === "ENOTFOUND" || /fetch failed/i.test(e?.message || "")) return "Couldn't reach OpenRouter. Check your internet connection.";
  return e?.message || "Something went wrong.";
}

async function post(key, body, signal) {
  const r = await fetch(OR_URL + "/chat/completions", {
    method: "POST", signal,
    headers: { "Authorization": `Bearer ${key}`, "Content-Type": "application/json", "HTTP-Referer": "http://localhost:5173", "X-Title": "Study mate AI" },
    body: JSON.stringify(body),
  });
  if (!r.ok) {
    let msg = ""; try { const j = await r.json(); msg = j.error?.message || JSON.stringify(j); } catch { msg = r.statusText; }
    throw new ORError(r.status, `OpenRouter error (${r.status}): ${msg}`);
  }
  return r;
}

// How many AI requests OpenRouter says the whole account has left today (UTC). Asking doesn't use one up.
export async function dailyLeft(key) {
  const r = await fetch(OR_URL + "/key", { headers: { "Authorization": `Bearer ${key}` }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new ORError(r.status, `OpenRouter error (${r.status})`);
  const d = (await r.json()).data?.free_model_daily_requests;
  if (![d?.limit, d?.remaining].every(Number.isFinite)) throw new ORError(502, "OpenRouter didn't say how many requests are left.");
  return { left: Math.max(0, Math.min(d.limit, d.remaining)), limit: d.limit };
}

// ---------- The paid backup ----------
// The usual models get a head start. If they fail, or haven't answered when it's over, the paid model is asked as well, and whichever
// is ready first is used while the other is stopped. If the paid model may not be used (see paid.mjs) or fails, nothing changes.
let paid = null;
export const usePaid = (p) => { paid = p; };
const ms = (name, d) => Number(process.env[name]) || d;
const WAIT = { chat: ms("PAID_WAIT_CHAT", 10000), fast: ms("PAID_WAIT_FAST", 15000), strong: ms("PAID_WAIT_STRONG", 30000) };

// Each side gets a signal that stops it, and claim(): true if it's the one being used (the first to ask is).
function withBackup(usual, backup, wait, signal) {
  if (!paid?.settings().on) return usual(signal, () => true);
  paid.warm();
  const stop = [new AbortController(), new AbortController()], sig = (i) => (signal ? AbortSignal.any([signal, stop[i].signal]) : stop[i].signal);
  let used = null, asked = false, paidOver = false, usualErr = null;
  const claim = (i) => () => { if (used === null) { used = i; stop[1 - i].abort(); } return used === i; };
  return new Promise((ok, bad) => {
    const ask = () => {
      if (asked || used !== null || signal?.aborted) return; asked = true;
      backup(sig(1), claim(1)).then((v) => { if (claim(1)()) ok(v); }, (e) => {
        if (used === 0) return;
        if (e !== NOT_NOW) console.error("  Paid AI:", e.message);
        paidOver = true; if (used === 1) bad(e); else if (usualErr) bad(usualErr);
      });
    };
    const t = setTimeout(ask, wait);
    usual(sig(0), claim(0)).then((v) => { clearTimeout(t); if (claim(0)()) ok(v); }, (e) => {
      clearTimeout(t); if (used === 1) return;
      usualErr = e; if (used === 0 || paidOver || signal?.aborted) return bad(e);
      ask();
    });
  });
}
const NOT_NOW = new Error("The paid AI can't be used now.");

// One answer from the paid model, with its cost counted. An answer that was stopped halfway is counted by its length, on the high side.
async function askPaid(key, { messages, effort, format, signal, onText, onModel }) {
  const tin = tokensIn(messages), done = await paid.take(priceOf(tin, MAX_OUT)); if (!done) throw NOT_NOW;
  let cost = null, out = 0, sent = false;
  const body = { model: PAID_MODEL, messages, stream: true, max_tokens: MAX_OUT, reasoning: { effort } };
  try {
    signal?.throwIfAborted();
    let r; sent = true;
    try { r = await post(key, format ? { ...body, ...format } : body, signal); }
    catch (e) { if (e.status) sent = false; if (!format || ![400, 422].includes(e.status)) throw e; sent = true; r = await post(key, body, signal).catch((x) => { if (x.status) sent = false; throw x; }); }
    return await readStream(r, (t) => { out += t.length; onText(t); }, onModel, (n) => { out += n; }, (c) => { cost = c; });
  } finally { done(cost ?? (sent ? priceOf(tin, out / 2) : 0)); }
}

// Streams the answer; onText gets each piece. Returns { finish }.
export async function streamChat(key, { model, system, messages, signal, onText, onModel, job = "chat", effort = "low" }) {
  const msgs = toOpenAI(system, messages);
  // Only the side whose first words arrive first is shown, so the two never mix.
  const shown = (claim) => { let name = ""; return { onModel: (m) => { name = m; }, onText: (t) => { if (!claim()) return; if (name) { onModel?.(name); name = ""; } onText(t); } }; };
  return withBackup(
    async (sig, claim) => { const s = shown(claim); return readStream(await post(key, { models: modelList(model, messages, job), messages: msgs, stream: true }, sig), s.onText, s.onModel); },
    (sig, claim) => askPaid(key, { messages: msgs, effort, signal: sig, ...shown(claim) }), WAIT[job] || WAIT.chat, signal);
}
async function readStream(r, onText, onModel, onThink, onCost) {
  const dec = new TextDecoder(); let buf = "", finish = null, any = false;
  for await (const chunk of r.body) {
    buf += dec.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line.startsWith("data:")) continue; // ": OPENROUTER PROCESSING" keep-alives
      const data = line.slice(5).trim(); if (data === "[DONE]") continue;
      let j; try { j = JSON.parse(data); } catch { continue; }
      if (j.error) throw new ORError(j.error.code || 502, `OpenRouter error: ${j.error.message || "the model stopped"}`);
      if (Number.isFinite(j.usage?.cost)) onCost?.(j.usage.cost);
      const ch = j.choices?.[0];
      if (ch?.delta?.reasoning || ch?.delta?.reasoning_details?.length) onThink?.((ch.delta.reasoning || "").length);
      if (ch?.delta?.content) { if (!any && j.model) onModel?.(j.model); any = true; onText(ch.delta.content); }
      if (ch?.finish_reason) finish = ch.finish_reason;
    }
  }
  if (!any) throw new ORError(502, "The model sent an empty answer. Try again, or pick another model in Settings.", true);
  return { finish };
}

// LaTeX commands that begin like a JSON escape: "\times" would otherwise turn into a tab and "imes".
const TEX = "times|theta|tau|text\\w*|tan|tanh|tfrac|therefore|to|triangle\\w*|frac|beta|bar|begin|binom|boxed|big\\w*|bullet|bf|boldsymbol|because|forall|rho|right\\w*|rm|rangle|Rightarrow|neq|nabla|not|notin";
const ESC = new RegExp(`\\\\(\\\\|["/]|u[0-9a-fA-F]{4}|(?:${TEX})(?![a-zA-Z])|[bfnrt]|)`, "g");
const fixEscapes = (t) => t.replace(ESC, (m, x) => (x === "" || (x.length > 1 && !/^u[0-9a-fA-F]{4}$/.test(x)) ? "\\\\" + x : m));

// Rebuilds JSON that has line breaks inside its strings. With partial, an answer that was cut off keeps every finished item.
function rebuild(t, partial) {
  let out = "", str = false, safe = null; const stack = [];
  for (let i = t.search(/[{[]/); i >= 0 && i < t.length; i++) {
    const c = t[i];
    if (str) {
      if (c === "\\") { out += c + (t[++i] ?? ""); continue; }
      if (c === '"') str = false;
      out += c < " " ? (c === "\n" ? "\\n" : c === "\t" ? "\\t" : "") : c; continue;
    }
    out += c;
    if (c === '"') str = true;
    else if (c === "{" || c === "[") stack.push(c === "{" ? "}" : "]");
    else if (c === "}" || c === "]") { stack.pop(); if (!stack.length) return out; safe = out + [...stack].reverse().join(""); }
  }
  return partial ? safe : null;
}

// Pull a JSON object out of a reply that may have extra words or ``` fences around it.
export function parseJSON(text, partial = false) {
  const t = fixEscapes(String(text || "").replace(/^\s*<think>[\s\S]*?<\/think>/, "").replace(/^\s*```(?:json)?/i, "").replace(/```\s*$/, "").trim());
  try { return JSON.parse(t); } catch {}
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch {} }
  try { const r = rebuild(t, partial); if (r) return JSON.parse(r); } catch {}
  throw new ORError(502, "The model's answer wasn't in the right format. Try again, or pick a stronger model in Settings.", true);
}

// Fill in anything the schema requires that a weaker model left out, so the app never breaks on a missing field.
export function coerce(v, s) {
  if (!s) return v;
  const t = s.type;
  if (t === "object") {
    const o = v && typeof v === "object" && !Array.isArray(v) ? v : {};
    for (const [k, sub] of Object.entries(s.properties || {})) o[k] = coerce(o[k], sub);
    return o;
  }
  if (t === "array") return Array.isArray(v) ? v.map((x) => coerce(x, s.items)) : [];
  if (t === "number" || t === "integer") { const n = Number(v); return Number.isFinite(n) ? (t === "integer" ? Math.round(n) : n) : 0; }
  if (t === "boolean") return !!v;
  if (t === "string") { const x = v == null ? "" : typeof v === "string" ? v : JSON.stringify(v); return s.enum && !s.enum.includes(x) ? s.enum[0] : x; }
  return v;
}

// Structured answer: asks for JSON that follows the schema. Tries strict JSON mode first. If the model times out, breaks or
// answers in the wrong form, it's asked once more as plain text, starting with a different model.
export async function getJSON(key, { model, system, messages, schema, signal, job = "strong" }) {
  const sys = (system || "") + `\n\nReply with ONLY a JSON object (no other text, no code fences) that follows this JSON Schema exactly. Inside JSON strings write every LaTeX backslash twice, like \\\\frac.\n${JSON.stringify(schema)}`;
  const base = { models: modelList(model, messages, job), messages: toOpenAI(sys, messages) };
  const format = { response_format: { type: "json_schema", json_schema: { name: "answer", strict: true, schema } } };
  // Left alone, GLM 5.3 thinks as hard as it can ("max"), which can take minutes. High is plenty for marking, low for quick jobs.
  let think = { reasoning: { effort: job === "fast" ? "low" : "high" } };
  const ask = (turn) => async (sig) => {
    const j = await (await post(key, turn ? { ...base, ...think, models: turnOf(base.models) } : { ...base, ...think, ...format }, sig)).json();
    if (j.error) throw new ORError(j.error.code || 502, `OpenRouter error: ${j.error.message}`);
    return coerce(parseJSON(j.choices?.[0]?.message?.content || ""), schema);
  };
  const backup = async (sig) => {
    let text = ""; await askPaid(key, { messages: base.messages, effort: job === "fast" ? "low" : "medium", format, signal: sig, onText: (t) => { text += t; } });
    return coerce(parseJSON(text), schema);
  };
  for (let turn = 0; ; turn++) {
    try { return await (turn ? ask(1)(signal) : withBackup(ask(0), backup, WAIT[job] || WAIT.strong, signal)); } catch (e) { if (turn || ![400, 404, 408, 422, 502, 503].includes(e.status)) throw e; if ([400, 422].includes(e.status)) think = {}; console.error("  AI:", e.message, "- trying another model"); }
  }
}
const turnOf = (l) => (l.length > 1 ? [...l.slice(1), l[0]] : l);

// Reads flashcards written as plain text: "FRONT: …" and "BACK: …". With cut, the last card may be half written, so it's left out.
export function readCards(text, cut = false) {
  const t = String(text || "").replace(/^\s*<think>[\s\S]*?<\/think>/, "");
  const names = /^\W*(?:\d+\W+)?front\W*:/im.test(t) ? "front|back" : "q|a|question|answer";
  const mark = new RegExp(`^[ \\t>*#-]*(?:\\d+[.)][ \\t]*)?(?:card[ \\t]*\\d+[ \\t]*[:.)-]?[ \\t]*)?\\**(${names})\\**[ \\t]*:\\**[ \\t]*`, "gim"), bits = [...t.matchAll(mark)], cards = [];
  bits.forEach((m, i) => {
    const v = t.slice(m.index + m[0].length, bits[i + 1]?.index ?? t.length).replace(/(\n\s*(-{3,}|\*{3,}|```|#*\s*\**card\s*\d+[^\w\n]*|\d+[.)]))+\s*$/i, "").trim();
    if (/^[fq]/i.test(m[1])) cards.push({ front: v, back: "" }); else if (cards.length && !cards.at(-1).back) cards.at(-1).back = v;
  });
  if (cut) cards.pop();
  const ok = cards.filter((c) => c.front && c.back); if (ok.length) return ok;
  try { const d = parseJSON(t, true), l = Array.isArray(d) ? d : d.cards; return (Array.isArray(l) ? l : []).filter((c) => c?.front && c?.back).map((c) => ({ front: String(c.front), back: String(c.back) })); } catch { return []; }
}
// Flashcards are asked for the way a chat message is: plain text, no strict format, light thinking, read as they're written.
// Whatever is finished when the model stops, breaks or runs out of time is kept. Only when there's no card at all is it asked
// once more, starting with a quick model: requests are limited, so never more than that.
const QUICK = ["nvidia/nemotron-3.5-lightning:free", "nvidia/nemotron-3.5-super-vl:free", "openrouter/free"];
export async function getCards(key, { model, system, messages, start = 75000, total = 150000 }) {
  const sys = (system || "") + "\n\nWrite ONLY the flashcards, as plain text, with no introduction, numbering or JSON. Start straight away. Use exactly this form for each card, with an empty line between cards:\nFRONT: the prompt or question\nBACK: the answer";
  const msgs = toOpenAI(sys, messages);
  const ask = (turn) => async (outer) => {
    const ac = new AbortController(), t0 = Date.now(), late = () => ac.abort(new ORError(408, "too slow"));
    let text = "", thinking = false, err = null, t1 = setTimeout(late, start); const t2 = setTimeout(late, total);
    const models = turn ? [...new Set([...QUICK.filter(offered), "openrouter/free"])].slice(0, 3) : modelList(model, messages, "fast");
    const body = { models, messages: msgs, stream: true };
    const quit = () => ac.abort(outer.reason); outer?.addEventListener("abort", quit); if (outer?.aborted) quit();
    try {
      let r;
      try { r = await post(key, turn ? body : { ...body, reasoning: { effort: "low" } }, ac.signal); }   // the second try is exactly like a chat message
      catch (e) { if (![400, 422].includes(e.status)) throw e; r = await post(key, body, ac.signal); }
      await readStream(r, (t) => { clearTimeout(t1); text += t; }, null, () => { thinking = true; });
    } catch (e) { err = ac.signal.aborted ? ac.signal.reason : e; }
    finally { clearTimeout(t1); clearTimeout(t2); outer?.removeEventListener("abort", quit); }
    if (outer?.aborted) throw outer.reason;
    const cards = readCards(text, !!err); if (cards.length) return { cards };
    const secs = Math.round((Date.now() - t0) / 1000);
    const last = !err ? new ORError(502, "The AI answered, but not in the form of cards. Try again.", true)
      : err.status === 408 ? new ORError(408, thinking ? `The AI was still thinking after ${secs} seconds. Try fewer cards or a smaller topic.` : `The AI models were too busy to answer (waited ${secs} seconds). Try again in a few minutes.`, true) : err;
    console.error(`  AI cards, try ${turn + 1}: ${err?.status || ""} ${err?.message || "no cards in the answer"} after ${secs}s, thinking: ${thinking}, ${text.length} characters, asked ${models[0]}`);
    throw Object.assign(last, { stop: [401, 402, 429].includes(err?.status) });
  };
  const backup = async (sig) => {
    let text = ""; await askPaid(key, { messages: msgs, effort: "low", signal: sig, onText: (t) => { text += t; } });
    const cards = readCards(text); if (!cards.length) throw new ORError(502, "no cards in the answer"); return { cards };
  };
  try { return await withBackup(ask(0), backup, WAIT.fast); } catch (e) { if (e.stop) throw e; return ask(1)(); }
}
