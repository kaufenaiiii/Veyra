# Holt whisper.cpp (Spracherkennung, MIT) in der festen Version aus src\shared\speech.ts
# nach resources\bin\whisper und prüft die SHA256-Prüfsumme. Aufruf aus dem Projektordner:
#   powershell -ExecutionPolicy Bypass -File scripts\get-whisper.ps1
$ErrorActionPreference = 'Stop'
$url = 'https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip'
$sha = 'ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b'
$tmp = Join-Path $env:TEMP ("veyra-whisper-" + [guid]::NewGuid())
New-Item -ItemType Directory -Force $tmp | Out-Null
$zip = Join-Path $tmp 'whisper.zip'

Write-Host 'Lade whisper.cpp herunter (ca. 9 MB) ...'
curl.exe -L -s -S --retry 5 -o $zip $url
$actual = (Get-FileHash $zip -Algorithm SHA256).Hash
if ($sha -ine $actual) { throw "Prüfsumme falsch! erwartet $sha, ist $actual" }

Expand-Archive $zip -DestinationPath (Join-Path $tmp 'x') -Force
$rel = Join-Path $tmp 'x\Release'
$dest = Join-Path $PSScriptRoot '..\resources\bin\whisper'
New-Item -ItemType Directory -Force $dest | Out-Null
# nur was whisper-cli braucht (ohne Beispiel- und Testprogramme)
Copy-Item (Join-Path $rel 'whisper-cli.exe'), (Join-Path $rel 'whisper.dll'), (Join-Path $rel 'ggml.dll'), (Join-Path $rel 'ggml-base.dll') $dest -Force
Copy-Item (Join-Path $rel 'ggml-cpu-*.dll') $dest -Force
Remove-Item $tmp -Recurse -Force
& (Join-Path $dest 'whisper-cli.exe') --help *> $null
if ($LASTEXITCODE -ne 0) { throw 'whisper-cli startet nicht' }
Write-Host "Fertig: $dest"
