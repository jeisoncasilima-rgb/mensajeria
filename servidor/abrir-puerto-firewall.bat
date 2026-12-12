@echo off
chcp 65001 >nul
title Abrir puerto 8890 en el firewall de Windows

net session >nul 2>&1
if errorlevel 1 (
  echo.
  echo   *** Debe ejecutar este archivo como Administrador ***
  echo.
  echo   Clic derecho sobre el archivo y elija:
  echo      "Ejecutar como administrador"
  echo.
  pause
  exit /b 1
)

echo.
echo   Abriendo el puerto 8890 solo para la red local...
echo.

netsh advfirewall firewall delete rule name="Mensajeria Junior Salud" >nul 2>&1
netsh advfirewall firewall add rule name="Mensajeria Junior Salud" dir=in action=allow protocol=TCP localport=8890 remoteip=localsubnet

echo.
echo   Listo. El personal ya puede abrir http://IP-DE-ESTE-EQUIPO:8890
echo   Ejecute  mostrar-direcciones.bat  para ver cual es esa IP.
echo.
pause
