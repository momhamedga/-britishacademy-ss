// src/lib/db.ts
import { neon, type NeonQueryFunction } from '@neondatabase/serverless';

type SqlClient = NeonQueryFunction<false, false>;

let cachedSql: SqlClient | null = null;

function getSql(): SqlClient {
  if (cachedSql) return cachedSql;

  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is missing from environment variables');
  }

  cachedSql = neon(process.env.DATABASE_URL);
  return cachedSql;
}

// Lazy singleton Proxy: importing this module has no side effects and never
// throws when DATABASE_URL is unset during build. The Neon client is created
// once on first query or property access (e.g. sql`...`, sql.transaction(...)).
const sql = new Proxy(function () {} as unknown as SqlClient, {
  apply(_target, thisArg, argArray) {
    return Reflect.apply(getSql(), thisArg, argArray);
  },
  get(_target, prop) {
    const client = getSql();
    const value = Reflect.get(client, prop, client);
    return typeof value === 'function' ? value.bind(client) : value;
  },
});

export { sql };
