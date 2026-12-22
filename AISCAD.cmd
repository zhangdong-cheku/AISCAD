@echo off
if "%~1"=="" (
    start "" "%~dp0AISCAD.exe"
    exit /b 0
)
start "" /wait "%~dp0AISCAD.exe" %*
exit /b %ERRORLEVEL%
