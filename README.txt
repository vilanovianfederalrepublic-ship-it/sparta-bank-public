SPARTA BANK — PUBLIC SITE (Cloudflare Pages)

This is the public, read-only website. It does not contain any account codes or balances in its HTML/JavaScript. Codes and balances are looked up server-side in the existing D1 database.

IMPORTANT DATABASE EXPECTATION
The Pages Function expects an existing D1 table named `users` with columns:
- `code` (or `user_code` / `login_code`)
- `name` (or `username` / `display_name`)
- `balance` (or `sum` / `amount`)

Optional transaction history is read from `transactions` if it has a code column (`user_code`, `code`, or `account_code`), an amount column (`amount`, `delta`, or `change_amount`), and a time column (`created_at`, `timestamp`, `created`, or `time`). If those columns do not match, balance lookup still works but history is omitted.

DEPLOY
1. Push the contents of this folder to a NEW GitHub repository, e.g. `sparta-bank-public`.
2. In Cloudflare, create a Pages project from that GitHub repository (choose Pages, not Workers).
3. Build command: `echo "No build required"`
4. Build output directory: `public`
5. Root directory: `/`
6. In the NEW Pages project's Settings > Functions > D1 database bindings, add:
   Variable name: DB
   Database: sparta-bank
   Environment: Production (and Preview too, if you use preview deployments)
7. Save and redeploy. The binding is separate from the admin project's binding; adding it here does not change the admin project.

The public website needs only the D1 binding. Do not add ADMIN_PASSWORD or SESSION_SECRET to the public site. Never put account codes, password lists, or balances into index.html.

SECURITY NOTES
- The API accepts only POST lookups and returns only the matched user's name, balance, and optional recent transaction history.
- It does not expose a list of accounts or any write endpoint.
- Add a Cloudflare WAF/rate-limiting rule for POST /api/lookup to slow repeated code guessing. Use a conservative threshold appropriate to your users.
- These are fictional game credits, not real banking funds.
