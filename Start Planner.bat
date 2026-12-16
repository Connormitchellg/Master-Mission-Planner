@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js 22 or newer is required: https://nodejs.org & pause & exit /b 1)
if not exist node_modules call npm install
start "" cmd /c "timeout /t 5 >nul & start http://localhost:5178"
call npm start
pause
