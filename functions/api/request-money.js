import { json, normalizeCode, schema, ensureTables, isFrozenVal } from '../_lib.js';

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ error: 'Server is not configured.' }, 503);
  const origin = request.headers.get('Origin'), url = new URL(request.url);
  if (origin && new URL(origin).host !== url.host) return json({ error: 'Request not allowed.' }, 403);

  let b;
  try { b = await request.json(); } catch { return json({ error: 'Invalid request.' }, 400); }

  const code = normalizeCode(b?.code);
  const targetName = String(b?.targetName || '').trim();
  const amount = Number(b?.amount);

  if (!code || !targetName || targetName.length > 80 || !Number.isSafeInteger(amount) || amount <= 0 || amount > 1000000) {
    return json({ error: 'Enter a valid person name and positive amount.' }, 400);
  }

  try {
    const s = await schema(env);
    await ensureTables(env);

    const requester = await env.DB.prepare(
      `SELECT "${s.code}" AS c, "${s.name}" AS n FROM users WHERE lower("${s.code}")=? LIMIT 1`
    ).bind(code).first();
    if (!requester) return json({ error: 'Your account was not found.' }, 404);

    const matches = await env.DB.prepare(
      `SELECT "${s.code}" AS c, "${s.name}" AS n, "${s.balance}" AS bal FROM users WHERE lower(trim("${s.name}"))=lower(trim(?))`
    ).bind(targetName).all();
    const targets = matches.results || [];
    if (targets.length !== 1) {
      return json({
        error: targets.length
          ? 'More than one person has that name. Use a unique display name.'
          : 'Person not found.'
      }, 404);
    }

    const fromCode = normalizeCode(requester.c);
    const toCode = normalizeCode(targets[0].c);
    if (fromCode === toCode) return json({ error: 'You cannot request money from yourself.' }, 400);

    const targetBalance = Number(targets[0].bal) || 0;
    if (amount > targetBalance) {
      return json({ error: `Cannot request more than ${targets[0].n} has (${targetBalance} D).` }, 400);
    }

    await env.DB.prepare(
      `INSERT INTO money_requests(requester_code, requester_name, target_code, target_name, amount, status, created_at)
       VALUES(?, ?, ?, ?, ?, 'pending', ?)`
    ).bind(fromCode, String(requester.n), toCode, String(targets[0].n), amount, new Date().toISOString()).run();

    return json({ ok: true });
  } catch (e) {
    return json({ error: 'Request failed: ' + (e?.message || 'database error') }, 503);
  }
}