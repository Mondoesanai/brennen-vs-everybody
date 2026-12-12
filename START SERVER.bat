@echo off
title Brennan vs. Everybody
cd /d "%~dp0"
if not exist node_modules (
  echo Installing packages, one moment...
  call npm install
)
echo Building the game...
call node scripts\build.mjs
echo.
echo Starting Brennan vs. Everybody on http://localhost:3390
echo Phones on the same Wi-Fi: use the invite link or QR code in the lobby.
echo Close this window to stop the game.
echo.
start "" http://localhost:3390
node server\index.js
pause
