#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then echo "Install Node.js 22 or newer first." >&2; exit 1; fi
if [ ! -f .env ]; then cp .env.example .env; echo "Edit .env with your Supabase URL and publishable key, then run this script again."; exit 1; fi
npm install
npm start
