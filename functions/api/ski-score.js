import { json, normalizeCode, schema, ensureTables } from '../_lib.js';

export async function onRequestGet({ request, env }) {
  if (!env.DB) return json({ error: 'Server is not configured.' }, 503);
  const code = normalizeCode(new URL(request.url).searchParams.get('code'));
  if (!code) return json({ error: 'Missing code.' }, 400);

  try {
    const s = await schema(env);
    await ensureTables(env);
    const u = await env.DB.prepare(
      `SELECT "${s.code}" AS c FROM users WHERE lower("${s.code}")=? LIMIT 1`
    ).bind(code).first();
    if (!u) return json({ error: 'Account not found.' }, 404);

    const row = await env.DB.prepare(
      'SELECT meters_score, meters_highscore FROM ski_stats WHERE lower(code)=? LIMIT 1'
    ).bind(normalizeCode(u.c)).first();

    return json({
      metersScore: Number(row?.meters_score) || 0,
      metersHighscore: Number(row?.meters_highscore) || 0
    });
  } catch (e) {
    return json({ error: e.message }, 503);
  }
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ error: 'Server is not configured.' }, 503);
  const origin = request.headers.get('Origin'), url = new URL(request.url);
  if (origin && new URL(origin).host !== url.host) return json({ error: 'Request not allowed.' }, 403);

  let b;
  try { b = await request.json(); } catch { return json({ error: 'Invalid request.' }, 400); }

  const code = normalizeCode(b?.code);
  const score = Number(b?.score);
  if (!code || !Number.isSafeInteger(score) || score < 0 || score > 1000000) {
    return json({ error: 'Invalid score.' }, 400);
  }

  try {
    const s = await schema(env);
    await ensureTables(env);
    const u = await env.DB.prepare(
      `SELECT "${s.code}" AS c FROM users WHERE lower("${s.code}")=? LIMIT 1`
    ).bind(code).first();
    if (!u) return json({ error: 'Account not found.' }, 404);

    const accountCode = normalizeCode(u.c);
    const now = new Date().toISOString();

    await env.DB.prepare(`
      INSERT INTO ski_stats(code, meters_score, meters_highscore, updated_at)
      VALUES(?, ?, ?, ?)
      ON CONFLICT(code) DO UPDATE SET
        meters_score = excluded.meters_score,
        meters_highscore = MAX(ski_stats.meters_highscore, excluded.meters_highscore),
        updated_at = excluded.updated_at
    `).bind(accountCode, score, score, now).run();

    const row = await env.DB.prepare(
      'SELECT meters_score, meters_highscore FROM ski_stats WHERE lower(code)=? LIMIT 1'
    ).bind(accountCode).first();

    return json({
      ok: true,
      metersScore: Number(row?.meters_score) || score,
      metersHighscore: Number(row?.meters_highscore) || score
    });
  } catch (e) {
    return json({ error: 'Failed to save ski meters: ' + (e?.message || 'database error') }, 503);
  }
}