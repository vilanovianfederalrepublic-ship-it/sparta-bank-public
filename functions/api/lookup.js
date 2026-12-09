import { json, normalizeCode, pick, schema, ensureTables, award, isFrozenVal, syncDinoRewards } from '../_lib.js';

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ error: 'Server is not configured. Check the D1 binding.' }, 503);
  const origin = request.headers.get('Origin'), url = new URL(request.url);
  if (origin && new URL(origin).host !== url.host) return json({ error: 'Request not allowed.' }, 403);

  let body;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request.' }, 400); }

  const code = normalizeCode(body?.code);
  if (!code || code.length > 64) return json({ error: 'Enter a valid code.' }, 400);

  try {
    const s = await schema(env);
    const frozenSelect = s.frozen ? `,"${s.frozen}" AS frozen_val` : '';
    const user = await env.DB.prepare(
      `SELECT "${s.code}" AS account_code,"${s.name}" AS name,"${s.balance}" AS balance${frozenSelect} FROM users WHERE lower("${s.code}")=? LIMIT 1`
    ).bind(code).first();
    if (!user) return json({ error: 'That code was not found.' }, 404);

    const accountCode = normalizeCode(user.account_code);
    const frozen = s.frozen ? isFrozenVal(user.frozen_val) : false;
    await ensureTables(env);

    const hs = await env.DB.prepare('SELECT highscore FROM game_scores WHERE code=?').bind(accountCode).first();
    const highscore = Number(hs?.highscore) || 0;

    await syncDinoRewards(env, s, accountCode, String(user.name), highscore);

    const freshUser = await env.DB.prepare(
      `SELECT "${s.balance}" AS balance FROM users WHERE lower("${s.code}")=? LIMIT 1`
    ).bind(accountCode).first();
    const bal = Number(freshUser?.balance ?? user.balance) || 0;

    if (bal >= 1000) await award(env, accountCode, 'money_collector');
    if (bal >= 5000) await award(env, accountCode, 'millionaire');
    if (bal >= 10000) await award(env, accountCode, 'trillionaire');

    let history = [], achievements = [], incomingRequests = [];
    try {
      const tx = (await env.DB.prepare('PRAGMA table_info(transactions)').all()).results || [];
      const tn = tx.map(x => x.name);
      const c = pick(tn, ['user_code', 'code', 'account_code']);
      const a = pick(tn, ['amount', 'delta', 'change_amount']);
      const t = pick(tn, ['created_at', 'timestamp', 'created', 'time']);
      if (c && a && t) {
        const rows = await env.DB.prepare(
          `SELECT "${a}" AS amount,"${t}" AS timestamp FROM transactions WHERE lower("${c}")=? ORDER BY "${t}" DESC LIMIT 8`
        ).bind(accountCode).all();
        history = (rows.results || [])
          .map(r => ({
            amount: Number(r.amount),
            timestamp: typeof r.timestamp === 'number' ? r.timestamp : Date.parse(r.timestamp)
          }))
          .filter(r => Number.isFinite(r.amount) && Number.isFinite(r.timestamp));
      }
    } catch {}

    const ach = await env.DB.prepare('SELECT achievement_key AS key, earned_at FROM achievements WHERE code=? ORDER BY earned_at ASC').bind(accountCode).all();
    achievements = (ach.results || []).map(x => ({ key: x.key, earned_at: x.earned_at }));

    const unlockRow = await env.DB.prepare('SELECT code FROM hamster_unlocks WHERE lower(code)=? LIMIT 1').bind(accountCode).first();
    const hamsterUnlocked = Boolean(unlockRow);

    const skiRow = await env.DB.prepare('SELECT code FROM ski_unlocks WHERE lower(code)=? LIMIT 1').bind(accountCode).first();
    const skiUnlocked = Boolean(skiRow);

    const hStats = await env.DB.prepare(
      'SELECT wins_score, wins_highscore FROM hamster_stats WHERE lower(code)=? LIMIT 1'
    ).bind(accountCode).first();
    const hamsterWinsScore = Number(hStats?.wins_score) || 0;
    const hamsterWinsHighscore = Number(hStats?.wins_highscore) || 0;

    const sStats = await env.DB.prepare(
      'SELECT meters_score, meters_highscore FROM ski_stats WHERE lower(code)=? LIMIT 1'
    ).bind(accountCode).first();
    const skiMetersScore = Number(sStats?.meters_score) || 0;
    const skiMetersHighscore = Number(sStats?.meters_highscore) || 0;

    const reqRows = await env.DB.prepare(
      `SELECT id, requester_code, requester_name, amount, created_at
       FROM money_requests
       WHERE lower(target_code)=? AND status='pending'
       ORDER BY id DESC`
    ).bind(accountCode).all();
    incomingRequests = (reqRows.results || []).map(r => ({
      id: Number(r.id),
      requesterCode: String(r.requester_code),
      requesterName: String(r.requester_name),
      amount: Number(r.amount) || 0,
      createdAt: String(r.created_at)
    }));

    return json({
      name: String(user.name),
      balance: bal,
      frozen,
      hamsterUnlocked,
      skiUnlocked,
      hamsterWinsScore,
      hamsterWinsHighscore,
      skiMetersScore,
      skiMetersHighscore,
      history,
      achievements,
      highscore,
      incomingRequests
    });
  } catch (e) {
    return json({ error: 'Database error: ' + (e?.message || 'unknown') }, 503);
  }
}