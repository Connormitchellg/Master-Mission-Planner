@echo off
setlocal
set "REPO=C:\Users\conno\dev\Master-Mission-Planner"
set "PATH=C:\Program Files\Git\cmd;C:\Program Files\nodejs;%PATH%"
cd /d "%REPO%" || goto fail

echo Getting the latest version...
git fetch --prune origin || goto fail
rem Use main as soon as it contains the desktop app; until then stay on the current branch.
git cat-file -e origin/main:electron/main.ts 2>nul && (git switch main || goto fail)
git merge --ff-only "@{upstream}" || goto fail

echo Building...
call npm ci || goto fail
if exist release rmdir /s /q release
call npm run dist || goto fail
set "SETUP="
for %%f in ("%REPO%\release\Master-Mission-Planner-Setup-*.exe") do set "SETUP=%%~ff"
if not defined SETUP goto fail

echo Closing the planner...
powershell -NoProfile -Command "$p = Get-Process 'Master Mission Planner' -ErrorAction SilentlyContinue; if ($p) { $p | ForEach-Object { [void]$_.CloseMainWindow() }; $p | Wait-Process -Timeout 20 -ErrorAction SilentlyContinue; if (Get-Process 'Master Mission Planner' -ErrorAction SilentlyContinue) { Write-Host 'Close the planner, then run Update Planner again.'; exit 1 } }; exit 0" || goto fail

echo Installing...
start "" /wait "%SETUP%" /S || goto fail
set "APP=%LOCALAPPDATA%\Programs\Master Mission Planner\Master Mission Planner.exe"
if not exist "%APP%" set "APP=%LOCALAPPDATA%\Programs\master-mission-planner\Master Mission Planner.exe"
if not exist "%APP%" goto fail
start "" "%APP%"
exit /b 0

:fail
echo.
echo Update failed. Your missions were not changed.
pause
exit /b 1
