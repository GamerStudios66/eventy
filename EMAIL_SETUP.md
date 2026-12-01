# Email Setup

## Google Apps Script

1. Create a Google Apps Script project while signed in as `gamer.studios16.official@gmail.com`, then paste in `apps-script/Code.gs`.
2. In **Project Settings**, set the script time zone to the one used for your events.
3. In **Project Settings > Script properties**, add `EVENTY_SHARED_SECRET` with a long random value.
4. Deploy as a **Web app**, choose **Execute as me**, and allow access to anyone. The shared secret restricts requests to the Eventy backend. Google will prompt you to authorize email and spreadsheet access.
5. Copy the deployment URL ending in `/exec` and set `GOOGLE_APPS_SCRIPT_URL` in the Node server environment. Set `GOOGLE_APPS_SCRIPT_SECRET` to the same value as the script property. Never put this secret in browser code or commit it.
6. Restart the Node server. The first reminder registration creates a private spreadsheet and a daily 9 AM trigger; reminders are sent on the event date. The time zone is the Apps Script project time zone.

After changing `apps-script/Code.gs`, update the existing web app deployment to a new version in **Deploy > Manage deployments > Edit > New version > Deploy**. The deployment URL stays the same.

The app's frontend defaults to `http://localhost:3000` for its email API. For a hosted backend, set `window.EVENTY_API_BASE_URL` in `index.html` to the public Node server URL.

Email verification only allows account creation after the recipient enters the six-digit code. Event reminders are queued for the email of the account creating the event. The current app stores accounts and events in browser local storage, so this reminder path is suitable for a small/private deployment; a public deployment should move identity and event authorization to a persistent authenticated backend.