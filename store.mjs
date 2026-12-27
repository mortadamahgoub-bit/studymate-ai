// Where accounts, sign-ins and each student's progress are kept.
// On the PC: JSON files in the data folder (same layout as before).
// Online (DATABASE_URL set, e.g. a free Neon Postgres): one table of key -> JSON, all kept in memory and written through,
// because the online host's own disk is wiped whenever it restarts.
import fs from "node:fs";
import path from "node:path";

export async function openStore(dataDir) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    const file = (k) => path.join(dataDir, k);
    return {
      online: false,
      get(k) { try { return JSON.parse(fs.readFileSync(file(k), "utf8")); } catch { return null; } },
      set(k, v) { const f = file(k); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + ".tmp", JSON.stringify(v, null, 2)); fs.renameSync(f + ".tmp", f); },
      del(k) { try { fs.unlinkSync(file(k)); } catch {} },
      flush: async () => {},
    };
  }
  const { default: pg } = await import("pg");
  const pool = new pg.Pool({ connectionString: url, max: 3, ssl: /sslmode=disable|localhost|127\.0\.0\.1/.test(url) ? false : { rejectUnauthorized: true } });
  pool.on("error", (e) => console.error("Database:", e.message));
  await pool.query("CREATE TABLE IF NOT EXISTS kv (k text PRIMARY KEY, v jsonb NOT NULL, updated timestamptz NOT NULL DEFAULT now())");
  const mem = new Map();
  for (const r of (await pool.query("SELECT k, v FROM kv")).rows) mem.set(r.k, r.v);
  console.log(`  Online storage connected (${mem.size} saved items).`);
  const pending = new Map(); let timer = null, writing = Promise.resolve();
  const flush = () => {
    clearTimeout(timer); timer = null;
    const batch = [...pending.entries()]; pending.clear();
    writing = writing.then(async () => {
      for (const [k, v] of batch) {
        for (let i = 0; i < 3; i++) {
          try { if (v === undefined) { await pool.query("DELETE FROM kv WHERE k = $1", [k]); break; }
            await pool.query("INSERT INTO kv (k, v, updated) VALUES ($1, $2, now()) ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v, updated = now()", [k, JSON.stringify(v)]); break; }
          catch (e) { console.error("Couldn't save", k, e.message); await new Promise((r) => setTimeout(r, 1000 * (i + 1))); }
        }
      }
    });
    return writing;
  };
  const shutdown = async () => { await flush(); await pool.end().catch(() => {}); process.exit(0); };
  process.on("SIGTERM", shutdown); process.on("SIGINT", shutdown);
  return {
    online: true,
    get(k) { const v = mem.get(k); return v === undefined ? null : structuredClone(v); },
    set(k, v) { mem.set(k, structuredClone(v)); pending.set(k, structuredClone(v)); if (!timer) timer = setTimeout(flush, 300); },
    del(k) { mem.delete(k); pending.set(k, undefined); if (!timer) timer = setTimeout(flush, 300); },
    flush,
  };
}
