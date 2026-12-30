// Student accounts: each student signs in with a username and password.
// Accounts live in data/profiles.json (the same list as the student profiles, so old progress carries over).
// Passwords are stored only as salted scrypt hashes. Sign-ins are kept in data/sessions.json.
import crypto from "node:crypto";
import { isLocal } from "./extras.mjs";

const COOKIE = "sm_sess", DAYS = 60;
const USER_RE = /^[a-z0-9._-]{3,24}$/;

export function createAccounts(store, getInvite, secure) {
  const readList = () => { const v = store.get("profiles.json"); return Array.isArray(v) && v.length ? v : [{ id: "main", name: "Me" }]; };
  const writeList = (l) => store.set("profiles.json", l);
  let sessions = store.get("sessions.json") || {};
  const saveSessions = () => { const now = Date.now(); for (const [t, s] of Object.entries(sessions)) if (s.exp < now) delete sessions[t]; store.set("sessions.json", sessions); };
  const fails = new Map();

  const hash = (pw, salt) => crypto.scryptSync(String(pw), salt, 32).toString("hex");
  const OWNER = String(process.env.ADMIN_USER || "").trim().toLowerCase();
  // Accounts made on the Users page can have an end date. Admins and the owner never run out.
  const endsOf = (p) => (p.ends && p.role !== "admin" && !(OWNER && p.user === OWNER) ? p.ends : null);
  const ended = (p) => { const e = endsOf(p); return !!e && Date.now() >= e; };
  const day = (t) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const pub = (p) => ({ id: p.id, name: p.name, user: p.user || null, plan: p.plan || null, role: p.role === "admin" ? "admin" : "student", ends: endsOf(p), lenDays: p.lenDays && !p.ends ? p.lenDays : null, started: p.started || null, mustChange: !!p.mustChange });
  // End of the day that is `days` after `t`, in the owner's time zone (tz = minutes from getTimezoneOffset).
  const endAfter = (t, days, tz) => { const off = (Number(tz) || 0) * 60000, D = 86400000; return Math.floor((t - off) / D) * D + days * D + D - 1 + off; };
  // A study plan limits a student to some boards/levels (and optionally subjects). Checked strictly, since it comes from the owner's page or a signed invite link.
  const CODE_RE = /^[A-Za-z0-9]{3,6}$/;
  function cleanPlan(v) {
    if (!v || typeof v !== "object") return null;
    const tracks = (Array.isArray(v.tracks) ? v.tracks : []).map(String).filter((t) => /^[a-z]{2,12}\/[a-z]{2,12}$/.test(t)).slice(0, 8);
    const subjects = (Array.isArray(v.subjects) ? v.subjects : []).map(String).filter((c) => CODE_RE.test(c)).slice(0, 60);
    const codes = (Array.isArray(v.codes) ? v.codes : []).map(String).filter((c) => CODE_RE.test(c)).slice(0, 300);
    if (!tracks.length) return null;
    const out = { tracks, subjects, codes };
    // Optional per-subject settings: which units/papers (by their short name, e.g. "Unit 1" or "Paper 4"), a target grade, and the exam series.
    const units = {}; for (const [c, l] of Object.entries(v.units && typeof v.units === "object" ? v.units : {}).slice(0, 60)) if (codes.includes(c) && Array.isArray(l)) { const u = l.map(String).filter((x) => /^[A-Za-z0-9 ]{1,20}$/.test(x)).slice(0, 20); if (u.length) units[c] = u; }
    const targets = {}; for (const [c, g] of Object.entries(v.targets && typeof v.targets === "object" ? v.targets : {}).slice(0, 60)) if (codes.includes(c) && /^(A\*|A|B|C|D|E|[1-9])$/.test(String(g))) targets[c] = String(g);
    // Optional paper version per Pearson International GCSE subject: "R" (regional papers, offered in some countries) or "std". Shown first, never hiding the others.
    const versions = {}; for (const [c, x] of Object.entries(v.versions && typeof v.versions === "object" ? v.versions : {}).slice(0, 60)) if (codes.includes(c) && (x === "R" || x === "std")) versions[c] = x;
    if (Object.keys(units).length) out.units = units; if (Object.keys(targets).length) out.targets = targets; if (Object.keys(versions).length) out.versions = versions;
    if (/^20\d\d-(01|03|05|06|10|11)$/.test(String(v.series || ""))) out.series = String(v.series);
    return out;
  }
  let secret = store.get("secret.json")?.k; if (!secret) { secret = crypto.randomBytes(32).toString("hex"); store.set("secret.json", { k: secret }); }
  const sign = (s) => crypto.createHmac("sha256", secret).update(s).digest("base64url");
  const planToken = (plan) => { const body = Buffer.from(JSON.stringify(cleanPlan(plan))).toString("base64url"); return body + "." + sign(body); };
  function readToken(t) {
    const [body, sig] = String(t || "").split("."); if (!body || !sig) return null;
    const want = sign(body); if (sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
    try { return cleanPlan(JSON.parse(Buffer.from(body, "base64url").toString())); } catch { return null; }
  }
  const th = (t) => crypto.createHash("sha256").update(t).digest("hex"); // only a hash of each sign-in token is saved
  const tokenOf = (req) => (String(req.headers.cookie || "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([a-f0-9]{64})`)) || [])[1];
  function who(req) {
    const t = tokenOf(req), s = t && sessions[th(t)];
    if (!s || s.exp < Date.now()) return null;
    const p = readList().find((x) => x.id === s.id && x.hash);
    if (!p || p.paused || ended(p)) return null;
    if (!p.seen || Date.now() - p.seen > 10 * 60000) { const l = readList(), q = l.find((x) => x.id === p.id); q.seen = Date.now(); writeList(l); }   // "last active", saved at most every 10 minutes
    return pub(p);
  }
  function startSession(res, id) {
    const t = crypto.randomBytes(32).toString("hex");
    sessions[th(t)] = { id, exp: Date.now() + DAYS * 86400000 }; saveSessions();
    res.setHeader("Set-Cookie", `${COOKIE}=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${DAYS * 86400}${secure ? "; Secure" : ""}`);
  }
  function endSessions(id, keepToken) { const keep = keepToken && th(keepToken); for (const [t, s] of Object.entries(sessions)) if (s.id === id && t !== keep) delete sessions[t]; saveSessions(); }
  // New and changed passwords need 8 characters. Older accounts with shorter passwords can still sign in.
  const checkPw = (pw) => (String(pw || "").length < 8 ? "Use a password with at least 8 characters." : String(pw).length > 200 ? "That password is too long." : null);
  // Recovery codes: shown once, stored only as a salted hash, and each one works once.
  const ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const normCode = (c) => String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  function newCode(p) {
    const raw = Array.from(crypto.randomBytes(16), (b) => ABC[b % 32]).join("");
    p.rsalt = crypto.randomBytes(16).toString("hex"); p.rhash = hash(raw, p.rsalt);
    return raw.match(/.{4}/g).join("-");
  }
  // Online, every request comes through the host's proxy, which adds the real address as the last X-Forwarded-For entry.
  const ipOf = (req) => (secure ? String(req.headers["x-forwarded-for"] || "").split(",").pop().trim() : "") || req.socket.remoteAddress || "?";
  const limited = (key, max, ms) => { const f = fails.get(key); return !!f && f.n >= max && Date.now() - f.t < ms; };
  const tooMany = (req, user) => limited("ip:" + ipOf(req), 10, 10 * 60000) || (!!user && limited("user:" + user, 10, 15 * 60000));
  const bump = (key) => { const f = fails.get(key); fails.set(key, { n: (f && Date.now() - f.t < 15 * 60000 ? f.n : 0) + 1, t: Date.now() }); if (fails.size > 20000) fails.clear(); };
  const failed = (req, user) => { bump("ip:" + ipOf(req)); if (user) bump("user:" + user); };

  return {
    who,
    // What the sign-in page needs to know. Students without a password yet (from before accounts) can only be claimed on the PC.
    info(req) {
      const l = readList(), local = isLocal(req);
      const t = tokenOf(req), s = t && sessions[th(t)], mine = s && l.find((x) => x.id === s.id && x.hash);
      return { user: who(req), hasAccounts: l.some((p) => p.hash), unclaimed: local ? l.filter((p) => !p.hash).map(pub) : [], local, inviteNeeded: !local, online: !!secure,
        signupOpen: local || (!!OWNER && !l.some((p) => p.user === OWNER && p.hash)), ended: mine && ended(mine) ? day(endsOf(mine)) : null };
    },
    signup(req, res, b) {
      const name = String(b.name || "").trim().slice(0, 40), user = String(b.user || "").trim().toLowerCase();
      if (!name) return { error: "Type your name.", field: "name" };
      if (!USER_RE.test(user)) return { error: "Usernames are 3 to 24 letters or numbers (dots, dashes and _ are fine, no spaces).", field: "user" };
      const e = checkPw(b.password); if (e) return { error: e, field: "password" };
      if (!isLocal(req)) {             // from a phone or the internet: only the owner's own first account (with the invite code). Students get accounts from the Users page.
        if (!OWNER || user !== OWNER || readList().some((p) => p.user === OWNER && p.hash)) return { error: "You can't make an account yourself. Ask the owner of the app or an admin to make one for you." };
        if (tooMany(req)) return { error: "Too many wrong tries. Wait 10 minutes and try again." };
        const inv = String(getInvite() || ""), g = String(b.invite || "").trim();
        if (!inv) return { error: "New sign-ups are closed. Ask the owner of the app for an invite code.", field: "invite" };
        if (g.length !== inv.length || !crypto.timingSafeEqual(Buffer.from(g), Buffer.from(inv))) { failed(req); return { error: "That invite code is wrong.", field: "invite" }; }
      }
      const l = readList();
      if (l.some((p) => p.user === user)) return { error: "That username is taken. Try another.", field: "user" };
      let p;
      if (b.claim) {
        if (!isLocal(req)) return { error: "Keeping old progress can only be done on the computer that runs the app." };
        p = l.find((x) => x.id === b.claim && !x.hash); if (!p) return { error: "That student already has an account. Sign in instead." };
      } else { p = { id: "s" + crypto.randomBytes(5).toString("hex") }; l.push(p); }
      const salt = crypto.randomBytes(16).toString("hex");
      Object.assign(p, { name, user, salt, hash: hash(b.password, salt), joined: Date.now() });
      const plan = readToken(b.planToken); if (plan) p.plan = plan;
      const code = newCode(p);
      writeList(l); startSession(res, p.id);
      return { ok: true, user: pub(p), code };
    },
    login(req, res, b) {
      const user = String(b.user || "").trim().toLowerCase();
      if (tooMany(req, user)) return { error: "Too many wrong tries. Wait 15 minutes and try again." };
      const p = readList().find((x) => x.user === user && x.hash);
      const ok = p && crypto.timingSafeEqual(Buffer.from(hash(b.password || "", p.salt), "hex"), Buffer.from(p.hash, "hex"));
      if (!ok) { failed(req, user); return { error: "Wrong username or password.", field: "password" }; }
      if (p.paused) return { error: "Your access is paused. Ask the owner of the app.", field: "password" };
      if (!p.started) { const l = readList(), q = l.find((x) => x.id === p.id); q.started = Date.now(); if (q.lenDays && !q.ends) { q.ends = endAfter(q.started, q.lenDays, q.tz); delete q.lenDays; } writeList(l); Object.assign(p, q); }
      if (ended(p)) return { error: `Your account ended on ${day(endsOf(p))}. Ask the owner of the app or an admin to extend it. Your progress is kept.`, field: "password", ended: true };
      fails.delete("user:" + user); startSession(res, p.id);
      return { ok: true, user: pub(p) };
    },
    logout(req, res) { const t = tokenOf(req); if (t) { delete sessions[th(t)]; saveSessions(); } res.setHeader("Set-Cookie", `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`); return { ok: true }; },
    rename(req, b) {
      const me = who(req), name = String(b.name || "").trim().slice(0, 40); if (!me || !name) return { error: "Type a name." };
      const l = readList(); l.find((x) => x.id === me.id).name = name; writeList(l); return { ok: true };
    },
    password(req, b) {
      const me = who(req); if (!me) return { error: "Sign in first." };
      const l = readList(), p = l.find((x) => x.id === me.id);
      if (tooMany(req, p.user)) return { error: "Too many wrong tries. Wait 15 minutes and try again." };
      if (hash(b.old || "", p.salt) !== p.hash) { failed(req, p.user); return { error: "Your current password is wrong.", field: "old" }; }
      const e = checkPw(b.password); if (e) return { error: e };
      if (b.password === b.old) return { error: "Choose a new password, not the one you were given.", field: "password" };
      p.salt = crypto.randomBytes(16).toString("hex"); p.hash = hash(b.password, p.salt); delete p.mustChange; writeList(l); endSessions(p.id, tokenOf(req));
      return { ok: true };
    },
    // Forgot password: username + recovery code + new password. Counts as a sign-in attempt for the rate limits.
    recover(req, res, b) {
      const user = String(b.user || "").trim().toLowerCase();
      if (tooMany(req, user)) return { error: "Too many wrong tries. Wait 15 minutes and try again." };
      const e = checkPw(b.password); if (e) return { error: e, field: "password" };
      const l = readList(), p = l.find((x) => x.user === user && x.hash), g = normCode(b.code);
      const ok = p && p.rhash && g.length === 16 && crypto.timingSafeEqual(Buffer.from(hash(g, p.rsalt), "hex"), Buffer.from(p.rhash, "hex"));
      if (!ok) { failed(req, user); return { error: "That username and recovery code don't match.", field: "code" }; }
      p.salt = crypto.randomBytes(16).toString("hex"); p.hash = hash(b.password, p.salt);
      const code = newCode(p);                        // the old code is used up
      writeList(l); endSessions(p.id); fails.delete("user:" + user); startSession(res, p.id);
      return { ok: true, user: pub(p), code };
    },
    // Signed in: get a (new) recovery code. Needs the password, and replaces any old code.
    newCode(req, b) {
      const me = who(req); if (!me) return { error: "Sign in first." };
      const l = readList(), p = l.find((x) => x.id === me.id);
      if (tooMany(req, p.user)) return { error: "Too many wrong tries. Wait 15 minutes and try again." };
      if (hash(b.password || "", p.salt) !== p.hash) { failed(req, p.user); return { error: "Wrong password.", field: "password" }; }
      const code = newCode(p); writeList(l); return { ok: true, code };
    },
    hasCode(req) { const me = who(req); const p = me && readList().find((x) => x.id === me.id); return !!p?.rhash; },
    // Owner only (checked in server.mjs): details for the Users page. Never includes password hashes or recovery codes.
    admin() { return readList().filter((p) => p.hash).map((p) => ({ ...pub(p), ended: ended(p), joined: p.joined || null, seen: p.seen || null, paused: !!p.paused, hasCode: !!p.rhash, sessions: Object.values(sessions).filter((x) => x.id === p.id && x.exp > Date.now()).length })); },
    setPaused(id, on) { const l = readList(), p = l.find((x) => x.id === id && x.hash); if (!p) return { error: "No such account." }; p.paused = !!on; writeList(l); if (on) endSessions(id); return { ok: true }; },
    setPlan(id, plan) { const l = readList(), p = l.find((x) => x.id === id && x.hash); if (!p) return { error: "No such account." }; const c = cleanPlan(plan); if (c) p.plan = c; else delete p.plan; writeList(l); return { ok: true, plan: c }; },
    planToken: (plan) => (cleanPlan(plan) ? planToken(plan) : ""),
    signOutAll(id) { endSessions(id); return { ok: true }; },
    removeById(id) { const l = readList(), p = l.find((x) => x.id === id && x.hash); if (!p) return { error: "No such account." };
      if (p.id === "main") { delete p.user; delete p.salt; delete p.hash; delete p.rhash; delete p.rsalt; } else l.splice(l.indexOf(p), 1); writeList(l); endSessions(id); return { ok: true }; },
    // ---- Users page lock: the owner opens the page with a separate page password (admins don't need it).
    // Only a salted hash is kept. An unlock lasts 30 minutes from the last use, and only on the device (sign-in) that unlocked it.
    lockSet: () => !!store.get("ownerlock.json")?.hash,
    isUnlocked(req) { const t = tokenOf(req), s = t && sessions[th(t)]; if (!s || !(s.unlock > Date.now())) return false; s.unlock = Date.now() + 30 * 60000; return true; },
    unlock(req, pw) {
      const me = who(req); if (!me) return { error: "Sign in first." };
      if (tooMany(req, "lock:" + me.id)) return { error: "Too many wrong tries. Wait 15 minutes and try again." };
      const L = store.get("ownerlock.json"); if (!L?.hash) return { error: "No page password yet.", needSet: true };
      const ok = crypto.timingSafeEqual(Buffer.from(hash(pw || "", L.salt), "hex"), Buffer.from(L.hash, "hex"));
      if (!ok) { failed(req, "lock:" + me.id); return { error: "Wrong page password.", field: "password" }; }
      const s = sessions[th(tokenOf(req))]; s.unlock = Date.now() + 30 * 60000; saveSessions(); return { ok: true };
    },
    lock(req) { const t = tokenOf(req), s = t && sessions[th(t)]; if (s) { delete s.unlock; saveSessions(); } return { ok: true }; },
    // Set the page password: the first time with the owner's own account password; later with the old page password,
    // or with the owner's recovery code if they've forgotten it (the code is then used up and a new one is given).
    setLock(req, b) {
      const me = who(req); if (!me) return { error: "Sign in first." };
      if (tooMany(req, "lock:" + me.id)) return { error: "Too many wrong tries. Wait 15 minutes and try again." };
      const e = checkPw(b.password); if (e) return { error: e, field: "password" };
      const l = readList(), p = l.find((x) => x.id === me.id), L = store.get("ownerlock.json");
      let code;
      if (!L?.hash) { if (hash(b.account || "", p.salt) !== p.hash) { failed(req, "lock:" + me.id); return { error: "Your account password is wrong.", field: "account" }; } }
      else if (b.old) { if (hash(b.old, L.salt) !== L.hash) { failed(req, "lock:" + me.id); return { error: "The current page password is wrong.", field: "old" }; } }
      else if (b.code) { const g = normCode(b.code); if (!p.rhash || g.length !== 16 || hash(g, p.rsalt) !== p.rhash) { failed(req, "lock:" + me.id); return { error: "That recovery code is wrong.", field: "code" }; } }
      else return { error: "Type the current page password, or your recovery code." };
      if (b.password === b.account || hash(b.password, p.salt) === p.hash) return { error: "Use a different password from your account password.", field: "password" };
      if (L?.hash && !b.old) { code = newCode(p); writeList(l); }        // only now, with nothing left to refuse, is the recovery code used up
      const salt = crypto.randomBytes(16).toString("hex"); store.set("ownerlock.json", { salt, hash: hash(b.password, salt), d: Date.now() });
      for (const s of Object.values(sessions)) delete s.unlock;           // every device has to unlock again with the new one
      const s = sessions[th(tokenOf(req))]; s.unlock = Date.now() + 30 * 60000; saveSessions();
      return { ok: true, code };
    },
    // Owner and admins make student accounts. The temporary password is shown once; the student must change it at first sign-in.
    create(b) {
      const name = String(b.name || "").trim().slice(0, 40), user = String(b.user || "").trim().toLowerCase();
      if (!name) return { error: "Type the student's name.", field: "name" };
      if (!USER_RE.test(user)) return { error: "Usernames are 3 to 24 letters or numbers (dots, dashes and _ are fine, no spaces).", field: "user" };
      const days = b.days === "" || b.days == null ? 30 : Math.round(Number(b.days)), endAt = Number(b.endAt) || 0;
      if (endAt) { if (endAt < Date.now() || endAt > Date.now() + 3650 * 86400000) return { error: "Pick an end date in the future.", field: "days" }; }
      else if (!Number.isFinite(days) || days < 0 || days > 3650) return { error: "Length is 1 to 3650 days, or 0 for no end date.", field: "days" };
      const l = readList(); if (l.some((p) => p.user === user)) return { error: "That username is taken. Try another.", field: "user" };
      const temp = Array.from(crypto.randomBytes(10), (x) => ABC[x % 32]).join("").toLowerCase();
      const salt = crypto.randomBytes(16).toString("hex"), p = { id: "s" + crypto.randomBytes(5).toString("hex"), name, user, salt, hash: hash(temp, salt), joined: Date.now(), mustChange: true };
      if (endAt) p.ends = endAt; else if (days) { p.lenDays = days; p.tz = Math.max(-900, Math.min(900, Number(b.tz) || 0)); }   // days count from the first sign-in
      const plan = cleanPlan(b.plan); if (plan) p.plan = plan;
      l.push(p); writeList(l); return { ok: true, id: p.id, user, password: temp, ends: p.ends || null, lenDays: p.lenDays || null };
    },
    // Extend by some days (from today if it already ended), or clear the end date with days = 0.
    extend(id, days) {
      const l = readList(), p = l.find((x) => x.id === id && x.hash); if (!p) return { error: "No such account." };
      const d = Math.round(Number(days)); if (!Number.isFinite(d) || d < 0 || d > 3650) return { error: "Pick 1 to 3650 days." };
      if (!d) { delete p.ends; delete p.lenDays; }
      else if (p.lenDays && !p.ends) p.lenDays += d;                       // not signed in yet: a longer length
      else p.ends = p.ends && p.ends > Date.now() ? p.ends + d * 86400000 : endAfter(Date.now(), d, p.tz);
      writeList(l); return { ok: true, ends: p.ends || null };
    },
    setRole(id, role) { const l = readList(), p = l.find((x) => x.id === id && x.hash); if (!p) return { error: "No such account." }; if (role === "admin") p.role = "admin"; else delete p.role; writeList(l); return { ok: true }; },
    // On the PC only: list everyone, and reset a forgotten password.
    list() { return readList().map(pub); },
    reset(b) {
      const l = readList(), p = l.find((x) => x.id === b.id && x.hash); if (!p) return { error: "No such account." };
      const e = checkPw(b.password); if (e) return { error: e };
      p.salt = crypto.randomBytes(16).toString("hex"); p.hash = hash(b.password, p.salt); if (b.temp) p.mustChange = true; writeList(l); endSessions(p.id);
      return { ok: true };
    },
    remove(req, b) {
      const me = who(req); if (!me) return { error: "Sign in first." };
      const l = readList(), p = l.find((x) => x.id === me.id);
      if (tooMany(req, p.user)) return { error: "Too many wrong tries. Wait 15 minutes and try again." };
      if (hash(b.password || "", p.salt) !== p.hash) { failed(req, p.user); return { error: "Wrong password." }; }
      if (p.id === "main") { delete p.user; delete p.salt; delete p.hash; } else l.splice(l.indexOf(p), 1); // saved progress stays in the data folder
      writeList(l); endSessions(p.id);
      return { ok: true };
    },
  };
}
