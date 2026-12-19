param([switch]$YouTubeOnly, [switch]$WhisperOnly)
$ErrorActionPreference = 'Stop'
if ($YouTubeOnly -and $WhisperOnly) { throw 'Pilih salah satu komponen atau hilangkan kedua opsi.' }
$tools = Join-Path (Split-Path -Parent $PSScriptRoot) 'tools'
New-Item -ItemType Directory -Force -Path $tools | Out-Null

function Install-Artifact([string]$Uri,[string]$Target,[string]$Digest) {
  if ((Test-Path -LiteralPath $Target) -and (Get-FileHash -LiteralPath $Target).Hash -eq $Digest) { return }
  $tempFile = "$Target.part"
  Write-Output ("Mengunduh " + [IO.Path]::GetFileName($Target))
  & curl.exe --fail --location --proto '=https' --proto-redir '=https' --retry 2 --connect-timeout 30 --max-time 1800 --silent --show-error --output $tempFile $Uri
  if ($LASTEXITCODE -ne 0) { throw 'Unduhan gagal. Periksa koneksi lalu jalankan lagi.' }
  if ((Get-FileHash -LiteralPath $tempFile -Algorithm SHA256).Hash -ne $Digest) {
    throw "SHA-256 tidak cocok. Berkas tidak dipasang di $Target"
  }
  Move-Item -LiteralPath $tempFile -Destination $Target -Force
}
if (!$WhisperOnly) {
  $ytdlp = Join-Path $tools 'yt-dlp.exe'
  if (!(Test-Path -LiteralPath $ytdlp)) {
    Install-Artifact 'https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.12/yt-dlp.exe' $ytdlp '4ecf269cf8d492df9a1e5c8b52658a2b531bb18cb7739045229707fa3d8c76b6'
  }
  & $ytdlp --version
  if ($LASTEXITCODE -ne 0) { throw 'yt-dlp tidak dapat dijalankan.' }
}
if (!$YouTubeOnly) {
  $whisper = Join-Path $tools 'whisper'
  $models = Join-Path $whisper 'models'
  New-Item -ItemType Directory -Force -Path $models | Out-Null
  $cli = Join-Path $whisper 'bin\Release\whisper-cli.exe'
  if (!(Test-Path -LiteralPath $cli)) {
    $zip = Join-Path $whisper 'whisper-bin-x64.zip'
    Install-Artifact 'https://github.com/ggml-org/whisper.cpp/releases/download/b5454/whisper-bin-x64.zip' $zip '6ba69e3482d7826214f90a6a9c84ca07782aec1e1d0c6a7c30c994fd5d816ccb'
    Expand-Archive -LiteralPath $zip -DestinationPath (Join-Path $whisper 'bin') -Force
  }
  if (!(Test-Path -LiteralPath $cli)) { throw 'whisper-cli belum tersedia.' }
  Install-Artifact 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin' (Join-Path $models 'ggml-small.bin') '1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b'
  Write-Output 'Whisper small siap.'
}
