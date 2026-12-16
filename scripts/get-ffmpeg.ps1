# Holt FFmpeg (gyan.dev, "essentials", GPL) nach resources\bin
# und prüft die SHA256-Prüfsumme. Aufruf aus dem Projektordner:
#   powershell -ExecutionPolicy Bypass -File scripts\get-ffmpeg.ps1
$ErrorActionPreference = 'Stop'
$url = 'https://github.com/GyanD/codexffmpeg/releases/download/9.1/ffmpeg-9.1-essentials_build.zip'
# Geprüft gegen die Digest-Angabe des offiziellen GitHub-Release-Assets.
$expected = 'b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd'
$tmp = Join-Path $env:TEMP ("veyra-ffmpeg-" + [guid]::NewGuid())
New-Item -ItemType Directory -Force $tmp | Out-Null
$zip = Join-Path $tmp 'ffmpeg.zip'

Write-Host 'Lade FFmpeg herunter (ca. 120 MB) ...'
for ($i = 0; $i -lt 10; $i++) {
  curl.exe -L -s -S --retry 5 -C - -o $zip $url
  if ($LASTEXITCODE -eq 0 -or $LASTEXITCODE -eq 33) { break }
}
$actual = (Get-FileHash $zip -Algorithm SHA256).Hash
if ($expected -ine $actual) { throw "Prüfsumme falsch! erwartet $expected, ist $actual" }

Expand-Archive $zip -DestinationPath (Join-Path $tmp 'x') -Force
$bin = Get-ChildItem (Join-Path $tmp 'x') -Recurse -Filter ffmpeg.exe | Select-Object -First 1
$dest = Join-Path $PSScriptRoot '..\resources\bin'
New-Item -ItemType Directory -Force $dest | Out-Null
Copy-Item (Join-Path $bin.DirectoryName 'ffmpeg.exe'), (Join-Path $bin.DirectoryName 'ffprobe.exe') $dest -Force
Copy-Item (Get-ChildItem (Join-Path $tmp 'x') -Recurse -Filter 'LICENSE*' | Select-Object -First 1).FullName (Join-Path $dest 'FFMPEG-LICENSE.txt') -Force
$resolvedTmp = [IO.Path]::GetFullPath($tmp)
$tempRoot = [IO.Path]::GetFullPath($env:TEMP).TrimEnd('\') + '\'
if (!$resolvedTmp.StartsWith($tempRoot, [StringComparison]::OrdinalIgnoreCase) -or
    !(Split-Path $resolvedTmp -Leaf).StartsWith('veyra-ffmpeg-')) {
  throw 'Temporärer Ordner liegt außerhalb des erwarteten Bereichs.'
}
Remove-Item -LiteralPath $resolvedTmp -Recurse -Force
Write-Host 'Fertig. AMD-Encoder:'
& (Join-Path $dest 'ffmpeg.exe') -hide_banner -encoders 2>$null | Select-String 'amf'
