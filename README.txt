SPARTA BANK — updated public website
=====================================

Contents
- public/index.html: public interface with Lithuanian, English and French; themes;
  optional synthesized ambient tones and sound effects; dinosaur mini-game; local profile customization.
- functions/api/lookup.js: the public read-only account lookup function supplied with the project.

Deploy on Cloudflare Pages
1. Upload the contents of this folder to the GitHub repository connected to your
   sparta-bank-public Pages project.
2. Build command: echo "No build required"
3. Build output directory: public
4. Root directory: /
5. In the Pages project's Settings > Bindings, bind D1 database `sparta-bank`
   using variable name `DB` for Production (and Preview if you use preview deploys).
6. Deploy and test with a valid account code.

Important
- This is a fictional game-credit display, not a real banking service.
- Account codes and balances are not embedded in the public HTML.
- The API function returns only the matched account's name, balance and available
  recent transaction history. It does not expose a list of accounts.
- Music is synthesized locally with Web Audio; no audio file or third-party track
  is downloaded. Browsers require a user gesture before audio can start.
- Theme, language, sound preferences and profile customizations are stored in the
  visitor's browser localStorage. They are not shared across devices and do not
  modify the D1 database.
- Uploaded profile images are restricted to PNG/JPEG/WebP and 500 KB, then stored
  locally in that browser. They are not uploaded to Cloudflare or visible to other users.
- The dinosaur game is a local mini-game and does not change account balances.

Before deployment
- Keep the existing D1 database and admin project unchanged.
- Make a backup of D1 before any future schema changes.
- Test the lookup endpoint and user experience after deployment.


NEW FEATURES IN THIS UPDATE
- Dinosaur game high score is saved in D1 per account.
- Dinosaur achievements: 200+ Dinosaur Boss; 400+ Cactus Destroyer; 700+ THE DINOSAUR. Each achievement is stored once with its earned date/time.
- Balance achievements: 1,000+ Money Collector; 5,000+ Millionaire; 10,000+ Trillionaire. These are awarded when the account is looked up after reaching the threshold.
- Achievement book appears on the player's dashboard.
- Fictional game-money transfers: sender uses their own currently entered account code; recipient is selected by display name only (no recipient password). The transfer amount must be a positive whole number. Duplicate display names are rejected.
- Public leaderboard lists player display names and fictional balances (top 100).

D1 TABLES
The API automatically creates `game_scores` and `achievements` tables on first use. No manual SQL migration is required.

IMPORTANT
- This is fictional game currency only, not real money or a payment service.
- A public leaderboard exposes display names and balances to every visitor. Use display names and only include people who agree to be listed.
- Recipient name is the only recipient detail requested, but the sender still must be logged in with their own account code.
- A name-only recipient lookup requires unique display names. If two accounts share a name, rename one in the admin panel before transferring.
- Cloudflare deployment and real D1 testing are still required. The source archive does not update the live website automatically.
