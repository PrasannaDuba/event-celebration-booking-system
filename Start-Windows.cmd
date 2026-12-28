@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 goto neednode
where npm.cmd >nul 2>&1
if errorlevel 1 goto neednode
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>24||(a===24&&b>=14)?0:1)"
if errorlevel 1 goto neednode
if not exist "node_modules\express\package.json" (
  call npm.cmd ci
  if errorlevel 1 goto problem
)
if not exist ".env" (
  call npm.cmd run setup
  if errorlevel 1 goto problem
  echo Save your admin password before closing this window.
)
echo Open http://127.0.0.1:3000/ in your browser once the server starts.
echo Keep this window open. Press Ctrl+C to stop the server.
call npm.cmd start
if errorlevel 1 goto problem
exit /b 0
:neednode
echo Install Node.js 24.14 or later from https://nodejs.org/ and try again.
pause
exit /b 1
:problem
echo Startup failed. Read the message above and the README.md file.
pause
exit /b 1
