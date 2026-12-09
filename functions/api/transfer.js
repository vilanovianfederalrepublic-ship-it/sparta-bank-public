import { json, normalizeCode, schema, isFrozenVal } from '../_lib.js';

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ error: 'Server is not configured.' }, 503);
  const origin = request.headers.get('Origin'), url = new URL(request.url);
  if (origin && new URL(origin).host !== url.host) return json({ error: 'Request not allowed.' }, 403);

  let b;
  try { b = await request.json(); } catch { return json({ error: 'Invalid request.' }, 400); }

  const code = normalizeCode(b?.code);
  const recipient = String(b?.recipient || '').trim();
  const amount = Number(b?.amount);
  if (!code || !recipient || recipient.length > 80 || !Number.isSafeInteger(amount) || amount <= 0 || amount > 1000000) {
    return json({ error: 'Enter a valid recipient and positive amount.' }, 400);
  }

  try {
    const s = await schema(env);
    const frozenSelect = s.frozen ? `,"${s.frozen}" AS frozen_val` : '';
    const sender = await env.DB.prepare(
      `SELECT "${s.code}" AS c,"${s.name}" AS n${frozenSelect} FROM users WHERE lower("${s.code}")=? LIMIT 1`
    ).bind(code).first();
    if (!sender) return json({ error: 'Sender account not found.' }, 404);
    if (s.frozen && isFrozenVal(sender.frozen_val)) {
      return json({ error: 'Your account is frozen and cannot send money.' }, 403);
    }

    const matches = await env.DB.prepare(
      `SELECT "${s.code}" AS c FROM users WHERE lower(trim("${s.name}"))=lower(trim(?))`
    ).bind(recipient).all();
    const recipients = matches.results || [];
    if (recipients.length !== 1) {
      return json({
        error: recipients.length
          ? 'More than one player has that name. Ask them to use a unique display name.'
          : 'Recipient not found.'
      }, 404);
    }

    const from = normalizeCode(sender.c), to = normalizeCode(recipients[0].c);
    if (from === to) return json({ error: 'You cannot send money to yourself.' }, 400);

    const debit = `UPDATE users SET "${s.balance}"="${s.balance}"-? WHERE lower("${s.code}")=? AND CAST("${s.balance}" AS REAL)>=?`;
    const credit = `UPDATE users SET "${s.balance}"="${s.balance}"+? WHERE lower("${s.code}")=? AND EXISTS (SELECT 1 FROM users WHERE lower("${s.code}")=? AND CAST("${s.balance}" AS REAL)>=?)`;
    const results = await env.DB.batch([
      env.DB.prepare(credit).bind(amount, to, from, amount),
      env.DB.prepare(debit).bind(amount, from, amount)
    ]);

    // D1 batch is transactional; if the debit didn't occur, reverse the credit within the same request.
    const creditChanges = results?.[0]?.meta?.changes ?? 0;
    const debitChanges = results?.[1]?.meta?.changes ?? 0;
    if (!creditChanges || !debitChanges) {
      if (creditChanges) {
        await env.DB.prepare(`UPDATE users SET "${s.balance}"="${s.balance}"-? WHERE lower("${s.code}")=?`).bind(amount, to).run();
      }
      return json({ error: 'Not enough game money.' }, 400);
    }

    return json({ ok: true });
  } catch (e) {
    return json({ error: 'Transfer failed: ' + (e?.message || 'database error') }, 503);
  }
}