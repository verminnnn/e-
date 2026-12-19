@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js 22 or newer is required. Install it from https://nodejs.org/ & pause & exit /b 1)
if not exist .env (
  copy .env.example .env >nul
  echo Created .env from .env.example. Edit it with your Supabase URL and publishable key, then run this file again.
  notepad .env
  pause
  exit /b 0
)
echo Installing platform dependencies...
npm install || (echo Dependency installation failed. Check your internet connection and try again. & pause & exit /b 1)
echo Starting e&Bot at http://127.0.0.1:4317
npm start
pause
