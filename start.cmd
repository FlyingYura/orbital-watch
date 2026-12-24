@echo off
setlocal
cd /d "%~dp0"
docker info >nul 2>&1
if errorlevel 1 (
    docker desktop start --timeout 120
    if errorlevel 1 goto failed
)
docker compose up -d --wait
if errorlevel 1 goto failed
echo Orbital Watch is ready:
for /f "delims=" %%A in ('docker compose port app 8097') do echo http://%%A/
where.exe lms >nul 2>&1
if not errorlevel 1 (
    curl.exe -sSf -o NUL --max-time 3 http://127.0.0.1:1234/v1/models 2>nul
    if errorlevel 1 lms server start --port 1234
)
exit /b 0

:failed
echo Check Docker Desktop and the application logs: docker compose logs app
pause
exit /b 1
