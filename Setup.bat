@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found.
  echo Install the LTS version from https://nodejs.org , restart this window, then run Setup.bat again.
  pause
  exit /b 1
)
echo Installing the runtime. This can take a few minutes...
call npm install
if exist "node_modules\electron\dist\electron.exe" goto run
echo.
echo Downloading Electron...
call node node_modules\electron\install.js
if exist "node_modules\electron\dist\electron.exe" goto run
echo.
echo Default server failed. Trying a mirror server...
set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
call node node_modules\electron\install.js
if exist "node_modules\electron\dist\electron.exe" goto run
echo.
echo Electron could not be downloaded. Copy the message above and send it to the developer.
pause
exit /b 1
:run
call npx electron . --setup
echo.
echo Setup has closed. If the wizard did not appear, copy any message above and send it to the developer.
pause
