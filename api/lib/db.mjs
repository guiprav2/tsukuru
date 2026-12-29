// The database: query(sql, params) gives rows. It's Cloudflare D1, through its REST API. Tests and bin/dev.mjs have SQLite in a file or in memory instead.
// D1 takes parameters as text, so all are text in both. Columns turn them into numbers; anything else that needs one has to CAST.
let text = params => params.map(String);

export function d1({ account, database, token, fetch = globalThis.fetch }) {
  if (!account || !database || !token) throw new Error('CLOUDFLARE_ACCOUNT_ID, D1_DATABASE_ID and CLOUDFLARE_API_TOKEN have to be set');
  return async (sql, params = []) => {
    let res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${database}/query`, {
      method: 'POST', signal: AbortSignal.timeout(8000),
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sql, params: text(params) }),
    });
    let body = await res.json().catch(() => null);
    if (!res.ok || !body?.success) throw new Error(`D1 answered ${res.status}: ${body?.errors?.map(e => e.message).join(', ') || 'nothing readable'}`);
    return body.result.at(-1)?.results || [];
  };
}

export async function sqlite(file = ':memory:') {
  let { DatabaseSync } = await import('node:sqlite'), db = new DatabaseSync(file);
  // Node's SQLite doesn't take ?1 by position, as D1 does, so each becomes a plain ? with a parameter of its own
  let query = async (sql, params = []) => {
    let all = text(params), list = /\?\d/.test(sql) ? [] : all;
    let plain = sql.replace(/\?(\d+)/g, (_, n) => (list.push(all[n - 1]), '?'));
    return db.prepare(plain).all(...list).map(row => ({ ...row }));
  };
  query.exec = sql => db.exec(sql);
  return query;
}

export let d1FromEnv = env => d1({ account: env.CLOUDFLARE_ACCOUNT_ID, database: env.D1_DATABASE_ID, token: env.CLOUDFLARE_API_TOKEN });
