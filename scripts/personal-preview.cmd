@echo off
rem Observable Personal: fictional local preview (no real collection). Double-click, or run from the repository folder.
where node >nul 2>nul || (echo Node.js 22 or newer is required: https://nodejs.org & exit /b 1)
call npm run personal:demo
