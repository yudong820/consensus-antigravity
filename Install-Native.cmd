@echo off
setlocal
node "%~dp0maintain.cjs" setup native
set "result=%errorlevel%"
if not "%~1"=="--quiet" pause
exit /b %result%
