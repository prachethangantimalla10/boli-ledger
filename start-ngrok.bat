@echo off
echo Starting Boli Ledger on your permanent domain: https://waged-unsuited-cover.ngrok-free.dev ...
"%~dp0ngrok.exe" http 3000 --url waged-unsuited-cover.ngrok-free.dev --config "%~dp0ngrok.yml"
pause
