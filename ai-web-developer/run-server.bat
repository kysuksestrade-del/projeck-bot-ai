@echo off
title AI Web Developer Server
cd /d "%~dp0"
"C:\Program Files\nodejs\node.exe" src\server.js
echo.
echo Server berhenti. Tekan tombol apa saja untuk menutup jendela ini...
pause >nul
