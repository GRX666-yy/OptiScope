@echo off
cd /d "%~dp0"
if not exist "release\OptiScope-Local\OptiScope.exe" (
    echo Build the desktop application first. See desktop\README.md
    pause
    exit /b 1
)
start "" "release\OptiScope-Local\OptiScope.exe"
