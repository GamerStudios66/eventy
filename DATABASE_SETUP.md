# FreeSQLDatabase Account Setup

## Create the database tables

In the FreeSQLDatabase control panel, select your database, open its phpMyAdmin **SQL** tab, and run the contents of `schema.sql`. It creates the `users` table if needed and adds an `events` table with multiple events per date. The email and event-date indexes are sized for older MySQL 767-byte key limits. Plaintext passwords are never stored.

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

Events are now loaded from MySQL after login. Creating an event stores its author; only that author or the admin can delete it. Existing events in browser local storage are not migrated; add them again after the new `events` table is created.

For a public site, deploy `server.js` to a Node host and set all `.env` values in that host's environment settings. Set `window.EVENTY_API_BASE_URL` in `index.html` to the backend's HTTPS URL, and set `FRONTEND_ORIGINS` to the GitHub Pages origin (for example, `https://gamerstudios66.github.io`, without `/eventy`). Set `ADMIN_EMAIL` to the administrator account's email. A separate random `SESSION_SECRET` is recommended; if omitted, the server derives a session-signing key from `GOOGLE_APPS_SCRIPT_SECRET`.

Do not expose database, Apps Script, or session secrets in frontend files or commit `.env`.