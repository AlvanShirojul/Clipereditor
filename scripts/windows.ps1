param([switch]$Install)
$ErrorActionPreference='Stop'
function Test-Program([string]$Name,[string]$Option) {
  if (!(Get-Command $Name -ErrorAction SilentlyContinue)) {return $false}
  $version = & $Name $Option 2>$null
  if ($LASTEXITCODE -ne 0) {return $false}
  if ($Name -eq 'node.exe' -and [int]([string]$version).TrimStart('v').Split('.')[0] -lt 24) {return $false}
  return $true
}
$node = (Test-Program 'node.exe' '--version') -and (Test-Program 'npm.cmd' '--version')
$ffmpeg = (Test-Program 'ffmpeg.exe' '-version') -and (Test-Program 'ffprobe.exe' '-version')
Write-Host "Node dan npm tersedia = $node"
Write-Host "FFmpeg dan FFprobe tersedia = $ffmpeg"
if ($node -and $ffmpeg) {exit 0}
if (!$Install) {Write-Host 'Jalankan Pasang.cmd dan pilih 2 untuk memasang prasyarat.';exit 1}
if (!(Get-Command winget.exe -ErrorAction SilentlyContinue)) {throw 'WinGet tidak tersedia. Ikuti langkah manual di MULAI.txt.'}
function Install-Dependency([string]$PackageId) {
  & winget.exe install --exact --id $PackageId --source winget
  if ($LASTEXITCODE -ne 0) {throw "WinGet tidak berhasil memasang $PackageId. Periksa keluaran di atas."}
}
if (!$node) {Install-Dependency 'OpenJS.NodeJS.24'}
if (!$ffmpeg) {Install-Dependency 'Gyan.FFmpeg.Essentials'}
Write-Host 'Tutup jendela ini, lalu jalankan ulang Pasang.cmd dan pilih 1 untuk verifikasi.'
