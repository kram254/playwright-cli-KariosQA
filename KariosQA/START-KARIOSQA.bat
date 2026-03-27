@echo off
echo.
echo ╔═══════════════════════════════════════════════╗
echo ║          KariosQA v1.0 — Starting Up          ║
echo ╚═══════════════════════════════════════════════╝
echo.

:: Check if .env exists
if not exist "agent\.env" (
    echo [SETUP] Copying .env.example to agent\.env
    copy "agent\.env.example" "agent\.env" >nul
    echo [SETUP] Edit agent\.env to add your ANTHROPIC_API_KEY
    echo.
)

:: Install Node deps if needed
if not exist "node_modules" (
    echo [SETUP] Installing Playwright + Node dependencies...
    npm install
    npx playwright install chromium firefox
    echo.
)

:: Install dashboard deps if needed
if not exist "dashboard\node_modules" (
    echo [SETUP] Installing dashboard dependencies...
    cd dashboard && npm install && cd ..
    echo.
)

:: Install Python deps if needed
echo [SETUP] Installing Python dependencies...
pip install -r agent\requirements.txt -q

echo.
echo [START] Launching KariosQA...
echo   QA Server:  http://localhost:7474
echo   Dashboard:  http://localhost:5174
echo   Docs:       http://localhost:7474/docs
echo.

:: Start QA server in background
start "KariosQA Server" cmd /k "cd agent && python qa_server.py"

:: Wait a moment
timeout /t 2 /nobreak >nul

:: Start dashboard
start "KariosQA Dashboard" cmd /k "cd dashboard && npm run dev"

echo [READY] KariosQA is starting!
echo.
echo Open your browser at http://localhost:5174
echo.
pause
