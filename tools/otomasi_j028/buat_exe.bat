@echo off
REM Membuat "Nazam Auto Task.exe". Jalankan sekali di PC yang sudah ada Python.
REM Hasil: dist\Nazam Auto Task.exe. Browser yang dipakai Microsoft Edge bawaan Windows, jadi tidak ikut dibungkus.
cd /d "%~dp0"
setlocal

REM Cari Python yang sungguhan: py launcher dulu (perintah "python" bisa jadi pintasan Microsoft Store), lalu python, lalu folder pasang biasa.
set "PY="
py -3 -c "import sys" >nul 2>&1 && set "PY=py -3"
if not defined PY python -c "import sys" >nul 2>&1 && set "PY=python"
if not defined PY for /d %%D in ("%LOCALAPPDATA%\Programs\Python\Python3*") do if exist "%%D\python.exe" set "PY="%%D\python.exe""
if not defined PY for /d %%D in ("%ProgramFiles%\Python3*") do if exist "%%D\python.exe" set "PY="%%D\python.exe""
if not defined PY (
  echo Python tidak ditemukan. Pasang Python dari python.org ^(centang "Add python.exe to PATH" dan "tcl/tk"^), lalu jalankan lagi.
  goto gagal
)
echo Memakai Python: %PY%
%PY% -c "import tkinter" || (echo Python ini belum punya tkinter. Pasang ulang Python dari python.org dengan opsi tcl/tk. & goto gagal)
%PY% -m pip install --upgrade pyinstaller playwright openpyxl || goto gagal
set PLAYWRIGHT_BROWSERS_PATH=0
%PY% -m PyInstaller --noconfirm --onefile --windowed --name "Nazam Auto Task" --icon ikon.ico --add-data "ikon.ico;." nazam_auto_task.py || goto gagal
echo.
echo Selesai: %~dp0dist\Nazam Auto Task.exe
echo Pindahkan exe itu ke folder tetap (mis. Documents\Nazam Auto Task), lalu buka.
echo Pengaturan, riwayat, dan folder unduhan dibuat di folder yang sama dengan exe.
pause
exit /b 0
:gagal
echo.
echo Gagal membuat exe. Kirim pesan di atas.
pause
exit /b 1
