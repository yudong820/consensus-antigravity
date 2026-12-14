@echo off
setlocal
node "%~dp0bridge.cjs" logout
set "result=%errorlevel%"
if not "%~1"=="--quiet" pause
exit /b %result%
