import { Pool } from 'pg';

/** Separate from the legacy SQLite DATABASE_URL. Never log the connection URL. */
export function createPostgresPool(connectionString: string | undefined, migration = false): Pool {
  if (!connectionString) throw new Error('Falta la URL de PostgreSQL.');
  let url: URL;
  try { url = new URL(connectionString); } catch { throw new Error('URL de PostgreSQL invàlida.'); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || !url.pathname.slice(1)) {
    throw new Error('URL de PostgreSQL invàlida.');
  }
  if (migration && url.hostname.includes('-pooler')) {
    throw new Error('Les migracions necessiten una connexió directa de PostgreSQL.');
  }
  // Local CI/PostgreSQL may run without TLS; remote connections must verify the server.
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  for (const key of ['sslmode', 'sslcert', 'sslkey', 'sslrootcert', 'ssl']) url.searchParams.delete(key);
  const pool = new Pool({
    connectionString: url.toString(),
    ssl: local ? undefined : { rejectUnauthorized: true },
    max: migration ? 1 : 5,
    connectionTimeoutMillis: 10000,
    idleTimeoutMillis: 30000,
    statement_timeout: 15000
  });
  pool.on('error', () => console.error('[DB] Connexió inactiva interrompuda.'));
  return pool;
}
