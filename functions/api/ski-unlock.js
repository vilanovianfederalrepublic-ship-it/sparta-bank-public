import { json, normalizeCode, schema, ensureTables, isFrozenVal, logTransaction } from '../_lib.js';

const SKI_COST = 20;
const SKI_DEADLINE_MS = Date.parse('2027-01-01T23:59:59Z');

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
      `SELECT code FROM ski_unlocks WHERE lower(code)=? LIMIT 1`
    ).bind(accountCode).first();

    if (existing) {
      return json({ ok: true, alreadyUnlocked: true, cost: 0, balance: Number(user.bal) || 0 });
    }

    if (Date.now() > SKI_DEADLINE_MS) {
      return json({ error: 'This limited-time game can no longer be bought after Jan 1st, 2027.' }, 403);
    }

    if (s.frozen && isFrozenVal(user.frozen_val)) {
      return json({ error: 'Your account is frozen.' }, 403);
    }

    const currentBal = Number(user.bal) || 0;
    if (currentBal < SKI_COST) {
      return json({ error: `Not enough Domeliai. Need ${SKI_COST} D.` }, 400);
    }

    const debitSql = `UPDATE users SET "${s.balance}" = "${s.balance}" - ? WHERE lower("${s.code}") = ? AND CAST("${s.balance}" AS REAL) >= ?`;
    const res = await env.DB.prepare(debitSql).bind(SKI_COST, accountCode, SKI_COST).run();
    const changes = res?.meta?.changes ?? 0;
    if (!changes) {
      return json({ error: `Not enough Domeliai. Need ${SKI_COST} D.` }, 400);
    }

    await env.DB.prepare(
      `INSERT OR IGNORE INTO ski_unlocks(code, unlocked_at) VALUES(?, ?)`
    ).bind(accountCode, new Date().toISOString()).run();

    const updated = await env.DB.prepare(
      `SELECT "${s.balance}" AS bal FROM users WHERE lower("${s.code}")=? LIMIT 1`
    ).bind(accountCode).first();
    const newBalance = Number(updated?.bal) ?? Math.max(0, currentBal - SKI_COST);

    await logTransaction(env, accountCode, String(user.n), -SKI_COST, newBalance);

    return json({ ok: true, alreadyUnlocked: false, cost: SKI_COST, balance: newBalance });
  } catch (e) {
    return json({ error: 'Purchase failed: ' + (e?.message || 'database error') }, 503);
  }
}