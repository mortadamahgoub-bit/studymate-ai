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
  const pub = (p) => ({ id: p.id, name: p.name, user: p.user || null });
  const th = (t) => crypto.createHash("sha256").update(t).digest("hex"); // only a hash of each sign-in token is saved
  const tokenOf = (req) => (String(req.headers.cookie || "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([a-f0-9]{64})`)) || [])[1];
  function who(req) {
    const t = tokenOf(req), s = t && sessions[th(t)];
    if (!s || s.exp < Date.now()) return null;
    const p = readList().find((x) => x.id === s.id && x.hash);
    return p ? pub(p) : null;
  }
  function startSession(res, id) {
    const t = crypto.randomBytes(32).toString("hex");
    sessions[th(t)] = { id, exp: Date.now() + DAYS * 86400000 }; saveSessions();
    res.setHeader("Set-Cookie", `${COOKIE}=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${DAYS * 86400}${secure ? "; Secure" : ""}`);
  }
  function endSessions(id, keepToken) { const keep = keepToken && th(keepToken); for (const [t, s] of Object.entries(sessions)) if (s.id === id && t !== keep) delete sessions[t]; saveSessions(); }
  const checkPw = (pw) => (String(pw || "").length < 6 ? "Use a password with at least 6 characters." : String(pw).length > 200 ? "That password is too long." : null);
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
      return { user: who(req), hasAccounts: l.some((p) => p.hash), unclaimed: local ? l.filter((p) => !p.hash).map(pub) : [], local, inviteNeeded: !local, online: !!secure };
    },
    signup(req, res, b) {
      const name = String(b.name || "").trim().slice(0, 40), user = String(b.user || "").trim().toLowerCase();
      if (!name) return { error: "Type your name." };
      if (!USER_RE.test(user)) return { error: "Usernames are 3 to 24 letters or numbers (dots, dashes and _ are fine, no spaces)." };
      const e = checkPw(b.password); if (e) return { error: e };
      if (!isLocal(req)) {             // from a phone or the internet: needs the invite code set on the PC
        if (tooMany(req)) return { error: "Too many wrong tries. Wait 10 minutes and try again." };
        const inv = String(getInvite() || ""), g = String(b.invite || "").trim();
        if (!inv) return { error: "New sign-ups are closed. Ask the owner of the app for an invite code." };
        if (g.length !== inv.length || !crypto.timingSafeEqual(Buffer.from(g), Buffer.from(inv))) { failed(req); return { error: "That invite code is wrong." }; }
      }
      const l = readList();
      if (l.some((p) => p.user === user)) return { error: "That username is taken. Try another." };
      let p;
      if (b.claim) {
        if (!isLocal(req)) return { error: "Keeping old progress can only be done on the computer that runs the app." };
        p = l.find((x) => x.id === b.claim && !x.hash); if (!p) return { error: "That student already has an account. Sign in instead." };
      } else { p = { id: "s" + crypto.randomBytes(5).toString("hex") }; l.push(p); }
      const salt = crypto.randomBytes(16).toString("hex");
      Object.assign(p, { name, user, salt, hash: hash(b.password, salt) });
      writeList(l); startSession(res, p.id);
      return { ok: true, user: pub(p) };
    },
    login(req, res, b) {
      const user = String(b.user || "").trim().toLowerCase();
      if (tooMany(req, user)) return { error: "Too many wrong tries. Wait 15 minutes and try again." };
      const p = readList().find((x) => x.user === user && x.hash);
      const ok = p && crypto.timingSafeEqual(Buffer.from(hash(b.password || "", p.salt), "hex"), Buffer.from(p.hash, "hex"));
      if (!ok) { failed(req, user); return { error: "Wrong username or password." }; }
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
      if (hash(b.old || "", p.salt) !== p.hash) { failed(req, p.user); return { error: "Your current password is wrong." }; }
      const e = checkPw(b.password); if (e) return { error: e };
      p.salt = crypto.randomBytes(16).toString("hex"); p.hash = hash(b.password, p.salt); writeList(l); endSessions(p.id, tokenOf(req));
      return { ok: true };
    },
    // On the PC only: list everyone, and reset a forgotten password.
    list() { return readList().map(pub); },
    reset(b) {
      const l = readList(), p = l.find((x) => x.id === b.id && x.hash); if (!p) return { error: "No such account." };
      const e = checkPw(b.password); if (e) return { error: e };
      p.salt = crypto.randomBytes(16).toString("hex"); p.hash = hash(b.password, p.salt); writeList(l); endSessions(p.id);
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
