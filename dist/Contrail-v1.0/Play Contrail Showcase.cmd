@echo off
rem Contrail showcase (hangar, motion rig, airshow demo, atlas). Same server as the game.
cd /d "%~dp0"
where node >nul 2>nul
if %errorlevel%==0 (
  start "Contrail server" /min node serve.mjs 5210
) else (
  start "Contrail server" /min powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1" -Port 5210
)
timeout /t 2 /nobreak >nul
start "" msedge --force_high_performance_gpu --new-window "http://localhost:5210/showcase.html"
