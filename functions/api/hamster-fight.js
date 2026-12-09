import { json, normalizeCode, schema, ensureTables, isFrozenVal, logTransaction } from '../_lib.js';

const FIGHT_COST = 20;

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

    await logTransaction(env, accountCode, String(user.n), -FIGHT_COST, newBalance);

    return json({ ok: true, alreadyUnlocked: false, cost: FIGHT_COST, balance: newBalance });
  } catch (e) {
    return json({ error: 'Purchase failed: ' + (e?.message || 'database error') }, 503);
  }
}