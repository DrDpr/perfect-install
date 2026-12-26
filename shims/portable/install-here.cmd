@echo off
rem Builds and installs this folder as it is.
where node >nul 2>nul
if errorlevel 1 (
  echo This needs Node.js. Get it at https://nodejs.org, then run this again.
  pause
  exit /b 13
)
node "%~dp0perfect-install\bin\pfi.mjs" --repo "%~dp0." --here %*
