@echo off
setlocal
cd /d "%~dp0"
title DramaBox Web (ad-free)
set "NODE=node\node-v26.15.1-win-x64\node.exe"
if not exist "%NODE%" (
  echo Bundled Node runtime missing: %NODE%
  echo Re-extract the portable node folder into this directory.
  pause
  exit /b 1
)
echo Starting DramaBox web (zero ads) ...
"%NODE%" server.js --open
echo.
echo Server stopped.
pause
