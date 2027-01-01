@echo off
setlocal
cd /d "%~dp0"
set "PYTHONUTF8=1"
where python.exe >nul 2>&1 || (echo Install Python 3.14 from python.org with PATH enabled. & exit /b 1)
where node.exe >nul 2>&1 || (echo Install Node.js 24 LTS from nodejs.org. & exit /b 1)
if not exist ".venv\Scripts\python.exe" python.exe -m venv .venv
if errorlevel 1 exit /b 1
".venv\Scripts\python.exe" -m pip install --disable-pip-version-check -r requirements.txt
if errorlevel 1 exit /b 1
".venv\Scripts\python.exe" scripts\install_models.py
if errorlevel 1 echo Some AI models are unavailable. See docs\OPERATIONS.md for manual setup.
call npm.cmd ci --prefix server\ocr --ignore-scripts --no-audit --no-fund
if errorlevel 1 exit /b 1
if not exist "web\out\index.html" (
 call npm.cmd ci --prefix web --legacy-peer-deps --no-audit --no-fund
 if errorlevel 1 exit /b 1
 call npm.cmd --prefix web run compact
 if errorlevel 1 exit /b 1
)
where ffmpeg.exe >nul 2>&1 || echo Install FFmpeg and FFprobe on PATH to enable audio and video.
".venv\Scripts\python.exe" -m server.manage init
exit /b %errorlevel%
