@echo off
setlocal
title Matikan AI Web Developer (Local)

echo [1/2] Mematikan server aplikasi (localhost:3000)...
powershell -NoProfile -Command "$conns = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue; if ($conns) { $conns | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue } }; exit 0"
echo     Server aplikasi dimatikan.

echo [2/2] Mematikan MySQL lokal (127.0.0.1:3306)...
powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort 3306 -State Listen -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }"
if errorlevel 1 (
  echo     MySQL sudah tidak berjalan.
) else (
  "C:\laragon\bin\mysql\mysql-8.0.30-winx64\bin\mysqladmin.exe" -h 127.0.0.1 -P 3306 -uroot shutdown >nul 2>&1
  powershell -NoProfile -Command "for ($i = 0; $i -lt 20; $i++) { if (-not (Get-NetTCPConnection -LocalPort 3306 -State Listen -ErrorAction SilentlyContinue)) { exit 0 }; Start-Sleep -Milliseconds 500 }; exit 1"
  if errorlevel 1 (
    echo     [PERINGATAN] MySQL belum berhenti. Tutup lewat Laragon ^(Stop All^) atau Task Manager ^(mysqld.exe^).
  ) else (
    echo     MySQL dimatikan.
  )
)
echo.
echo Semua layanan lokal sudah dimatikan. Data tetap tersimpan.
pause
endlocal
