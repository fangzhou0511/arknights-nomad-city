@echo off
setlocal
powershell.exe -NoLogo -NoProfile -STA -ExecutionPolicy RemoteSigned -File "%~dp0client-update.ps1" -Rollback %*
set "result=%errorlevel%"
if not "%result%"=="0" pause
exit /b %result%
