import type { Journal, Run } from '../analysis/agent.ts';
// Persistent storage with the built-in `node:sqlite` (Node ≥ 22.5). Additive: if the module is unavailable the
// gateway keeps its in-memory behaviour and logs a warning.
//  obs        — every daily value per (id, date, src) with known_at (first time we saw it) → point-in-time backtests
//  forecasts  — every forecast issued by the Insight Engine, scored automatically when realised

import path from 'node:path';
import type { GatewayConfig, Hub } from '../hub.ts';
import { summarize, type ForecastStore, type StoredForecast } from '../analysis/engine.ts';

type Db = {
  exec(sql: string): void;
  prepare(sql: string): { run(...a: unknown[]): unknown; all(...a: unknown[]): Array<Record<string, unknown>> };
  close(): void;
};

export interface Persistence {
  forecastStore: ForecastStore | null;
  agentJournal?: Journal;
  close(): void;
}

export async function attachSqlite(hub: Hub, cfg: GatewayConfig, baseDir: string): Promise<Persistence> {
  const file = cfg.storage?.sqlite;
  if (!file) return { forecastStore: null, close() {} };
  let mod: { DatabaseSync: new (p: string) => Db };
  try {
    mod = (await import('node:sqlite')) as unknown as { DatabaseSync: new (p: string) => Db };
  } catch {
    hub.note('warn', 'node:sqlite unavailable (Node ≥ 22.5 required) — history stays in memory');
    return { forecastStore: null, close() {} };
  }
  const db = new mod.DatabaseSync(path.isAbsolute(file) ? file : path.join(baseDir, file));
  db.exec(`
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS agent_runs (at TEXT PRIMARY KEY, payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS obs (id TEXT NOT NULL, date TEXT NOT NULL, src TEXT NOT NULL, v REAL NOT NULL, known_at TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (id, date, src));
    CREATE TABLE IF NOT EXISTS forecasts (rowid INTEGER PRIMARY KEY AUTOINCREMENT, made_at TEXT, origin TEXT, target_id TEXT, h INTEGER, target_date TEXT,
      p10 REAL, p50 REAL, p90 REAL, spot REAL, probs TEXT, lr_sigma REAL, realized REAL, realized_date TEXT, UNIQUE(origin, target_id, h));
  `);
  // 1) load history into the in-memory store (before adapters start)
  const rows = db.prepare('SELECT id, date, src, v FROM obs').all();
  let loaded = 0;
  for (const r of rows) {
    if (String(r.id) in hub.instruments && !String(r.src).toUpperCase().startsWith('SIM')) { hub.store.daily(String(r.id), String(r.date), String(r.src), Number(r.v)); loaded++; }
  }
  hub.note('info', `sqlite: ${loaded} daily observations loaded`);
  // 2) persist every new/changed daily value; known_at is preserved on update (point-in-time)
  const up = db.prepare(`INSERT INTO obs (id, date, src, v, known_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(id, date, src) DO UPDATE SET v=excluded.v, updated_at=excluded.updated_at WHERE obs.v <> excluded.v`);
  hub.store.onDaily = (id, date, src, v) => {
    if (String(src).toUpperCase().startsWith('SIM')) return;
    const now = new Date().toISOString();
    try { up.run(id, date, src, v, now, now); } catch (e) { hub.note('err', `sqlite write: ${e instanceof Error ? e.message : String(e)}`); }
  };
  const ins = db.prepare('INSERT OR IGNORE INTO forecasts (made_at, origin, target_id, h, target_date, p10, p50, p90, spot, probs, lr_sigma) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
  const ex = db.prepare('SELECT 1 AS x FROM forecasts WHERE origin=? AND target_id=? AND h=?');
  const pend = db.prepare('SELECT * FROM forecasts WHERE realized IS NULL AND target_date <= ?');
  const sc = db.prepare('UPDATE forecasts SET realized=?, realized_date=? WHERE rowid=?');
  const done = db.prepare("SELECT * FROM forecasts WHERE realized IS NOT NULL AND realized_date = target_date AND substr(made_at,1,10) < target_date");
  const parse = (r: Record<string, unknown>) => ({ ...(r as unknown as StoredForecast & { rowid: number; realized: number }), probs: r.probs ? JSON.parse(String(r.probs)) : undefined });
  const forecastStore: ForecastStore = {
    save: (f) => { ins.run(f.made_at, f.origin, f.target_id, f.h, f.target_date, f.p10, f.p50, f.p90, f.spot, f.probs ? JSON.stringify(f.probs) : null, f.lr_sigma ?? null); },
    exists: (o, t, h) => ex.all(o, t, h).length > 0,
    pending: (asOf) => pend.all(asOf).map(parse),
    score: (id, v, d) => { sc.run(v, d, id); },
    summary: () => summarize(done.all().map(parse)),
  };
  const recent = db.prepare('SELECT payload FROM agent_runs ORDER BY at DESC LIMIT 48');
  const append = db.prepare('INSERT OR IGNORE INTO agent_runs (at, payload) VALUES (?, ?)');
  const prune = db.prepare('DELETE FROM agent_runs WHERE at < ?');
  const agentJournal: Journal = {
    recent: () => recent.all().map(row => JSON.parse(String(row.payload)) as Run),
    append(run) {
      append.run(run.at, JSON.stringify(run));
      prune.run(new Date(Date.now() - 30 * 864e5).toISOString());
    },
  };
  return { forecastStore, agentJournal, close: () => { hub.store.onDaily = undefined; db.close(); } };
}
