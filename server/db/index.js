// One small interface over two engines:
//  - no DATABASE_URL: PGlite, real PostgreSQL embedded in Node, stored in ./data
//  - DATABASE_URL set: any PostgreSQL server (Supabase, Neon, Railway, your own)
import { readFile, mkdir } from 'node:fs/promises';

export async function openDb({ url = process.env.DATABASE_URL, dir = './data/postgres' } = {}) {
  const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
  let db;
  if (url) {
    const { default: pg } = await import('pg');
    const pool = new pg.Pool({ connectionString: url, max: 10 });
    db = {
      engine: 'PostgreSQL server',
      query: (sql, params) => pool.query(sql, params),
      exec: (sql) => pool.query(sql),
      async tx(fn) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const out = await fn({ query: (s, p) => client.query(s, p) });
          await client.query('COMMIT');
          return out;
        } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
      },
      close: () => pool.end(),
    };
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    if (dir !== 'memory://') await mkdir(dir, { recursive: true });
    const lite = await PGlite.create(dir);
    db = {
      engine: 'PostgreSQL (embedded)',
      query: (sql, params) => lite.query(sql, params),
      exec: (sql) => lite.exec(sql),
      tx: (fn) => lite.transaction((t) => fn({ query: (s, p) => t.query(s, p) })),
      close: () => lite.close(),
    };
  }
  await db.exec(schema);
  return db;
}
