import { json, normalizeCode, schema, ensureTables, isFrozenVal } from '../_lib.js';

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ error: 'Server is not configured.' }, 503);
  const origin = request.headers.get('Origin'), url = new URL(request.url);
  if (origin && new URL(origin).host !== url.host) return json({ error: 'Request not allowed.' }, 403);

  let b;
  try { b = await request.json(); } catch { return json({ error: 'Invalid request.' }, 400); }

  const code = normalizeCode(b?.code);
  const requestId = Number(b?.requestId);
  const action = String(b?.action || '').toLowerCase();

  if (!code || !Number.isSafeInteger(requestId) || requestId <= 0 || (action !== 'accept' && action !== 'decline')) {
    return json({ error: 'Invalid request response.' }, 400);
  }

  try {
    const s = await schema(env);
    await ensureTables(env);

    const frozenSelect = s.frozen ? `, "${s.frozen}" AS frozen_val` : '';
    const responder = await env.DB.prepare(
      `SELECT "${s.code}" AS c, "${s.name}" AS n, "${s.balance}" AS bal${frozenSelect} FROM users WHERE lower("${s.code}")=? LIMIT 1`
    ).bind(code).first();
    if (!responder) return json({ error: 'Account not found.' }, 404);

    const reqRow = await env.DB.prepare(
      `SELECT id, requester_code, requester_name, target_code, target_name, amount, status
       FROM money_requests WHERE id=? LIMIT 1`
    ).bind(requestId).first();
    if (!reqRow) return json({ error: 'Money request not found.' }, 404);
    if (normalizeCode(reqRow.target_code) !== normalizeCode(responder.c)) {
      return json({ error: 'This request is not for your account.' }, 403);
    }
    if (reqRow.status !== 'pending') {
      return json({ error: 'This request has already been handled.' }, 400);
    }

    if (action === 'decline') {
      await env.DB.prepare(`UPDATE money_requests SET status='declined' WHERE id=? AND status='pending'`).bind(requestId).run();
      return json({ ok: true, status: 'declined' });
    }

    if (s.frozen && isFrozenVal(responder.frozen_val)) {
      return json({ error: 'Your account is frozen and cannot send money.' }, 403);
    }

    const amount = Number(reqRow.amount) || 0;
    const targetBal = Number(responder.bal) || 0;
    if (amount <= 0 || amount > targetBal) {
      return json({ error: 'Not enough money in your balance to accept this request.' }, 400);
    }

    const fromCode = normalizeCode(responder.c);
    const toCode = normalizeCode(reqRow.requester_code);

    const debit = `UPDATE users SET "${s.balance}"="${s.balance}"-? WHERE lower("${s.code}")=? AND CAST("${s.balance}" AS REAL)>=?`;
    const credit = `UPDATE users SET "${s.balance}"="${s.balance}"+? WHERE lower("${s.code}")=? AND EXISTS (SELECT 1 FROM users WHERE lower("${s.code}")=? AND CAST("${s.balance}" AS REAL)>=?)`;
    const results = await env.DB.batch([
      env.DB.prepare(credit).bind(amount, toCode, fromCode, amount),
      env.DB.prepare(debit).bind(amount, fromCode, amount)
    ]);

    const creditChanges = results?.[0]?.meta?.changes ?? 0;
    const debitChanges = results?.[1]?.meta?.changes ?? 0;
    if (!creditChanges || !debitChanges) {
      if (creditChanges) {
        await env.DB.prepare(`UPDATE users SET "${s.balance}"="${s.balance}"-? WHERE lower("${s.code}")=?`).bind(amount, toCode).run();
      }
      return json({ error: 'Not enough money to complete the request.' }, 400);
    }

    await env.DB.prepare(`UPDATE money_requests SET status='accepted' WHERE id=?`).bind(requestId).run();
    return json({ ok: true, status: 'accepted' });
  } catch (e) {
    return json({ error: 'Failed to respond: ' + (e?.message || 'database error') }, 503);
  }
}