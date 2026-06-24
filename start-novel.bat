@echo off
setlocal
REM ASCII-only so default cmd.exe code page doesn't garble.
cd /d "%~dp0"

echo ==========================================
echo   AI Novel Edit - backend + frontend
echo ==========================================

REM --- prerequisite: claude CLI must be installed and logged in (subscription) ---
where claude >nul 2>&1
if errorlevel 1 (
  echo [WARN] claude CLI not found in PATH.
  echo        Text generation needs it. Install Claude Code and run: claude  (then log in)
  echo.
)

REM --- backend venv ---
if not exist "%~dp0server\.venv\Scripts\python.exe" (
  echo [setup] creating backend venv ...
  py -m venv "%~dp0server\.venv"
  "%~dp0server\.venv\Scripts\python.exe" -m pip install -q --upgrade pip
  "%~dp0server\.venv\Scripts\python.exe" -m pip install -q -r "%~dp0server\requirements.txt"
)

echo [1/2] backend (new window, port 8770) ...
start "Novel - Backend" cmd /k "cd /d ""%~dp0server"" && .venv\Scripts\python.exe -X utf8 run_dev.py"

echo [2/2] frontend (new window, vite) ...
if not exist "%~dp0node_modules\" (
  start "Novel - Frontend" cmd /k "cd /d ""%~dp0"" && npm install && npm run dev"
) else (
  start "Novel - Frontend" cmd /k "cd /d ""%~dp0"" && npm run dev"
)

echo.
echo Waiting 6 seconds ...
timeout /t 6 /nobreak >nul
start "" "http://localhost:5173"

echo.
echo Backend health: http://127.0.0.1:8770/health
echo Frontend:       http://localhost:5173
echo.
pause
