import { json, normalizeCode, schema, ensureTables, logTransaction } from '../_lib.js';

const SECRET_PASSWORD = '2244';
const SECRET_KEY = 'cabin_2244';
const SECRET_REWARD = 30;

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ error: 'Server is not configured.' }, 503);
  const origin = request.headers.get('Origin'), url = new URL(request.url);
  if (origin && new URL(origin).host !== url.host) return json({ error: 'Request not allowed.' }, 403);

  let b;
  try { b = await request.json(); } catch { return json({ error: 'Invalid request.' }, 400); }

  const code = normalizeCode(b?.code);
  const password = String(b?.password || '').trim();
  if (!code) return json({ error: 'Missing account code.' }, 400);

  if (password !== SECRET_PASSWORD) {
    return json({ error: 'Wrong secret password!' }, 400);
  }

  try {
    const s = await schema(env);
    await ensureTables(env);

    const user = await env.DB.prepare(
      `SELECT "${s.code}" AS c, "${s.name}" AS n, "${s.balance}" AS bal FROM users WHERE lower("${s.code}")=? LIMIT 1`
    ).bind(code).first();

    if (!user) return json({ error: 'Account not found.' }, 404);

    const accountCode = normalizeCode(user.c);

    const already = await env.DB.prepare(
      `SELECT code FROM secret_claims WHERE lower(code)=? AND secret_key=? LIMIT 1`
    ).bind(accountCode, SECRET_KEY).first();

    if (already) {
      return json({ error: 'You have already claimed this secret password!' }, 400);
    }

    const ins = await env.DB.prepare(
      `INSERT OR IGNORE INTO secret_claims(code, secret_key, claimed_at) VALUES(?, ?, ?)`
    ).bind(accountCode, SECRET_KEY, new Date().toISOString()).run();

    if (!(ins?.meta?.changes ?? 0)) {
      return json({ error: 'You have already claimed this secret password!' }, 400);
    }

    await env.DB.prepare(
      `UPDATE users SET "${s.balance}" = "${s.balance}" + ? WHERE lower("${s.code}") = ?`
    ).bind(SECRET_REWARD, accountCode).run();

    const updated = await env.DB.prepare(
      `SELECT "${s.balance}" AS bal FROM users WHERE lower("${s.code}")=? LIMIT 1`
    ).bind(accountCode).first();
    const newBalance = Number(updated?.bal) || ((Number(user.bal) || 0) + SECRET_REWARD);

    await logTransaction(env, accountCode, String(user.n), SECRET_REWARD, newBalance);

    return json({ ok: true, reward: SECRET_REWARD, balance: newBalance });
  } catch (e) {
    return json({ error: 'Failed to claim secret: ' + (e?.message || 'database error') }, 503);
  }
}