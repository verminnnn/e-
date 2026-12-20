# e&Bot

e&Bot is a hosted bot-building dashboard with a project-scoped REST API. Your bot's Python or JavaScript code runs on your own PC. The e&Bot website stores project files, issues API credentials, reports bot status, stores logs, and relays messages from Studio Chat.

## What it does

- Supabase email/password authentication and per-user projects/files protected by Row Level Security.
- Studio with Monaco Editor (and a plain-text fallback), file creation/deletion/saving, startup-file selection, and API status/log/chat panels.
- A unique Bearer API token for each bot project. The token is shown only once; the database stores its SHA-256 hash.
- Hosted REST endpoints for bot metadata, project file access, heartbeats, command polling/acknowledgements, and logs.
- Python and JavaScript starter templates, plus Discord starter templates, that run locally and communicate with e&Bot over HTTPS.
- Project chat in Studio. Messages are queued by e&Bot and polled by your local bot script; bot replies appear in the chat panel.

## Important execution boundary

**The e&Bot website does not run your bot code.** You run your Python/Node.js process on your own computer. It makes outbound HTTPS requests to the hosted API, so you do not need to open a port on your PC or install a separate e&Bot runner.

The API token grants access to that one project. Keep it private, don't commit it to Git, and revoke or regenerate it immediately if it is exposed. Bot code and dependencies run with your local operating-system account's permissions; only run source code and packages you trust.

## Local bot setup

1. Sign in to the e&Bot website and create a Python or JavaScript project.
2. Open the project in Studio and click **Generate API token** in the Bot API panel. Copy the token immediately; e&Bot cannot display the raw token again.
3. Set the two environment variables on your own PC:
   - EBOT_API_URL=https://ascida.enzonic.dev/api/v1
   - EBOT_API_TOKEN=YOUR_PROJECT_TOKEN
4. Download/sync your project source files to the PC (or copy them from Studio), then start the script using your local Python or Node.js installation.
5. Keep the script running while you want the bot online. The starter script sends heartbeats every few seconds and polls for Studio Chat messages.

For JavaScript, install Node.js 22 or newer. For Python, install Python 3. The generated templates include a small API client helper and use Python's standard library or Node's built-in fetch.

Do not save the live API token in a source file. Use environment variables or a private local .env file that is excluded from version control. The generated .env.example contains placeholders only.

## API reference

Base URL:

https://ascida.enzonic.dev/api/v1

All endpoints below require:

Authorization: Bearer YOUR_PROJECT_TOKEN

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | /bot | Read basic project details and the latest bot status. |
| GET | /bot/files | Read project source files. |
| POST | /bot/heartbeat | Report online/offline status, runtime, message, and optional metadata. |
| GET | /bot/commands | Claim pending commands for this project. Poll every few seconds from one bot process. |
| POST | /bot/commands/:commandId/complete | Acknowledge a claimed command and optionally return a result. |
| POST | /bot/logs | Send a log entry. Use kind: "chat" for a reply displayed in Studio Chat. |

Heartbeat example:

~~~json
{
  "status": "online",
  "runtime": "python",
  "message": "Connected"
}
~~~

Chat reply example:

~~~json
{
  "message": "Hello from my bot",
  "kind": "chat"
}
~~~

Studio queues normal messages using command type "message" and text in payload.text. Quick controls queue start, stop, restart, or status command types. Your local bot decides how to handle those commands and calls the completion endpoint after handling them. For example, a stop command can stop the bot's own loop; restart requires the local process to be started again on your PC.

GET /bot/commands claims pending commands. Use a single polling worker per project to avoid competing consumers. If the local script crashes after claiming a command, that command remains claimed and is not automatically re-queued.

## Security design

- Tokens are generated from cryptographically secure random bytes and prefixed with ebot_.
- Only the SHA-256 hash and a short display prefix are stored in public.project_api_keys.
- Token lookup is restricted with Supabase Row Level Security using a server-provided request header containing the presented token.
- API permissions are scoped to the project that issued the token.
- No Supabase service-role key is included in the public app.
- RLS is enabled for project API keys, bot status, commands, and logs.
- A project has at most one active token. Regenerating revokes the previous token; revoking disables it immediately.

## Enzonic Node.js Hosting

Use Enzonic's **Node.js Hosting** product, not Static Site hosting.

- Repository root: default (root contains package.json and server.js).
- Install command: npm install.
- Start command: node server.js or npm start.
- Runtime: Node.js 22 or newer.
- Environment variable: EBOT_HOSTED_MODE=true.
- Enzonic supplies SERVER_PORT; the application reads it automatically and binds to 0.0.0.0.

The publishable Supabase key is intended for browser clients. Database access is restricted by Row Level Security. Never add a Supabase service-role or secret key to browser code, public configuration, or this repository.

## Supabase migration

Apply the SQL migrations in order for a fresh project. migrations/004_project_api.sql creates the per-project API credentials, status, command queue, and log tables and their RLS policies. The previous 003_runner_devices.sql migration is retained as historical migration history; the current app no longer uses a companion runner.
