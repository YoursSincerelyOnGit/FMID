@echo off
setlocal
cd /d "%~dp0apps\web" || goto failed

where npm.cmd >nul 2>nul || goto need_node
node -e "if (Number(process.versions.node.split('.')[0]) < 22 || (process.versions.node.split('.')[0] === '22' && Number(process.versions.node.split('.')[1]) < 12)) process.exit(1)" || goto need_node

if exist ".env.dev.local" goto ready
if exist ".env.local" goto ready
echo Ask your team lead for the testing project's .env.dev.local file.
echo Put it in "%CD%" and run this launcher again.
goto failed

:ready
if exist "node_modules\.bin\vite.cmd" goto start
echo Installing the app's dependencies for the first run...
call npm.cmd ci || goto failed

:start
echo Opening FMID in your browser. Keep this window open while testing.
call npm.cmd run dev -- --open
if errorlevel 1 goto failed
exit /b 0

:need_node
echo Install Node.js 24 LTS with npm, then run this launcher again.
:failed
pause
exit /b 1
