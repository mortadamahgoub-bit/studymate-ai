// Newer JavaScript features the paper viewer (pdf.js) needs, added only where a phone or browser doesn't have them yet
// (for example iPhones before iOS 18.4). Without these, no question picture could be drawn on them.
const add = (o, k, f) => { if (o && !(k in o)) Object.defineProperty(o, k, { value: f, writable: true, configurable: true }); };
const IP = Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]()));
if (!globalThis.Iterator) { const I = function Iterator() {}; I.prototype = IP; add(globalThis, "Iterator", I); }
add(IP, "map", function* (f) { let i = 0; for (const v of this) yield f(v, i++); });
add(IP, "filter", function* (f) { let i = 0; for (const v of this) if (f(v, i++)) yield v; });
add(IP, "take", function* (n) { if (n > 0) for (const v of this) { yield v; if (--n <= 0) return; } });
add(IP, "drop", function* (n) { for (const v of this) if (n-- <= 0) yield v; });
add(IP, "flatMap", function* (f) { let i = 0; for (const v of this) yield* f(v, i++); });
add(IP, "toArray", function () { return [...this]; });
add(IP, "forEach", function (f) { let i = 0; for (const v of this) f(v, i++); });
add(IP, "some", function (f) { let i = 0; for (const v of this) if (f(v, i++)) return true; return false; });
add(IP, "every", function (f) { let i = 0; for (const v of this) if (!f(v, i++)) return false; return true; });
add(IP, "find", function (f) { let i = 0; for (const v of this) if (f(v, i++)) return v; });
add(IP, "reduce", function (f, ...a) { return [...this].reduce(f, ...a); });
add(Promise, "withResolvers", function () { let resolve, reject; const promise = new this((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; });
add(Promise, "try", function (f, ...a) { return new this((ok) => ok(f(...a))); });
add(Math, "sumPrecise", (l) => { let s = 0, c = 0; for (const x of l) { const t = s + x; c += Math.abs(s) >= Math.abs(x) ? s - t + x : x - t + s; s = t; } return s + c; });
for (const M of [Map, WeakMap]) {
  add(M.prototype, "getOrInsertComputed", function (k, f) { if (!this.has(k)) this.set(k, f(k)); return this.get(k); });
  add(M.prototype, "getOrInsert", function (k, v) { if (!this.has(k)) this.set(k, v); return this.get(k); });
}
add(Uint8Array, "fromBase64", (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));
add(Uint8Array.prototype, "toBase64", function () { let s = ""; for (let i = 0; i < this.length; i += 8192) s += String.fromCharCode(...this.subarray(i, i + 8192)); return btoa(s); });
add(Uint8Array.prototype, "toHex", function () { let s = ""; for (const b of this) s += b.toString(16).padStart(2, "0"); return s; });
add(Uint8Array, "fromHex", (s) => Uint8Array.from(s.match(/../g) || [], (h) => parseInt(h, 16)));
add(URL, "parse", (u, b) => { try { return new URL(u, b); } catch { return null; } });
for (const T of [globalThis.Response, globalThis.Blob]) add(T?.prototype, "bytes", async function () { return new Uint8Array(await this.arrayBuffer()); });
add(Set.prototype, "intersection", function (o) { return new Set([...this].filter((x) => o.has(x))); });
add(Set.prototype, "union", function (o) { return new Set([...this, ...o.keys()]); });
add(Set.prototype, "difference", function (o) { return new Set([...this].filter((x) => !o.has(x))); });
add(Set.prototype, "isSubsetOf", function (o) { return [...this].every((x) => o.has(x)); });
if (globalThis.AbortSignal) add(AbortSignal, "any", (l) => { const c = new AbortController(); for (const s of l) { if (s.aborted) { c.abort(s.reason); break; } s.addEventListener("abort", () => c.abort(s.reason), { once: true, signal: c.signal }); } return c.signal; });
