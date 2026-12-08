export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate, private',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer'
    }
  });
}

export function normalizeCode(v) {
  return String(v || '').trim().toLowerCase().replace(/[^a-z0-9ąčęėįšųūž]/g, '');
}

export function pick(cols, candidates) {
  return candidates.find(x => cols.includes(x));
}

export async function schema(env) {
  const cols = (await env.DB.prepare('PRAGMA table_info(users)').all()).results || [];
  const names = cols.map(x => x.name);
  const code = pick(names, ['code', 'user_code', 'login_code']);
  const name = pick(names, ['name', 'username', 'display_name']);
  const balance = pick(names, ['balance', 'sum', 'amount']);
  const frozen = pick(names, ['frozen', 'is_frozen', 'locked']);
  if (!code || !name || !balance) throw new Error('Unrecognized users table schema');
  return { code, name, balance, frozen: frozen || null };
}

export function isFrozenVal(v) {
  return v === true || v === 1 || v === '1' || String(v || '').toLowerCase() === 'true';
}

export async function ensureTables(env) {
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS game_scores (code TEXT PRIMARY KEY, highscore INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL)').run();
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS achievements (code TEXT NOT NULL, achievement_key TEXT NOT NULL, earned_at TEXT NOT NULL, PRIMARY KEY(code, achievement_key))').run();
  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS money_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      requester_code TEXT NOT NULL,
      requester_name TEXT NOT NULL,
      target_code TEXT NOT NULL,
      target_name TEXT NOT NULL,
      amount INTEGER NOT NULL CHECK(amount > 0),
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL
    )
  `).run();
  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS hamster_unlocks (
      code TEXT PRIMARY KEY,
      unlocked_at TEXT NOT NULL
    )
  `).run();
}

export async function award(env, code, key) {
  await env.DB.prepare('INSERT OR IGNORE INTO achievements(code,achievement_key,earned_at) VALUES(?,?,?)').bind(code, key, new Date().toISOString()).run();
}