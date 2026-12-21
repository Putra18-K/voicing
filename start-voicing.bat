@echo off
setlocal EnableDelayedExpansion
cd /d "%~dp0"

echo ========================================================
echo   Voicing — Local English & Japanese Speaking Coach
echo ========================================================

REM 1. Check Python & uvicorn
where python >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Python is not installed or not on PATH.
    pause
    exit /b 1
)

python -c "import fastapi, uvicorn, httpx, edge_tts, websockets" >nul 2>&1
if errorlevel 1 (
    echo [1/4] Installing missing Python dependencies...
    python -m pip install -r backend\requirements.txt
    if errorlevel 1 (
        echo [ERROR] Failed to install backend dependencies.
        pause
        exit /b 1
    )
)

REM 2. Build frontend once if dist/ is missing
if not exist "frontend\dist\index.html" (
    echo [2/4] Building frontend bundle...
    pushd frontend
    if not exist "node_modules" call npm install
    call npm run build
    if errorlevel 1 (
        echo [ERROR] Frontend build failed.
        popd
        pause
        exit /b 1
    )
    popd
)

set "URL=http://127.0.0.1:8787"

REM 3. Start backend only if port 8787 isn't already healthy
curl -fsS "%URL%/api/health" >nul 2>&1
if errorlevel 1 (
    echo [3/4] Starting backend server on %URL% ...
    start "Voicing Backend" cmd /k "cd /d ""%~dp0"" && python -m uvicorn backend.main:app --host 127.0.0.1 --port 8787"

    set "READY=0"
    for /L %%i in (1,1,15) do (
        curl -fsS "%URL%/api/health" >nul 2>&1
        if not errorlevel 1 (
            set "READY=1"
            goto :open_app
        )
        timeout /t 1 /nobreak >nul
    )
    if "!READY!"=="0" (
        echo [WARNING] Backend did not respond within 15s. Check the "Voicing Backend" window for errors.
        pause
        exit /b 1
    )
) else (
    echo [3/4] Backend already running on %URL%.
)

:open_app
echo [4/4] Opening Voicing...
set "CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" set "CHROME=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"

set "EDGE=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not exist "%EDGE%" set "EDGE=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"

if exist "%CHROME%" (
    start "" "%CHROME%" --app=%URL% --window-size=1320,860
) else if exist "%EDGE%" (
    start "" "%EDGE%" --app=%URL% --window-size=1320,860
) else (
    start "" "%URL%"
)

echo Ready! Close the "Voicing Backend" window when you finish practicing.
endlocal
