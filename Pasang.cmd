@echo off
setlocal
cd /d "%~dp0"
echo Rangkai Studio - Persiapan Windows
echo.
echo 1  Periksa Node.js 24, npm, FFmpeg dan FFprobe
echo 2  Pasang prasyarat yang belum tersedia dengan WinGet
echo 3  Tambah impor YouTube
echo 4  Tambah transkripsi Whisper lokal ^(sekitar 500 MB^)
echo 5  Uji aplikasi dan ekspor dengan video contoh
echo 0  Keluar
choice /c 123450 /n /m "Pilih 1-5 atau 0: "
if errorlevel 6 exit /b 0
if errorlevel 5 goto test
if errorlevel 4 goto whisper
if errorlevel 3 goto youtube
if errorlevel 2 goto install
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\windows.ps1
goto done
:install
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\windows.ps1 -Install
goto done
:youtube
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\setup-tools.ps1 -YouTubeOnly
goto done
:whisper
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\setup-tools.ps1 -WhisperOnly
goto done
:test
call Rangkai.cmd check
:done
if errorlevel 1 goto problem
echo Selesai. Buka Rangkai.cmd untuk memulai.
pause
exit /b 0
:problem
echo Periksa pesan di atas dan petunjuk MULAI.txt.
pause
exit /b 1
