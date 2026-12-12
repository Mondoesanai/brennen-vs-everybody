@echo off
title Reset the gift message
cd /d "%~dp0"
node scripts\reset-gift.mjs
echo.
pause
