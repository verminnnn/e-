# e&Bot — local-first bot platform

A JavaScript/Node.js web application for creating and managing Python and JavaScript bots. The web app and bot processes run on the user's computer. Supabase is used for authentication, project metadata, source files, and activity history.

## What's implemented in this first release

- Supabase email/password sign-up and sign-in.
- Per-user profiles, projects, and project file storage with Row Level Security.
- Dashboard with real project counts, live local process status, and recent activity.
- Studio with Monaco Editor (and a plain-text fallback), file creation/deletion/saving, startup-file setting, environment variables stored locally, start/stop controls, and live WebSocket console output.
- Local JavaScript (Node.js) and Python process execution.
- Discord bot support by installing `discord.js` in a JavaScript project and using a local `DISCORD_TOKEN` environment variable. See below.

## Important runtime security boundary

This release executes a project as a child process on the same computer, using the current operating-system user's permissions. **This is not a hardened sandbox.** A bot can potentially read or modify files that the current OS account can access, use the network, or consume system resources. Only run code and dependencies you trust. The local service binds to `127.0.0.1`; do not bind it to a public interface or expose it through a tunnel. Docker/microVM isolation, network policy, storage quotas, CPU/RAM enforcement, and a remote hosting control plane are not implemented yet.

## Requirements

- Node.js 22 or newer.
- A Supabase project with the SQL migration applied.
- Python 3 installed for Python bots.
- A modern browser. Monaco Editor and Iconify are loaded from their public CDNs; if these are unavailable, the Studio falls back to a basic text editor.

## Setup

1. Copy `.env.example` to `.env`.
2. Set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` to your Supabase project's URL and publishable key (or legacy anon key). Never put a Supabase service-role or secret key in this file.
3. Install packages with `npm install`.
4. Run `npm test` and `npm start`.
5. Open `http://127.0.0.1:4317`.
6. Create an account, then create a JavaScript or Python project.

The `.env` file is intentionally excluded from Git. The publishable key is designed for browser clients; RLS policies protect the data. Do not replace it with a service-role or secret key.

## Supabase Auth email confirmation

The application uses Supabase Auth sign-up. Email confirmation is controlled by the Supabase project Auth settings, not by this local app. To turn it off, open **Supabase Dashboard → Authentication → Sign In / Providers → Email** and disable **Confirm email**. Add `http://127.0.0.1:4317/reset.html` to the Auth redirect URL allow list for password recovery. The app will also display the confirmation-required flow if that setting remains enabled. Do not disable confirmation for a public production service without considering account-abuse risk.

## Discord bot in a server

The project-creation dialog includes ready-to-edit Discord starter templates for both JavaScript and Python. They listen for `!ping` and reply `Pong!` in a Discord server.

1. Create an application and bot in the Discord Developer Portal. Enable **Message Content Intent** because the starter reads message text.
2. Invite the bot to your server with only the permissions it needs (at minimum, viewing channels and sending messages in the target channel).
3. Open the Discord project in Studio and copy its project ID from the Studio URL.
4. Install the template's dependency from the e&Bot project directory:
   - JavaScript: `npm install --prefix .ebot/workspaces/<project-id>`
   - Python on Windows: `python -m venv .ebot/workspaces/<project-id>/.venv` then `.ebot\workspaces\<project-id>\.venv\Scripts\python.exe -m pip install -r .ebot\workspaces\<project-id>\requirements.txt`
   - Python on macOS/Linux: `python3 -m venv .ebot/workspaces/<project-id>/.venv` then `.ebot/workspaces/<project-id>/.venv/bin/python -m pip install -r .ebot/workspaces/<project-id>/requirements.txt`
5. Add `DISCORD_TOKEN` in Studio → Environment variables. The token is stored only in `.ebot/workspaces/<project-id>/.env.local` on this computer; it is never synced to Supabase.
6. Click **Run locally**. The bot connects outbound to Discord and can respond to users while this computer and the bot process remain online.

Dependency installation executes package installer hooks using your local account. Install packages only from sources you trust. Never commit bot tokens or share your `.env.local` file.


## Deploying the website on Enzonic

**Do not create this repository as a Static Site.** This repository contains an Express server and WebSocket endpoint; deploy it as an Enzonic Deploy server/Node.js app so the server process can listen for requests.

- Install command: `npm install`
- Start command: `npm start`
- Set `HOST=0.0.0.0`.
- Let Enzonic supply its allocated `SERVER_PORT` or `PORT`; do not hard-code a public port.
- Set `EBOT_HOSTED_MODE=true` for the public deployment.

Hosted mode intentionally disables bot execution and project secret storage. This prevents a public website from running arbitrary user code on the shared Enzonic host. The website can manage accounts and project source files, but running bots on each user's PC still requires a separate local companion runner; that cross-device runner is not implemented yet. Keep the local `.env` set to `HOST=127.0.0.1` for private PC use.

## Enzonic Deploy configuration

This repository is an **Express server**, not a static-site build. For Enzonic's **Node.js Hosting** product, select the Node.js runtime and use the startup settings below. Do not create it as a static site.

- Install command: `npm install`
- Build command: leave blank
- Start command: `node server.js` (or `npm start`)
- Publish/output directory: not applicable to server mode
- Environment variable: `EBOT_HOSTED_MODE=true`
- Enzonic Node.js Hosting supplies `SERVER_PORT`; the app reads it and binds to `0.0.0.0`. Other hosts may supply `PORT`.
- The repository root now contains `server.js`, so the exact startup command `node server.js` works.

The active Supabase project URL and publishable key have safe public defaults in `server/services/supabase.js`. You can override them with `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` in Enzonic. **Never use or add a Supabase service-role key**. The publishable key is intended for browser clients; database access is protected by RLS.

Hosted mode intentionally disables bot execution and local secret-file storage on the public server. User bots are not run by this website; a separate local companion runner is still required for execution on each user's computer.

## Local file layout

- `public/` — HTML, CSS, and browser JavaScript modules.
- `server/` — Express API, Supabase auth middleware, local process manager, and WebSocket log transport.
- `migrations/` — database schema and RLS policies.
- `desktop-runner/` — desktop app packaging direction.
- `tests/` — path validation tests.

Local workspaces and environment files are stored under `.ebot/workspaces/` and excluded from Git.

## Current scope and not-yet-implemented milestones

Cloud hosting, paid billing, admin controls, remote desktop-device registration, a secure container/microVM worker, blueprint execution, AI code generation, generic package manager UI, and multi-tenant remote bot chat relay are not implemented in this release. `blueprints.html` explicitly identifies the future milestone rather than pretending to provide an executable canvas. Discord, Telegram, Twitch, Slack, and HTTP bot logic can be written in the user's own bot source using their respective APIs, but only the Discord example above is documented here.

## Tests

`npm test` runs the local path validation tests. The Supabase migration was applied to the configured `e&Bot` project and the initial public schema tables were verified. To verify sign-up, create a test user in the browser and check the Auth Users list and `public.projects` in the Supabase dashboard.
