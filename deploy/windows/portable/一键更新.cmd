@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -STA -ExecutionPolicy RemoteSigned -File "%~dp0update-game.ps1" %*
if errorlevel 1 echo Update failed.
pause
