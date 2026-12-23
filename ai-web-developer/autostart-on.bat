@echo off
setlocal
title Autostart AI Web Developer - Pasang
set "LNK=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\AI Web Developer.lnk"
powershell -NoProfile -Command "$sh = New-Object -ComObject WScript.Shell; $s = $sh.CreateShortcut($env:APPDATA + '\Microsoft\Windows\Start Menu\Programs\Startup\AI Web Developer.lnk'); $s.TargetPath = '%~dp0start-local.bat'; $s.Arguments = '--no-browser'; $s.WorkingDirectory = '%~dp0.'; $s.WindowStyle = 7; $s.Description = 'AI Web Developer lokal: MySQL 3306 + server 3000'; $s.Save()"
if errorlevel 1 (
  echo [GAGAL] Shortcut autostart tidak bisa dibuat.
  pause
  exit /b 1
)
if not exist "%LNK%" (
  echo [GAGAL] File shortcut tidak ditemukan: "%LNK%"
  pause
  exit /b 1
)
echo Autostart AKTIF.
echo Saat login Windows, MySQL + server lokal akan menyala otomatis (tanpa membuka browser).
echo Lokasi shortcut: "%LNK%"
echo Untuk mematikan autostart, jalankan autostart-off.bat.
timeout /t 4 >nul
endlocal
