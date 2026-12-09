import { json, normalizeCode, schema, ensureTables } from '../_lib.js';

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ error: 'Server is not configured.' }, 503);
  const origin = request.headers.get('Origin'), url = new URL(request.url);
  if (origin && new URL(origin).host !== url.host) return json({ error: 'Request not allowed.' }, 403);

  let b;
  try { b = await request.json(); } catch { return json({ error: 'Invalid request.' }, 400); }

  const code = normalizeCode(b?.code);
  if (!code) return json({ error: 'Missing account code.' }, 400);

  const clientScore = Number(b?.score);
  const hasClientScore = Number.isSafeInteger(clientScore) && clientScore >= 0 && clientScore <= 1000000;

  try {
    const s = await schema(env);
    await ensureTables(env);

    const u = await env.DB.prepare(
      `SELECT "${s.code}" AS c FROM users WHERE lower("${s.code}")=? LIMIT 1`
    ).bind(code).first();
    if (!u) return json({ error: 'Account not found.' }, 404);

    const accountCode = normalizeCode(u.c);
    const prev = await env.DB.prepare(
      'SELECT wins_score, wins_highscore FROM hamster_stats WHERE lower(code)=? LIMIT 1'
    ).bind(accountCode).first();

    const prevScore = Number(prev?.wins_score) || 0;
    const prevHigh = Number(prev?.wins_highscore) || 0;

    const nextScore = hasClientScore ? Math.max(prevScore + 1, clientScore) : (prevScore + 1);
    const nextHigh = Math.max(prevHigh, nextScore);
    const now = new Date().toISOString();

    await env.DB.prepare(`
      INSERT INTO hamster_stats(code, wins_score, wins_highscore, updated_at)
      VALUES(?, ?, ?, ?)
      ON CONFLICT(code) DO UPDATE SET
        wins_score = excluded.wins_score,
        wins_highscore = MAX(hamster_stats.wins_highscore, excluded.wins_highscore),
        updated_at = excluded.updated_at
    `).bind(accountCode, nextScore, nextHigh, now).run();

    const row = await env.DB.prepare(
      'SELECT wins_score, wins_highscore FROM hamster_stats WHERE lower(code)=? LIMIT 1'
    ).bind(accountCode).first();

    return json({
      ok: true,
      winsScore: Number(row?.wins_score) || nextScore,
      winsHighscore: Number(row?.wins_highscore) || nextHigh
    });
  } catch (e) {
    return json({ error: 'Failed to save win: ' + (e?.message || 'database error') }, 503);
  }
}