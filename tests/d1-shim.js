/*
 * FILE NOTE
 * What: a tiny stand-in for Cloudflare D1, built on Node's own SQLite (node:sqlite, Node 22+), so the API can be tested
 * without Cloudflare. Only the parts the API uses: prepare().bind().first()/all()/run() and batch().
 */
import { DatabaseSync } from 'node:sqlite';

class Statement {
  constructor(db, sql, params = []) { this.db = db; this.sql = sql; this.params = params; }
  bind(...params) { return new Statement(this.db, this.sql, params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? Number(p) : p))); }
  _stmt() { return this.db.prepare(this.sql); }
  async first() { return this._stmt().get(...this.params) ?? null; }
  async all() { return { results: this._stmt().all(...this.params) }; }
  async run() { const r = this._stmt().run(...this.params); return { meta: { changes: Number(r.changes) } }; }
  runSync() { return this._stmt().run(...this.params); }
}

export function makeD1() {
  const db = new DatabaseSync(':memory:');
  return {
    raw: db,
    prepare(sql) { return new Statement(db, sql); },
    async batch(statements) {
      db.exec('BEGIN');
      try {
        const out = statements.map((s) => s.runSync());
        db.exec('COMMIT');
        return out;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    }
  };
}
