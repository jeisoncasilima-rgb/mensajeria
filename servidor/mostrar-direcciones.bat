@echo off
chcp 65001 >nul
title Direcciones de la mensajeria interna
cd /d "%~dp0.."

echo.
echo   ============================================================
echo    DIRECCIONES DE LA MENSAJERIA INTERNA
echo   ============================================================
echo.
echo   EN CUALQUIER PC, TABLET O CELULAR DE LA CLINICA escriba:
echo   (use la direccion de su red WiFi e ignore las de VirtualBox)
echo.

for /f "tokens=2 delims=:" %%A in ('ipconfig ^| findstr /c:"IPv4" ^| findstr /v /c:"169.254"') do (
  for /f "tokens=1" %%B in ("%%A") do echo        http://%%B:8890
)

echo.
echo   ------------------------------------------------------------
echo   EN ESTE COMPUTADOR:
echo.
echo        Chat:   http://localhost:8890
echo        Admin:  http://localhost:8890/admin
echo.
echo   ------------------------------------------------------------
echo   Si otro equipo no abre la pagina, revise que:
echo      - este conectado a la misma red de la clinica,
echo      - el puerto 8890 este abierto en el firewall,
echo        ejecutando abrir-puerto-firewall.bat como administrador,
echo      - el router no tenga aislamiento de clientes activado.
echo   ------------------------------------------------------------
echo.
pause
