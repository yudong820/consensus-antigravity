@echo off
setlocal
node "%~dp0bridge.cjs" login
set "result=%errorlevel%"
if not "%~1"=="--quiet" pause
exit /b %result%
