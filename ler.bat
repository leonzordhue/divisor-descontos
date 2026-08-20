@echo off
REM Leitor de extrato LAADV — arraste um ou mais PDFs para cima deste arquivo,
REM ou rode: ler.bat "caminho\extrato.pdf"
REM Gera um .lancamentos.csv ao lado de cada PDF; carregue no index.html.
setlocal
set FLAGS_use_mkldnn=0
if "%~1"=="" (
  echo Arraste um PDF de extrato para cima deste arquivo, ou:
  echo    ler.bat "extrato.pdf"
  pause
  exit /b 1
)
python "%~dp0ler_extrato.py" %*
echo.
echo Pronto. Carregue o(s) .lancamentos.csv no index.html.
pause
