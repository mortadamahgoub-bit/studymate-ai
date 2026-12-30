// OpenRouter support: lets Study mate AI run on an OpenRouter key (sk-or-...), including the free models.
// OpenRouter speaks the OpenAI chat-completions format, so this converts the app's messages to that format.

export const OR_URL = process.env.OPENROUTER_URL || "https://openrouter.ai/api/v1";

// Free models (checked December 2026). vision = can read photos.
export const OR_MODELS = [
  { id: "auto", label: "Best free model for each job (recommended)", vision: true },
  { id: "z-ai/glm-5.3:free", label: "GLM 5.3 (free, strong all-rounder)", vision: false },
  { id: "nvidia/nemotron-3-ultra-550b-a55b:free", label: "Nemotron 3 Ultra (free, strong reasoning)", vision: false },
  { id: "google/gemma-4-31b-it:free", label: "Gemma 4 31B (free, reads photos)", vision: true },
  { id: "nvidia/nemotron-3.5-super-vl:free", label: "Nemotron 3.5 Super VL (free, reads photos)", vision: true },
  { id: "openrouter/free", label: "Auto: any free model that's available (reads photos)", vision: true },
];
export const OR_DEFAULT = "auto";
const TEXT_BACKUPS = ["z-ai/glm-5.3:free", "nvidia/nemotron-3-ultra-550b-a55b:free", "openrouter/free"];
const VISION_BACKUPS = ["google/gemma-4-31b-it:free", "nvidia/nemotron-3.5-super-vl:free", "openrouter/free"];

const hasImages = (messages) => messages.some((m) => Array.isArray(m.content) && m.content.some((c) => c.type === "image"));
const knownVision = (id) => OR_MODELS.find((m) => m.id === id)?.vision ?? catalogue.find((m) => m.id === id)?.vision;

// "auto" picks by job: quick chat answers, careful marking and maths, or reading photos.
// Each list is tried in order; OpenRouter moves to the next one if a model is busy or down.
const JOBS = {
  chat: ["z-ai/glm-5.3:free", "nvidia/nemotron-3-ultra-550b-a55b:free", "openrouter/free"],
  fast: ["z-ai/glm-5.3:free", "openrouter/free", "nvidia/nemotron-3-ultra-550b-a55b:free"],
  strong: ["nvidia/nemotron-3-ultra-550b-a55b:free", "z-ai/glm-5.3:free", "openrouter/free"],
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
  if (s === 402) return "That model needs OpenRouter credit. Pick a free model in Settings, or add credit at openrouter.ai.";
  if (s === 429) return "The free models are busy or you've hit OpenRouter's free limit (about 20 a minute, plus a daily cap). Wait a minute and try again, or pick another model in Settings. Adding $10 of credit on OpenRouter raises the daily cap.";
  if (s === 408 || s === 502 || s === 503) return "The free model didn't answer in time. Try again, or pick another model in Settings.";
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

// Streams the answer; onText gets each piece. Returns { finish }.
export async function streamChat(key, { model, system, messages, signal, onText, onModel, job = "chat" }) {
  return readStream(await post(key, { models: modelList(model, messages, job), messages: toOpenAI(system, messages), stream: true }, signal), onText, onModel);
}
async function readStream(r, onText, onModel) {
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
      const ch = j.choices?.[0];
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

// Structured answer: asks for JSON that follows the schema. Tries strict JSON mode first, then plain JSON.
export async function getJSON(key, { model, system, messages, schema, signal, job = "strong" }) {
  const { base, format } = jsonBody({ model, system, messages, schema, job });
  let r;
  try {
    r = await post(key, { ...base, ...format }, signal);
  } catch (e) {
    if (![400, 404, 422].includes(e.status)) throw e;
    r = await post(key, base, signal); // this model doesn't do strict JSON; the prompt still asks for it
  }
  const j = await r.json();
  if (j.error) throw new ORError(j.error.code || 502, `OpenRouter error: ${j.error.message}`);
  const text = j.choices?.[0]?.message?.content || "";
  return coerce(parseJSON(text), schema);
}
function jsonBody({ model, system, messages, schema, job }) {
  const sys = (system || "") + `\n\nReply with ONLY a JSON object (no other text, no code fences) that follows this JSON Schema exactly. Inside JSON strings write every LaTeX backslash twice, like \\\\frac.\n${JSON.stringify(schema)}`;
  return { base: { models: modelList(model, messages, job), messages: toOpenAI(sys, messages) },
    format: { response_format: { type: "json_schema", json_schema: { name: "answer", strict: true, schema } } } };
}

// For lists such as flashcards, where some items are better than none. The answer is read as it's written, so if the
// model stops, breaks or runs past the time limit, every finished item is kept. Only when nothing at all came back is it
// asked once more, starting with a different model: the free requests are limited, so never more than that.
export async function getList(key, { model, system, messages, schema, job = "fast", ms = 100000 }) {
  let last;
  for (let turn = 0; turn < 2; turn++) {
    const { base, format } = jsonBody({ model, system, messages, schema, job });
    if (turn && base.models.length > 1) base.models.push(base.models.shift());
    const body = { ...base, stream: true, reasoning: { effort: "low" } }, signal = AbortSignal.timeout(ms);   // long thinking is what makes the free models slow
    let text = "";
    try {
      let r;
      try { r = await post(key, { ...body, ...format }, signal); }
      catch (e) { if (![400, 404, 422].includes(e.status)) throw e; r = await post(key, { ...base, stream: true }, signal); }
      await readStream(r, (t) => { text += t; });
    } catch (e) { last = e.name === "TimeoutError" ? new ORError(408, "Timed out") : e; }
    if (text) try {
      const d = parseJSON(text, true), list = Object.keys(schema.properties)[0];
      const out = coerce(Array.isArray(d) ? { [list]: d } : d, schema);
      if (out[list].length) return out;
      last = new ORError(502, "The model sent an empty answer. Try again, or pick another model in Settings.", true);
    } catch (e) { last ||= e; }
    if ([401, 402, 429].includes(last?.status)) break;
  }
  throw last;
}
