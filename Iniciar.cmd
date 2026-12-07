@echo off
rem Inicia o Galaxy Watch Pet.
setlocal
cd /d "%~dp0"
rem Algumas ferramentas definem esta variavel, o que faz o Electron rodar como Node puro.
set ELECTRON_RUN_AS_NODE=
if not exist "node_modules\electron\package.json" (
  echo Instalando dependencias...
  call npm install || goto :erro
)
if not exist "node_modules\electron\dist\electron.exe" (
  echo Baixando o Electron...
  node node_modules\electron\install.js || goto :erro
)
start "" "node_modules\electron\dist\electron.exe" .
exit /b 0
:erro
echo Falha ao preparar a aplicacao. Verifique se o Node.js 22+ esta instalado.
pause
exit /b 1
