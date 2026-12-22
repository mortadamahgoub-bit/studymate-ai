@echo off
title Study mate AI
cd /d "%~dp0"
set "PATH=%PATH%;%ProgramFiles%\nodejs;%APPDATA%\npm"

where node >nul 2>nul
if not errorlevel 1 goto havenode
echo.
echo  Node.js is needed. Installing it now. Please wait, and click Yes if Windows asks.
echo.
winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
set "PATH=%PATH%;%ProgramFiles%\nodejs"
where node >nul 2>nul
if not errorlevel 1 goto havenode
echo.
echo  Could not install Node.js automatically.
echo  1. On the page that opens, click "Get Node.js" and install it.
echo  2. Then double-click START.bat again.
echo.
start "" https://nodejs.org/en/download
pause
exit /b

:havenode
if exist "node_modules\unpdf\package.json" if exist "node_modules\@anthropic-ai\sdk\package.json" goto ready
echo.
echo  Setting up Study mate AI. This takes about a minute the first time...
echo.
call npm install --no-audit --no-fund
if exist "node_modules\unpdf\package.json" goto ready
echo.
echo  Setup failed. Check your internet connection, then double-click START.bat again.
echo  If it still fails, take a photo of this window and send it to Claude.
echo.
pause
exit /b

:ready
set "OPEN_BROWSER=1"
:run
node server.mjs
if "%errorlevel%"=="3" goto restart
echo.
echo  Study mate AI stopped. Take a photo of this window if you saw an error above.
pause
exit /b

:restart
set "OPEN_BROWSER=0"
if exist "node_modules\unpdf\package.json" goto run
call npm install --no-audit --no-fund
goto run
