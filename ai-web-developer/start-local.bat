@echo off
setlocal
title Mulai AI Web Developer (Local)
cd /d "%~dp0"
set "NO_BROWSER=0"
set "SERVER_MIN="
if /i "%~1"=="--no-browser" set "NO_BROWSER=1"
if /i "%~1"=="--no-browser" set "SERVER_MIN=/min"

echo [1/3] Memeriksa MySQL lokal (127.0.0.1:3306)...
powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort 3306 -State Listen -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }"
if errorlevel 1 (
  echo     MySQL belum berjalan. Menyalakan MySQL Laragon...
  start "" /min "C:\laragon\bin\mysql\mysql-8.0.30-winx64\bin\mysqld.exe" --defaults-file="C:\laragon\bin\mysql\mysql-8.0.30-winx64\my.ini"
  powershell -NoProfile -Command "for ($i = 0; $i -lt 40; $i++) { if (Get-NetTCPConnection -LocalPort 3306 -State Listen -ErrorAction SilentlyContinue) { exit 0 }; Start-Sleep -Milliseconds 500 }; exit 1"
  if errorlevel 1 (
    echo     [GAGAL] MySQL belum aktif. Buka Laragon lalu klik Start All.
    pause
    exit /b 1
  )
)
echo     MySQL aktif.

echo [2/3] Memeriksa server aplikasi (localhost:3000)...
powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }"
if errorlevel 1 (
  echo     Menjalankan server di jendela baru...
  start "AI Web Developer Server" %SERVER_MIN% /D "%~dp0." cmd /k run-server.bat
  powershell -NoProfile -Command "for ($i = 0; $i -lt 30; $i++) { if (Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue) { exit 0 }; Start-Sleep -Milliseconds 500 }; exit 1"
  if errorlevel 1 (
    echo     [GAGAL] Server belum aktif di http://localhost:3000. Periksa jendela "AI Web Developer Server".
    pause
    exit /b 1
  )
)
echo     Server aplikasi aktif.

echo [3/3] Membuka dashboard...
if "%NO_BROWSER%"=="1" goto :skip_browser
start "" "http://localhost:3000/admin/"
goto :done
:skip_browser
echo     Mode autostart: browser tidak dibuka otomatis.
:done
echo.
echo Selesai. Untuk mematikan, jalankan stop-local.bat.
if not "%NO_BROWSER%"=="1" timeout /t 3 >nul
endlocal
