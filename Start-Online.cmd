@echo off
cd /d "%~dp0"
set PYTHONUTF8=1
if not exist ".venv\Scripts\python.exe" (
    echo Python environment missing. See ONLINE.md
    pause
    exit /b 1
)
".venv\Scripts\python.exe" -B -c "import uvicorn, starlette, scipy, ortools"
if errorlevel 1 (
    echo Install online dependencies first. See ONLINE.md
    pause
    exit /b 1
)
echo Local API for WeChat DevTools only. Press Ctrl+C to stop.
".venv\Scripts\python.exe" -B online.py
if errorlevel 1 pause
