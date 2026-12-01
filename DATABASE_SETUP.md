# FreeSQLDatabase Account Setup

## Create the users table

In the FreeSQLDatabase control panel, open the database's phpMyAdmin or SQL tool and run the contents of `schema.sql`. It creates a unique email column and a password-hash column; plaintext passwords are never stored.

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

Signup sends a verification code first. The second submission verifies that code, hashes the password server-side with scrypt, and inserts the account into MySQL. Login checks the stored hash. Existing accounts created before this change in browser local storage are not migrated; they need to register again.

For a public site, deploy `server.js` to a Node host and set all `.env` values in that host's environment settings. Change `window.EVENTY_API_BASE_URL` in `index.html` to that server's HTTPS URL, and set `FRONTEND_ORIGINS` to your GitHub Pages origin. Do not expose the database credentials in frontend files.

Event data still uses browser local storage and is not shared between visitors yet.