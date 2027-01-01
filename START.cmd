@echo off
setlocal
cd /d "%~dp0"
title ERTH - Local Archive
set "PYTHONUTF8=1"
if not exist ".venv\Scripts\python.exe" call INSTALL.cmd
if errorlevel 1 goto fail
if not exist "web\out\index.html" call INSTALL.cmd
if errorlevel 1 goto fail
if not exist "server\ocr\node_modules\tesseract.js\package.json" call INSTALL.cmd
if errorlevel 1 goto fail
".venv\Scripts\python.exe" scripts\open_local.py
if errorlevel 1 goto fail
exit /b 0
:fail
echo ERTH could not start. See docs\OPERATIONS.md
pause
exit /b 1
