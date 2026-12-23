@echo off
setlocal
title Autostart AI Web Developer - Lepas
set "LNK=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\AI Web Developer.lnk"
if not exist "%LNK%" goto :notfound
del /f /q "%LNK%"
echo Autostart DIMATIKAN. Shortcut startup sudah dihapus.
echo Server & MySQL yang sedang berjalan tidak ikut dimatikan; pakai stop-local.bat untuk itu.
goto :end
:notfound
echo Autostart memang belum terpasang.
:end
timeout /t 4 >nul
endlocal
