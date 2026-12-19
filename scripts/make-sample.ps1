$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$sample = Join-Path $root 'sample'
New-Item -ItemType Directory -Force -Path $sample | Out-Null
$final = Join-Path $sample 'demo.mp4'
if (Test-Path -LiteralPath $final) { Write-Host 'sample/demo.mp4 sudah ada.'; exit 0 }
$tag = [Guid]::NewGuid().ToString('N')
$wav = Join-Path $sample "$tag.wav"
$temp = Join-Path $sample "$tag.mp4"
$text = @"
How do you turn a long interview into a short video? Listen once without looking at the screen. Mark the sentence that made you curious. Start your first cut there.
Here is a simple editing trick. Play the first five seconds with the sound off. If the main idea is hard to follow, try adding a short title above the speaker.
What makes a caption easy to read? Break each line at a natural pause. Check the result on a small screen. Leave enough room for the controls at the bottom.
Finally, check your sound. Listen for sudden jumps between clips. Lower the music until every word is clear. Save a copy, then watch the finished video from start to finish.
"@
try {
  Add-Type -AssemblyName System.Speech
  $voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
  try {
    $english = $voice.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.Name -like 'en-*' } | Select-Object -First 1
    if ($english) { $voice.SelectVoice($english.VoiceInfo.Name) }
    $voice.Rate = -1
    $voice.SetOutputToWaveFile($wav)
    $voice.Speak($text)
  } finally { $voice.Dispose() }
  $duration = & ffprobe -v error -show_entries format=duration -of csv=p=0 $wav
  if ($LASTEXITCODE -ne 0 -or $duration -notmatch '^[0-9.]+$') {throw 'Audio contoh gagal dibuat.'}
  $vf = "[0:v]format=yuv420p,drawtext=fontfile='C\:/Windows/Fonts/arialbd.ttf':text='FOUR EDITING TIPS':fontcolor=white:fontsize=56:x=(w-text_w)/2:y=400,drawtext=fontfile='C\:/Windows/Fonts/arial.ttf':text='Rangkai Studio':fontcolor=0xC8FF3D:fontsize=28:x=(w-text_w)/2:y=485[bg];[1:a]showwaves=s=640x180:mode=cline:rate=30:colors=0xC8FF3D,format=yuva420p[w];[bg][w]overlay=(W-w)/2:H-420[v]"
  & ffmpeg -nostdin -loglevel error -f lavfi -i "gradients=s=720x1280:r=30:c0=0x081023:c1=0x274440:d=${duration}:speed=0.006" -i $wav -filter_complex $vf -map '[v]' -map 1:a -t $duration -c:v libx264 -preset veryfast -crf 21 -pix_fmt yuv420p -c:a aac -movflags +faststart $temp
  if ($LASTEXITCODE -ne 0) {throw 'Render demo gagal.'}
  Move-Item -LiteralPath $temp -Destination $final
  Write-Host "Demo siap di $final"
} finally {
  Remove-Item -LiteralPath $wav,$temp -Force -ErrorAction SilentlyContinue
}
