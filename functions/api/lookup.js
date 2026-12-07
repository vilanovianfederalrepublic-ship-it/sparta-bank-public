function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate, private',
      'Pragma': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
  });
}

function normalizeCode(value) {
  return String(value || '').trim().toLowerCase().replace(/[^a-z0-9ąčęėįšųūž]/g, '');
}

function pick(columns, candidates) {
  return candidates.find((candidate) => columns.includes(candidate));
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ error: 'Server is not configured. Check the D1 binding.' }, 503);

  const origin = request.headers.get('Origin');
  const requestUrl = new URL(request.url);
  if (origin && new URL(origin).host !== requestUrl.host) {
    return json({ error: 'Užklausa neleidžiama.' }, 403);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Neteisinga užklausa.' }, 400);
  }

  const code = normalizeCode(body?.code);
  if (!code || code.length > 64) return json({ error: 'Įveskite galiojantį kodą.' }, 400);

  try {
    const userColumns = (await env.DB.prepare('PRAGMA table_info(users)').all()).results || [];
    const names = userColumns.map((column) => column.name);
    const codeColumn = pick(names, ['code', 'user_code', 'login_code']);
    const nameColumn = pick(names, ['name', 'username', 'display_name']);
    const balanceColumn = pick(names, ['balance', 'sum', 'amount']);
    if (!codeColumn || !nameColumn || !balanceColumn) {
      return json({ error: 'Serverio duomenų bazės struktūra neatpažinta. Patikrinkite users lentelę.' }, 503);
    }

    // Column names are selected only from the actual schema and fixed allowlists above.
    const sql = `SELECT "${nameColumn}" AS name, "${balanceColumn}" AS balance FROM users WHERE lower("${codeColumn}") = ? LIMIT 1`;
    const user = await env.DB.prepare(sql).bind(code).first();
    if (!user) return json({ error: 'Tokio kodo nerasta 🙁' }, 404);

    let history = [];
    try {
      const txColumns = (await env.DB.prepare('PRAGMA table_info(transactions)').all()).results || [];
      const txNames = txColumns.map((column) => column.name);
      const txCode = pick(txNames, ['user_code', 'code', 'account_code']);
      const txAmount = pick(txNames, ['amount', 'delta', 'change_amount']);
      const txTime = pick(txNames, ['created_at', 'timestamp', 'created', 'time']);
      if (txCode && txAmount && txTime) {
        const txSql = `SELECT "${txAmount}" AS amount, "${txTime}" AS timestamp FROM transactions WHERE lower("${txCode}") = ? ORDER BY "${txTime}" DESC LIMIT 8`;
        const rows = await env.DB.prepare(txSql).bind(code).all();
        history = (rows.results || []).map((row) => ({
          amount: Number(row.amount),
          timestamp: typeof row.timestamp === 'number' ? row.timestamp : Date.parse(row.timestamp),
        })).filter((row) => Number.isFinite(row.amount) && Number.isFinite(row.timestamp));
      }
    } catch {
      // Balance lookup remains available if the optional transaction schema differs.
    }

    return json({ name: String(user.name), balance: Number(user.balance), history });
  } catch {
    return json({ error: 'Nepavyko nuskaityti duomenų. Patikrinkite D1 duomenų bazę.' }, 503);
  }
}
