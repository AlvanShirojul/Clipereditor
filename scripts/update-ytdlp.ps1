$ErrorActionPreference = 'Stop'
$tools = Join-Path (Split-Path -Parent $PSScriptRoot) 'tools'
New-Item -ItemType Directory -Force -Path $tools | Out-Null
$file = Join-Path $tools 'yt-dlp.exe'
$tmp = Join-Path $tools 'yt-dlp.exe.part'
$release = Invoke-RestMethod -Uri 'https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest' -TimeoutSec 30
$asset = $release.assets | Where-Object { $_.name -eq 'yt-dlp.exe' } | Select-Object -First 1
if ($asset.digest -notmatch '^sha256:[0-9a-f]{64}$' -or $asset.browser_download_url -notmatch '^https://github\.com/yt-dlp/yt-dlp/releases/download/[^/]+/yt-dlp\.exe$') {
  throw 'Metadata rilis tidak dapat diverifikasi.'
}
$digest = $asset.digest.Substring(7)
if (!(Test-Path -LiteralPath $file) -or (Get-FileHash -LiteralPath $file).Hash -ne $digest) {
  & curl.exe --fail --location --proto '=https' --proto-redir '=https' --retry 2 --max-time 900 --silent --show-error -o $tmp $asset.browser_download_url
  if ($LASTEXITCODE -ne 0 -or (Get-FileHash -LiteralPath $tmp).Hash -ne $digest) {throw 'Unduhan gagal diverifikasi.'}
  Move-Item -LiteralPath $tmp -Destination $file -Force
}
& $file --version
if ($LASTEXITCODE -ne 0) {throw 'yt-dlp tidak dapat dijalankan.'}
