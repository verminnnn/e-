# e&Bot — local-first bot platform

A JavaScript/Node.js web application for creating and managing Python and JavaScript bots. The website is hosted, while bot processes run on each user's own computer through the e&Bot PC runner. Supabase is used for authentication, project metadata, source files, and activity history.

## What's implemented in this first release

- Supabase email/password sign-up and sign-in.
- Per-user profiles, projects, and project file storage with Row Level Security.
- Dashboard with real project counts, live local process status, and recent activity.
- Studio with Monaco Editor (and a plain-text fallback), file creation/deletion/saving, startup-file setting, environment variables stored locally, start/stop controls, and live WebSocket console output.
- Local JavaScript (Node.js) and Python process execution through the PC companion runner.
- One-time PC pairing, remote Run/Stop/Restart, file sync, local-only environment variables, and live process logs.
- Per-project interactive chat that writes to the bot process standard input and streams its output back into Studio.
- Discord bot support by installing `discord.js` in a JavaScript project and using a local `DISCORD_TOKEN` environment variable. See below.

## Important runtime security boundary

The PC runner executes projects as child processes on the computer where the runner is installed, using that operating-system account's permissions. **This is not a hardened sandbox.** A bot can potentially read or modify files that account can access, use the network, or consume system resources. Only run code and dependencies you trust. The runner makes an outbound secure WebSocket connection and does not open an inbound port on your PC. Docker/microVM isolation, network policy, storage quotas, and CPU/RAM enforcement are not implemented.

## Requirements

- Node.js 22.4 or newer (the PC runner uses Node's built-in WebSocket client).
- A Supabase project with the SQL migration applied.
- Python 3 installed for Python bots.
- A modern browser. Monaco Editor and Iconify are loaded from their public CDNs; if these are unavailable, the Studio falls back to a basic text editor.

## Setup

1. Copy `.env.example` to `.env`.
2. Set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` to your Supabase project's URL and publishable key (or legacy anon key). Never put a Supabase service-role or secret key in this file.
3. Install packages with `npm install`.
4. Run `npm test` and `npm start` for a local development copy of the web app.
5. Open `http://127.0.0.1:4317`.
6. Create an account, then create a JavaScript or Python project. For the hosted website, connect a PC runner using the pairing steps below.

The `.env` file is intentionally excluded from Git. The publishable key is designed for browser clients; RLS policies protect the data. Do not replace it with a service-role or secret key.

## Supabase Auth email confirmation

The application uses Supabase Auth sign-up. Email confirmation is controlled by the Supabase project Auth settings, not by this local app. To turn it off, open **Supabase Dashboard → Authentication → Sign In / Providers → Email** and disable **Confirm email**. Add `http://127.0.0.1:4317/reset.html` to the Auth redirect URL allow list for password recovery. The app will also display the confirmation-required flow if that setting remains enabled. Do not disable confirmation for a public production service without considering account-abuse risk.

## Discord bot in a server

The project-creation dialog includes ready-to-edit Discord starter templates for both JavaScript and Python. They listen for `!ping` and reply `Pong!` in a Discord server. The runner installs declared Node.js dependencies and Python requirements the first time the project is run.

1. Create an application and bot in the Discord Developer Portal. Enable **Message Content Intent** because the starter reads message text.
2. Invite the bot to your server with only the permissions it needs (at minimum, viewing channels and sending messages in the target channel).
3. Open the Discord project in Studio and copy its project ID from the Studio URL.
4. The PC runner installs dependencies declared in the project's `package.json` or `requirements.txt` the first time you click Run.
5. Add `DISCORD_TOKEN` in Studio → Environment variables. The token is stored locally by the PC runner under `~/.ebot-runner/env/`; it is never synced to Supabase.
6. Click **Run locally**. The bot connects outbound to Discord and can respond to users while this computer and the bot process remain online.

Dependency installation executes package installer hooks using your local account. Install packages only from sources you trust. Never commit bot tokens or share the runner's local environment files.


## Enzonic Node.js Hosting

Choose Enzonic's **Node.js Hosting** product and the Node.js runtime. Do not create this as a Static Site.

- Repository root: leave as the default (the root contains `package.json` and `server.js`).
- Install command: `npm install`.
- Start command: `node server.js` (or `npm start`; both start the same entry point).
- Runtime: Node.js 22.4 or newer.
- Environment variable: `EBOT_HOSTED_MODE=true`.
- Enzonic assigns `SERVER_PORT`. The app reads it automatically and binds to `0.0.0.0`; do not enter an arbitrary port number or use `127.0.0.1` as the public bind address.

The repository root has a small `server.js` entry point that starts the Express application in `server/server.js`. The start script in `package.json` is also set to `node server.js`.

Hosted mode intentionally disables bot execution and project secret storage on Enzonic. This keeps arbitrary user code and bot secrets off the shared website server. The PC companion runner connects outbound to the website over WSS; Enzonic relays project commands, status, and logs, while the actual Python/Node process runs on the user's computer.

The active Supabase project URL and publishable key have safe public defaults in `server/services/supabase.js`. You can override them with `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` in Enzonic. **Never use or add a Supabase service-role key**. Database access must remain protected by Row Level Security (RLS).

Keep a local `.env` set to `HOST=127.0.0.1` and `PORT=4317` for private PC use. Hosted mode is detected from `SERVER_PORT`, an appropriate `PORT`, or `EBOT_HOSTED_MODE=true`.

## Local file layout

- `public/` — HTML, CSS, and browser JavaScript modules.
- `server/` — Express API, Supabase auth middleware, local process manager, and WebSocket log transport.
- `migrations/` — database schema and RLS policies.
- `runner/` — the PC companion script that connects to the hosted website.
- `tests/` — path validation tests.

PC workspaces and environment files are stored under `~/.ebot-runner/workspaces/` and `~/.ebot-runner/env/` on the computer running the companion script.

## Current scope and not-yet-implemented milestones

Paid billing, multi-device inventory (this release supports one active PC per account; the dashboard has a Disconnect PC action), secure container/microVM isolation, blueprint execution, AI code generation, and a generic package manager UI are not implemented in this release. The current PC runner supports one active paired computer per account. `blueprints.html` explicitly identifies the future milestone rather than pretending to provide an executable canvas. Discord, Telegram, Twitch, Slack, and HTTP bot logic can be written in the user's own bot source using their respective APIs, but only the Discord example above is documented here.

## Tests

`npm test` runs the local path validation and PC-runner bridge tests. The Supabase migration was applied to the configured `e&Bot` project and the initial public schema tables were verified. To verify sign-up, create a test user in the browser and check the Auth Users list and `public.projects` in the Supabase dashboard.

## Connect a PC runner

1. Sign in to the hosted website and open **Dashboard → Connect PC**.
2. Click **Download ebot-runner.js** in the pairing dialog and save the file.
3. Install Node.js 22.4 or newer on the PC that will host the bots.
4. Open Command Prompt or PowerShell in the folder containing the downloaded script and run the one-time command shown on the website:
   ```powershell
   node ebot-runner.js --pair YOUR-ONE-TIME-KEY
   ```
5. Keep the runner terminal open. It reconnects automatically if the connection drops. You can then open any project in Studio and use **Run locally**, **Stop**, **Restart**, and the project **Chat** tab.

Pairing keys expire after five minutes and work once. The runner stores a separate revocable device credential locally under `~/.ebot-runner/config.json`; it never copies or reuses your browser's Supabase session. Supabase stores only the SHA-256 hash of that device credential. Environment-variable values are stored in local runner files under `~/.ebot-runner/env/`; they are sent over the encrypted runner connection when saved, but are not written to the website database or logs.

The Chat tab sends each ordinary message to the running process's standard input. The default JavaScript and Python starter templates already read standard input; existing custom bots need a `process.stdin` or `input()` listener to receive chat messages. Replies written to standard output appear in the chat and console. Chat commands `/run`, `/stop`, `/restart`, `/status`, `/help`, and `/clear` control the project from Studio.

The runner executes code with the permissions of the Windows/macOS/Linux account running it. This is not a sandbox. Run only projects and dependencies you trust. Do not close the runner terminal while you need bots to stay online; stopping the runner shuts down its child processes.

