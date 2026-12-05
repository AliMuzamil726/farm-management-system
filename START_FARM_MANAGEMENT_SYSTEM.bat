@echo off
setlocal
title Farm Management System
cd /d "%~dp0"

echo ============================================
echo  Farm Management System
echo ============================================
echo.

where python >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Python was not found. Install Python 3.10+ from https://www.python.org/downloads/ and tick "Add Python to PATH".
  pause
  exit /b 1
)
where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js was not found. Install Node.js 18+ from https://nodejs.org/
  pause
  exit /b 1
)
where npm >nul 2>nul
if errorlevel 1 (
  echo [ERROR] npm was not found. Reinstall Node.js from https://nodejs.org/
  pause
  exit /b 1
)

if not exist "backend\.venv\Scripts\python.exe" (
  echo Creating backend virtual environment...
  python -m venv backend\.venv
  if errorlevel 1 ( echo [ERROR] Could not create the virtual environment. & pause & exit /b 1 )
)
echo Installing backend libraries...
backend\.venv\Scripts\python.exe -m pip install --upgrade pip
backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
if errorlevel 1 ( echo [ERROR] Backend library installation failed. & pause & exit /b 1 )

if not exist "frontend\node_modules" (
  echo Installing frontend libraries ^(first run only^)...
  pushd frontend
  call npm install
  if errorlevel 1 ( echo [ERROR] Frontend library installation failed. & popd & pause & exit /b 1 )
  popd
)

echo Starting backend on http://127.0.0.1:8000 ...
start "Farm Management System - Backend" cmd /k "cd /d %~dp0backend && .venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000"
echo Starting frontend on http://127.0.0.1:5173 ...
start "Farm Management System - Frontend" cmd /k "cd /d %~dp0frontend && npm run dev"

echo Waiting for the app to start...
timeout /t 5 /nobreak >nul
start "" http://127.0.0.1:5173
echo.
echo App opened at http://127.0.0.1:5173
echo Login with username: admin   password: admin123
echo Keep the backend and frontend windows open while using it.
pause
