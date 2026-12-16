# Holt Veyras eigenes FFmpeg 9.1 (ffmpeg.exe, ffprobe.exe) nach resources\bin.
# Gebaut von .github/workflows/ffmpeg-build.yml aus scripts/ffmpeg-build; Lizenztexte, Bauinfo und
# Prüfsummen liegen fest in resources\licenses\ffmpeg. Die Quellen stehen im selben GitHub-Release.
# Aufruf aus dem Projektordner:
#   powershell -ExecutionPolicy Bypass -File scripts\get-ffmpeg.ps1
# oder mit einer bereits heruntergeladenen Datei:
#   powershell -ExecutionPolicy Bypass -File scripts\get-ffmpeg.ps1 -Zip C:\Pfad\veyra-ffmpeg-9.1-win64.zip
param([string]$Zip)
$ErrorActionPreference = 'Stop'
$url = 'https://github.com/kaufenaiiii/Veyra/releases/download/ffmpeg-9.1-veyra1/veyra-ffmpeg-9.1-win64.zip'
$expected = '7fbe5eb45c4d0509a46c0bee4e504a1726215ffdf5cdcbb71e61d9f8bddb84d8'
$root = Split-Path $PSScriptRoot -Parent
$sums = Join-Path $root 'resources\licenses\ffmpeg\SHA256SUMS.txt'
$tmp = Join-Path $env:TEMP ("veyra-ffmpeg-" + [guid]::NewGuid())
New-Item -ItemType Directory -Force $tmp | Out-Null

try {
  if (-not $Zip) {
    $Zip = Join-Path $tmp 'ffmpeg.zip'
    Write-Host 'Lade FFmpeg herunter (ca. 30 MB) ...'
    curl.exe -L -s -S --fail --retry 5 -o $Zip $url
    if ($LASTEXITCODE -ne 0) { throw "Download fehlgeschlagen ($url)" }
  }
  $actual = (Get-FileHash $Zip -Algorithm SHA256).Hash
  if ($expected -ine $actual) { throw "Prüfsumme der ZIP-Datei falsch! erwartet $expected, ist $actual" }

  $x = Join-Path $tmp 'x'
  Expand-Archive $Zip -DestinationPath $x -Force
  # ffmpeg.exe und ffprobe.exe müssen genau zu den Prüfsummen im Repository passen
  $dest = Join-Path $root 'resources\bin'
  New-Item -ItemType Directory -Force $dest | Out-Null
  foreach ($name in 'ffmpeg.exe', 'ffprobe.exe') {
    $line = Get-Content $sums -Encoding UTF8 | Where-Object { $_ -match "\s\./$([regex]::Escape($name))$" }
    if (-not $line) { throw "$name fehlt in $sums" }
    $want = ($line -split '\s+')[0]
    $file = Join-Path $x $name
    if ((Get-FileHash $file -Algorithm SHA256).Hash -ine $want) { throw "$name passt nicht zu $sums" }
    Copy-Item $file $dest -Force
  }
  # Lizenztext des früher verwendeten Fremd-Builds entfernen (Texte liegen jetzt in resources\licenses\ffmpeg)
  Remove-Item -LiteralPath (Join-Path $dest 'FFMPEG-LICENSE.txt') -Force -ErrorAction SilentlyContinue
} finally {
  $resolvedTmp = [IO.Path]::GetFullPath($tmp)
  $tempRoot = [IO.Path]::GetFullPath($env:TEMP).TrimEnd('\') + '\'
  if ($resolvedTmp.StartsWith($tempRoot, [StringComparison]::OrdinalIgnoreCase) -and
      (Split-Path $resolvedTmp -Leaf).StartsWith('veyra-ffmpeg-')) {
    Remove-Item -LiteralPath $resolvedTmp -Recurse -Force -ErrorAction SilentlyContinue
  }
}
Write-Host 'Fertig. AMD-Encoder:'
& (Join-Path $dest 'ffmpeg.exe') -hide_banner -encoders 2>$null | Select-String 'amf'
