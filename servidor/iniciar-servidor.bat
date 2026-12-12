@echo off
chcp 65001 >nul
title Servidor de mensajeria - Junior Salud
cd /d "%~dp0.."

where node >nul 2>&1
if errorlevel 1 (
  echo.
  echo   *** No se encontro Node.js en este equipo. ***
  echo.
  echo   Instalelo desde  https://nodejs.org  con la version LTS
  echo   y vuelva a ejecutar este archivo.
  echo.
  pause
  exit /b 1
)

echo.
echo   ============================================================
echo    MENSAJERIA INTERNA - Junior Salud
echo   ============================================================
echo.
echo    Esta ventana debe quedar abierta. Si el servidor se
echo    detiene por cualquier motivo, se reinicia solo.
echo.
echo    Para detenerlo: cierre esta ventana o pulse Ctrl + C.
echo.

:reinicio
node servidor\servidor.js
echo.
echo   [!] El servidor se detuvo. Reiniciando en 5 segundos...
timeout /t 5 /nobreak >nul
goto reinicio
