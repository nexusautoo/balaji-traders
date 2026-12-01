@echo off
cd /d "%~dp0"
title BALAJI TRADERS - Nexus Solutions
echo ========================================================
echo   BALAJI TRADERS PLATFORM (NEXUS SOLUTIONS)
echo   Starting on http://127.0.0.1:8000
echo ========================================================

if /I "%~1"=="--rebuild" goto build_ui
if not exist "frontend\dist\index.html" goto build_ui
goto free_port

:build_ui
echo [1/2] Building frontend...
pushd frontend
call npm.cmd run build
if errorlevel 1 (
    popd
    echo [ERROR] Frontend build failed.
    pause
    exit /b 1
)
popd

:free_port
powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort 8000 -ErrorAction SilentlyContinue | Where-Object { $_.OwningProcess -gt 0 } | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }" >nul 2>nul

echo [2/2] Starting platform and opening browser...
echo       Keep this window open while using the app. Press Ctrl+C to stop.
echo.

start "" cmd /c "timeout /t 2 /nobreak >nul && start http://127.0.0.1:8000"
cd /d "%~dp0backend"
python -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 1
pause
