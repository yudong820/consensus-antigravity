@echo off
setlocal
node "%~dp0bridge.cjs" status
set "result=%errorlevel%"
if not "%~1"=="--quiet" pause
exit /b %result%
