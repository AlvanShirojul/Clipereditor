@echo off
setlocal
cd /d "%~dp0"
node -e "process.exit(parseInt(process.versions.node)>=24?0:1)" || goto need
where ffmpeg >nul || goto need
where ffprobe >nul || goto need
if not exist node_modules\.ready (
 call npm ci --include=dev --no-audit --no-fund
 if errorlevel 1 goto failed
 echo OK>node_modules\.ready
)
set HOST=127.0.0.1
if not defined PORT set PORT=5173
set NODE_ENV=production
if /i "%~1"=="check" (
 if not exist sample\demo.mp4 (
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\make-sample.ps1
  if errorlevel 1 goto failed
 )
 node scripts/smoke.mjs smart
) else (
 if not defined RANGKAI_OPEN set RANGKAI_OPEN=1
 node --import tsx server/index.ts
)
if errorlevel 1 goto failed
exit /b 0
:need
echo Jalankan Pasang.cmd dan pilih 2 untuk memasang prasyarat.
:failed
echo Baca MULAI.txt untuk bantuan.
pause
exit /b 1
