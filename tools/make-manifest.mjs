// Run before publishing an update: node tools/make-manifest.mjs 3.0.1 "What changed"
// Writes version.json with the SHA-256 of every app file, which the app's updater checks.
import fs from "node:fs"; import path from "node:path"; import crypto from "node:crypto";
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1")), "..");
const skip = /^(node_modules|Library|data|\.library-cache|\.git|\.github|tools)(\/|$)|^(config\.json|version\.json|package-lock\.json|START\.bat)$/;
const files = [];
(function walk(d) { for (const e of fs.readdirSync(path.join(root, d), { withFileTypes: true })) { const rel = d ? d + "/" + e.name : e.name; if (skip.test(rel)) continue;
  if (e.isDirectory()) walk(rel); else files.push({ path: rel, sha256: crypto.createHash("sha256").update(fs.readFileSync(path.join(root, rel))).digest("hex") }); } })("");
const old = JSON.parse(fs.readFileSync(path.join(root, "version.json"), "utf8"));
fs.writeFileSync(path.join(root, "version.json"), JSON.stringify({ version: process.argv[2] || old.version, notes: process.argv[3] || "", updateUrl: old.updateUrl, files }, null, 2));
console.log(files.length, "files");
