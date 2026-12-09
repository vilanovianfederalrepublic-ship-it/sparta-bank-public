import { json, schema, ensureTables } from '../_lib.js';

export async function onRequestGet({ env }) {
  if (!env.DB) return json({ error: 'Server is not configured.' }, 503);
  try {
    const s = await schema(env);
    await ensureTables(env);
    const rows = await env.DB.prepare(`
      SELECT u."${s.name}" AS name,
             u."${s.balance}" AS balance,
             COALESCE(g.highscore, 0) AS highscore,
             COALESCE(h.wins_score, 0) AS hamster_wins_score,
             COALESCE(h.wins_highscore, 0) AS hamster_wins_highscore,
             COALESCE(sk.meters_score, 0) AS ski_meters_score,
             COALESCE(sk.meters_highscore, 0) AS ski_meters_highscore
      FROM users u
      LEFT JOIN game_scores g ON lower(trim(u."${s.code}")) = g.code
      LEFT JOIN hamster_stats h ON lower(trim(u."${s.code}")) = h.code
      LEFT JOIN ski_stats sk ON lower(trim(u."${s.code}")) = sk.code
      ORDER BY CAST(u."${s.balance}" AS REAL) DESC
    `).all();
    return json({
      players: (rows.results || []).map(x => ({
        name: String(x.name),
        balance: Number(x.balance) || 0,
        highscore: Number(x.highscore) || 0,
        hamsterWinsScore: Number(x.hamster_wins_score) || 0,
        hamsterWinsHighscore: Number(x.hamster_wins_highscore) || 0,
        skiMetersScore: Number(x.ski_meters_score) || 0,
        skiMetersHighscore: Number(x.ski_meters_highscore) || 0
      }))
    });
  } catch (e) {
    return json({ error: 'Could not load leaderboard.' }, 503);
  }
}