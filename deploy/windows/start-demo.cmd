@echo off
setlocal
cd /d "%~dp0"
node launcher.mjs --client --demo
if errorlevel 1 pause
