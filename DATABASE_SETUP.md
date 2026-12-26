# TiDB Cloud Starter Setup

## Create the database

Create a **MySQL-compatible TiDB Cloud Starter** instance. In the TiDB console, open the instance's **Connect** dialog and choose a public connection. Copy the hostname, port, username, and generated password exactly as shown. Starter usernames include an instance/account prefix; don't shorten them.

TiDB Cloud Starter provides the `test` database in its standard connection setup. Select `test` in TiDB SQL Editor (or run `USE test;`), then run the complete contents of `schema.sql`. Set Render's `DB_NAME` to `test`. The FreeSQLDatabase instance has expired, so this is a fresh database: use `schema.sql`, not `migration_shared_features.sql`. Existing account and event rows from the expired host cannot be recovered unless you previously exported them.

The vote tables intentionally use indexes without SQL foreign-key constraints. This avoids requiring the TiDB application user to have the `REFERENCES` privilege; the backend validates records and explicitly deletes related vote rows when an account, event, or suggestion is deleted. If an earlier run stopped with a `REFERENCES command denied` error, rerun the updated `schema.sql`; its `CREATE TABLE IF NOT EXISTS` statements will keep already-created tables and create the remaining ones.

If TiDB reports `CREATE command denied`, the SQL Editor is connected as a user without database DDL permission. Check the selected database and account with `SELECT DATABASE(), CURRENT_USER();` and inspect permissions with `SHOW GRANTS;`. Sign in/connect with the TiDB instance owner/admin account, or have that administrator grant the application account the needed permissions (replace the username if the error shows a different one):

```sql
GRANT CREATE, ALTER, INDEX, SELECT, INSERT, UPDATE, DELETE ON `test`.*
TO 'b7XRA5yUQC2PqQk.gamer._3MvuDp1R'@'%';
```

Then rerun `schema.sql`. Do not grant privileges globally; scope them to the `test` database.

## Configure Render

In Render → your Eventy service → **Environment**, replace the old `DB_*` values with the TiDB connection details:

```env
DB_HOST=hostname-from-the-TiDB-Connect-dialog
DB_PORT=4000
DB_USER=exact-prefixed-username-from-TiDB
DB_PASSWORD=generated-TiDB-password
DB_NAME=test
DB_SSL=true
```

Use the port shown by TiDB's Connect dialog (Starter commonly uses `4000`; use the displayed value if different). Keep the other Render variables (`GOOGLE_APPS_SCRIPT_URL`, `GOOGLE_APPS_SCRIPT_SECRET`, `SESSION_SECRET`, `ADMIN_EMAIL`, and `FRONTEND_ORIGINS`) unchanged. Save and redeploy Render. For local backend testing, put the same database values in the private project `.env` and restart `node server.js`.

TiDB Cloud Starter public connections require TLS 1.2 or newer. The backend enables verified TLS when `DB_SSL=true`, using the Node.js system trust store; it does not disable certificate verification.

In TiDB Cloud networking settings, allow connections from the Render service's outbound IP range(s). Render outbound ranges depend on the service/plan; use the ranges shown by Render if available. Avoid opening the database to all IPs unless you accept that exposure.

## Free-tier limits

TiDB Cloud Starter currently advertises a $0 monthly allowance. Published limits are 5 GiB row storage, 5 GiB columnar storage, and 50 million request units per eligible instance per month. It is not unlimited or a guarantee of permanent free hosting: pricing and quotas can change, and usage beyond the allowance may be billed. Check TiDB's current pricing and configure available spend controls.

Official references: [Starter connection overview](https://docs.pingcap.com/tidbcloud/connect-to-tidb-cluster-serverless/), [public endpoint and username](https://docs.pingcap.com/tidbcloud/connect-via-standard-connection-serverless/), [TLS requirements](https://docs.pingcap.com/tidbcloud/secure-connections-to-serverless-clusters/), and [TiDB Cloud pricing](https://www.pingcap.com/pricing/).

## What the database stores

`users` stores email, display name, resized profile photo, and a salted scrypt password hash. `events` stores shared events and attendance totals. `event_votes` stores one availability response per user/event. `suggestions` stores public suggestions and totals; `suggestion_votes` stores one current thumbs-up/down vote per user/suggestion.

Do not commit `.env`, or put database, Apps Script, or session secrets in frontend files.