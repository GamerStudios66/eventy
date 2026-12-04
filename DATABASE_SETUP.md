# FreeSQLDatabase Account Setup

## Apply the database schema

Because your database already has `users` and `events`, run `migration_shared_features.sql` **once** in the FreeSQLDatabase phpMyAdmin **SQL** tab. It adds shared profile photos and attendance counters, and creates `event_votes`, `suggestions`, and `suggestion_votes`. The vote tables use numeric user IDs to fit older MySQL 767-byte index limits and enforce one current vote per user.

For a brand-new database, run `schema.sql` instead; it creates all five tables. Do not run the migration repeatedly, because its `ALTER TABLE` statements are intentionally one-time operations.

Passwords remain server-side scrypt hashes. Profile photos are center-cropped and resized in the browser to 256 × 256 JPEG before upload, then stored in the user's database record. Event attendance counters are stored in `events` and maintained transactionally with each user's vote. Suggestions include their author, creation time, target event date, and vote totals.

## Configure the Node server

Add these values to the existing `.env` file in the project root using the connection details from FreeSQLDatabase. Keep the existing Google Apps Script settings too:

```env
DB_HOST=the-hostname-from-your-database-panel
DB_PORT=3306
DB_USER=the-database-username
DB_PASSWORD=the-database-password
DB_NAME=the-database-name
```

Do not commit `.env`. `.env.example` is only a template. Restart `node server.js` after changing the file.

Signup sends a verification code first. The second submission verifies that code, hashes the password server-side with scrypt, and inserts the account into MySQL. Login checks the stored hash and returns a signed, seven-day session token. After deploying this version, users need to sign in again to obtain a token.

Events are loaded from MySQL after login. Each account can set one attendance response per event and change it later. Event authors and admins can delete events. Suggestions are shared with signed-in users; each user can switch between thumbs up and thumbs down, with totals saved in MySQL.

For a public site, deploy `server.js` to a Node host and set all `.env` values in that host's environment settings. Set `window.EVENTY_API_BASE_URL` in `index.html` to the backend's HTTPS URL, and set `FRONTEND_ORIGINS` to the GitHub Pages origin (for example, `https://gamerstudios66.github.io`, without `/eventy`). Set `ADMIN_EMAIL` to the administrator account's email. A separate random `SESSION_SECRET` is recommended; if omitted, the server derives a session-signing key from `GOOGLE_APPS_SCRIPT_SECRET`. All users should sign in again after deployment to refresh their session.

Do not expose database, Apps Script, or session secrets in frontend files or commit `.env`.