@echo off
title TypeArena Multiplayer Server
cd /d "%~dp0"

echo Starting TypeArena Multiplayer Server...
if not exist "shared\dist\index.js" (
  echo Building shared package...
  call npm run build:shared
)
if not exist "server\dist\index.js" (
  echo Building server package...
  call npm run build:server
)
if not exist "client\dist\index.html" (
  echo Building website...
  call npm run build:client
)

echo.
node server\dist\index.js
echo.
pause
