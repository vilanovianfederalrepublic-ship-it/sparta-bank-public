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
  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS ski_unlocks (
      code TEXT PRIMARY KEY,
      unlocked_at TEXT NOT NULL
    )
  `).run();
  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS secret_claims (
      code TEXT NOT NULL,
      secret_key TEXT NOT NULL,
      claimed_at TEXT NOT NULL,
      PRIMARY KEY (code, secret_key)
    )
  `).run();
  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS dino_rewards (
      code TEXT NOT NULL,
      milestone INTEGER NOT NULL,
      rewarded_at TEXT NOT NULL,
      PRIMARY KEY (code, milestone)
    )
  `).run();
  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS hamster_stats (
      code TEXT PRIMARY KEY,
      wins_score INTEGER NOT NULL DEFAULT 0,
      wins_highscore INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    )
  `).run();
  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS ski_stats (
      code TEXT PRIMARY KEY,
      meters_score INTEGER NOT NULL DEFAULT 0,
      meters_highscore INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    )
  `).run();
}

export async function award(env, code, key) {
  await env.DB.prepare('INSERT OR IGNORE INTO achievements(code,achievement_key,earned_at) VALUES(?,?,?)').bind(code, key, new Date().toISOString()).run();
}

export async function logTransaction(env, accountCode, userName, delta, newBalance) {
  try {
    const txCols = (await env.DB.prepare('PRAGMA table_info(transactions)').all()).results || [];
    const tn = txCols.map(x => x.name);
    const cCol = pick(tn, ['user_code', 'code', 'account_code']);
    const aCol = pick(tn, ['amount', 'delta', 'change_amount']);
    const tCol = pick(tn, ['created_at', 'timestamp', 'created', 'time']);
    const nCol = pick(tn, ['user_name', 'name', 'username']);
    const bCol = pick(tn, ['balance_after', 'new_balance']);
    if (cCol && aCol && tCol) {
      const cols = [cCol, aCol, tCol];
      const vals = [accountCode, delta, new Date().toISOString()];
      if (nCol) { cols.push(nCol); vals.push(String(userName)); }
      if (bCol) { cols.push(bCol); vals.push(newBalance); }
      const qMarks = cols.map(() => '?').join(',');
      await env.DB.prepare(`INSERT INTO transactions(${cols.join(',')}) VALUES(${qMarks})`).bind(...vals).run();
    }
  } catch {}
}

export const DINO_MILESTONES = [
  { score: 500, reward: 10 },
  { score: 1000, reward: 10 },
  { score: 1500, reward: 20 },
  { score: 2000, reward: 30 },
  { score: 2500, reward: 40 }
];

export async function syncDinoRewards(env, s, accountCode, userName, highscore) {
  const hs = Number(highscore) || 0;
  if (hs < 500) return 0;

  const claimedRows = await env.DB.prepare(
    'SELECT milestone FROM dino_rewards WHERE lower(code)=?'
  ).bind(accountCode).all();
  const claimedSet = new Set((claimedRows.results || []).map(r => Number(r.milestone)));

  let totalAdded = 0;
  const now = new Date().toISOString();

  for (const m of DINO_MILESTONES) {
    if (hs >= m.score && !claimedSet.has(m.score)) {
      const ins = await env.DB.prepare(
        'INSERT OR IGNORE INTO dino_rewards(code, milestone, rewarded_at) VALUES(?, ?, ?)'
      ).bind(accountCode, m.score, now).run();
      if ((ins?.meta?.changes ?? 0) > 0) {
        totalAdded += m.reward;
      }
    }
  }

  if (totalAdded > 0) {
    await env.DB.prepare(
      `UPDATE users SET "${s.balance}" = "${s.balance}" + ? WHERE lower("${s.code}") = ?`
    ).bind(totalAdded, accountCode).run();

    const updated = await env.DB.prepare(
      `SELECT "${s.balance}" AS bal FROM users WHERE lower("${s.code}") = ? LIMIT 1`
    ).bind(accountCode).first();
    const newBal = Number(updated?.bal) || 0;
    await logTransaction(env, accountCode, userName, totalAdded, newBal);
  }

  return totalAdded;
}