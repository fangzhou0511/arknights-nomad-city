@echo off
setlocal
chcp 65001 >nul
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0工具\one-click.ps1"
set "result=%errorlevel%"
if "%result%"=="0" if /i not "%~1"=="--no-pause" start "" explorer.exe "%~dp0安装包\一键打包"
if /i not "%~1"=="--no-pause" pause
exit /b %result%
