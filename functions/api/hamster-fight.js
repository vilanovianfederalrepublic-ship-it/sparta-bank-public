import { json, normalizeCode, pick, schema, ensureTables, isFrozenVal } from '../_lib.js';

const FIGHT_COST = 50;

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ error: 'Server is not configured.' }, 503);
  const origin = request.headers.get('Origin'), url = new URL(request.url);
  if (origin && new URL(origin).host !== url.host) return json({ error: 'Request not allowed.' }, 403);

  let b;
  try { b = await request.json(); } catch { return json({ error: 'Invalid request.' }, 400); }

  const code = normalizeCode(b?.code);
  if (!code) return json({ error: 'Missing account code.' }, 400);

  try {
    const s = await schema(env);
    await ensureTables(env);

    const frozenSelect = s.frozen ? `, "${s.frozen}" AS frozen_val` : '';
    const user = await env.DB.prepare(
      `SELECT "${s.code}" AS c, "${s.name}" AS n, "${s.balance}" AS bal${frozenSelect} FROM users WHERE lower("${s.code}")=? LIMIT 1`
    ).bind(code).first();

    if (!user) return json({ error: 'Account not found.' }, 404);

    const accountCode = normalizeCode(user.c);
    const existing = await env.DB.prepare(
      `SELECT code FROM hamster_unlocks WHERE lower(code)=? LIMIT 1`
    ).bind(accountCode).first();

    if (existing) {
      return json({ ok: true, alreadyUnlocked: true, cost: 0, balance: Number(user.bal) || 0 });
    }

    if (s.frozen && isFrozenVal(user.frozen_val)) {
      return json({ error: 'Your account is frozen.' }, 403);
    }

    const currentBal = Number(user.bal) || 0;
    if (currentBal < FIGHT_COST) {
      return json({ error: `Not enough Domeliai. Need ${FIGHT_COST} D.` }, 400);
    }

    const debitSql = `UPDATE users SET "${s.balance}" = "${s.balance}" - ? WHERE lower("${s.code}") = ? AND CAST("${s.balance}" AS REAL) >= ?`;
    const res = await env.DB.prepare(debitSql).bind(FIGHT_COST, accountCode, FIGHT_COST).run();
    const changes = res?.meta?.changes ?? 0;
    if (!changes) {
      return json({ error: `Not enough Domeliai. Need ${FIGHT_COST} D.` }, 400);
    }

    await env.DB.prepare(
      `INSERT OR IGNORE INTO hamster_unlocks(code, unlocked_at) VALUES(?, ?)`
    ).bind(accountCode, new Date().toISOString()).run();

    const updated = await env.DB.prepare(
      `SELECT "${s.balance}" AS bal FROM users WHERE lower("${s.code}")=? LIMIT 1`
    ).bind(accountCode).first();
    const newBalance = Number(updated?.bal) ?? Math.max(0, currentBal - FIGHT_COST);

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
        const vals = [accountCode, -FIGHT_COST, new Date().toISOString()];
        if (nCol) { cols.push(nCol); vals.push(String(user.n)); }
        if (bCol) { cols.push(bCol); vals.push(newBalance); }
        const qMarks = cols.map(() => '?').join(',');
        await env.DB.prepare(`INSERT INTO transactions(${cols.join(',')}) VALUES(${qMarks})`).bind(...vals).run();
      }
    } catch {}

    return json({ ok: true, alreadyUnlocked: false, cost: FIGHT_COST, balance: newBalance });
  } catch (e) {
    return json({ error: 'Purchase failed: ' + (e?.message || 'database error') }, 503);
  }
}