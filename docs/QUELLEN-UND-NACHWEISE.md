# Quellen und Lizenznachweise

Geprüfter lokaler Stand vom 16.12.2026, Veyra 1.2.4.

Veyras eigener Code steht unter GNU GPL Version 3 mit der vom Nutzer
freigegebenen [DirectML-Zusatzerlaubnis](../LICENSE-DIRECTML-EXCEPTION.txt).
Fremde Komponenten behalten ihre eigenen Lizenzen.

## Erledigt

| Bestandteil | Nachweis und vorbereitete Dateien |
|---|---|
| 23 ausgelieferte npm-Komponenten | Unveränderte Lizenztexte unter resources/licenses/npm, Versionen und Prüfsummen in npm-components.json |
| Mediabunny 1.66.5 | Original-npm-Archiv mit TypeScript-Quellen unter resources/licenses/sources/mediabunny-1.66.5.tgz |
| ONNX Runtime 1.31.1 | Vollständiger MIT-Text und vollständige ThirdPartyNotices aus dem Versions-Tag |
| DirectML 1.15.4 | Vollständiger Originaltext aus dem NuGet-Archiv, zusätzliche GPL-Erlaubnis für Veyras eigenen Code |
| DirectX Shader Compiler 1.8.2502 | Vollständige LICENSE.TXT des Tags einschließlich weiterer enthaltenen Lizenztexte |
| whisper.cpp b5907 | Original-MIT-Text aus dem Tag, alle 13 mitgelieferten Programmdateien gegen das offizielle Release-Archiv geprüft |
| Neun Schriftfamilien | OFL-Texte neben den Schriften, Dateien und Prüfsummen erfasst |
| Nachgeladene Modelle | Modellkarten der festgelegten Hugging-Face-Revisionen und Original-Lizenztexte vorbereitet |
| FFmpeg/FFprobe 9.1 | Eigener Build aus festgelegten, geprüften Quellen auf GitHub Actions; alle Quellen einschließlich Compiler-Laufzeitteilen gesammelt und veröffentlicht |
| Electrons eigene ffmpeg.dll | Datei gegen das offizielle Electron-Archiv 45.6.1 geprüft, Chromium-Quellen und Electron-Patches als Paket im GitHub-Release |

Mediabunnys Archiv stimmt mit der SHA512-integrity in package-lock.json überein.
Die 70 erfassten Quelldateien beziehungsweise Metadatendateien stimmen mit
dem lokal verwendeten Paket überein. Das Archiv enthält die ursprünglichen
Quellen, während Veyras gebündelte JavaScript-Datei dafür allein nicht reicht.
Die Bereitstellung folgt [MPL 2.0, Abschnitt 3.2](https://www.mozilla.org/en-US/MPL/2.0/).

DirectML wurde gegen das Original aus Microsoft.AI.DirectML 1.15.4 geprüft.
Die kompletten DLL-Dateien haben verschiedene Signaturblöcke. Nach Ausnehmen
von Zertifikatstabelle, Zertifikatsverzeichnis und PE-Prüfsumme sind die
Programmabbilder identisch. Die vorhandene DLL wurde nicht ersetzt.

Die Modellkarten nennen MIT. Bei Silero und BiRefNet liegt an der verwendeten
Konvertierungsrevision kein eigener LICENSE-Text. Deshalb sind zusätzlich
die Original-Lizenztexte der Ursprungsprojekte und die Modellkarten enthalten.
Die großen Modellgewichte wurden für diese Prüfung nicht erneut heruntergeladen.
Die Anwendung prüft sie beim Herunterladen gegen ihre festgelegten SHA256-Werte.

Die Schriftprüfung umfasst vorhandene OFL-Texte und Dateiprüfsummen.
Ein unabhängiger Vergleich jeder Schriftdatei mit dem damaligen Google-Fonts-
Download ist damit nicht durchgeführt.

## Zusätzliche FFmpeg-Bibliothek von Electron

Neben Veyras getrennt gestartetem FFmpeg-Programm enthält Electron eine eigene
ffmpeg.dll. Sie wurde gegen electron-v45.6.1-win32-x64.zip und dessen offizielle
SHA256-Liste geprüft. Electrons DEPS nennt Chromium 156.0.8078.129, dessen DEPS
wiederum den FFmpeg-Stand 9db86ce5b5b454dfc96c435f9f0723012980c37f festlegt.

Das ursprüngliche Chromium-FFmpeg-Quellarchiv und Electrons Quellarchiv mit
patches/ffmpeg einschließlich der Patch-Reihenfolge liegen im lokalen Cache.
Versionen, URLs und Prüfsummen stehen in
third-party/electron-ffmpeg-source-status.json. Beide Archive werden mit den
DEPS-Dateien und einer Beschreibung als electron-45.6.1-ffmpeg-sources.zip im
selben GitHub-Release wie das Programm veröffentlicht. Die Quellen wurden nicht
erneut kompiliert. Der vollständige Chromium-Bauablauf (GN, Ninja, Toolchain)
ist wegen seiner Größe nicht als Archiv enthalten, sondern über Electrons
Bauanleitung und die DEPS-Dateien festgelegt. Ob das für jede Auslegung der
LGPL ausreicht, ist nicht rechtlich geprüft.

Der separate ffmpeg-v45.6.1-win32-x64.zip-Download von Electron enthält eine
andere FFmpeg-Variante. Für den Binärvergleich wurde deshalb das vollständige
Electron-Archiv verwendet, das der tatsächlich verwendeten Laufzeit entspricht.

## Veyras FFmpeg-Build

ffmpeg.exe und ffprobe.exe sind ein eigener, schlanker Build von FFmpeg 9.1.
Er entsteht öffentlich auf GitHub Actions (.github/workflows/ffmpeg-build.yml)
mit dem Skript scripts/ffmpeg-build/build.sh. Die Quellstände sind in
scripts/ffmpeg-build/versions.env festgelegt:

| Quelle | Stand | Prüfung beim Bau |
|---|---|---|
| FFmpeg | 9.1 | SHA256 und GPG-Signatur des FFmpeg-Release-Schlüssels |
| x264 | stable, Commit b35605ace3dd | Git-Commit aus dem offiziellen VideoLAN-Repository |
| dav1d | 1.5.5 | SHA256 laut offizieller VideoLAN-Prüfsummendatei |
| zlib | 1.4 | SHA256 und GPG-Signatur von Mark Adler |
| AMD AMF-Header | 1.5.3 | SHA256 laut GitHub-Release |
| mingw-w64 | 11.0.1-3build1 (Ubuntu) | Ubuntu-Quellpaket |
| gcc-mingw-w64 / gcc-13 | 26.1 / 13.2.0-6ubuntu1 (Ubuntu) | Ubuntu-Quellpaket, Prüfsummen aus der .dsc |

Aktiviert sind nur die Teile, die Veyra braucht: FFmpegs eigene Decoder,
x264 (Hintergrundmasken), AMD AMF (h264_amf für Proxys), dav1d (AV1),
zlib (PNG), D3D11VA/DXVA2. Netzwerk, Aufnahmegeräte und ffplay sind
abgeschaltet. Die Programme hängen nur von Windows-Systembibliotheken ab.
winpthreads ist nicht enthalten (win32-Thread-Modell). Statisch eingebunden
sind außerdem Startcode und Importbibliotheken von mingw-w64 sowie libgcc.
libgcc steht unter der GCC Runtime Library Exception.

Der Bau sammelt alle verwendeten Quellarchive einschließlich der Ubuntu-
Quellpakete der Compiler-Laufzeitteile, die Bauanleitung und BUILDINFO.txt
mit configure-Zeile und Paketversionen in veyra-ffmpeg-9.1-sources.zip.
Lizenztexte, BUILDINFO.txt und Prüfsummen des Builds liegen in
resources/licenses/ffmpeg und werden mit Veyra ausgeliefert.
scripts/check-bundle.cjs bricht den Setup-Bau ab, wenn resources/bin ein
anderes FFmpeg enthält. Programme und Quellen werden als
veyra-ffmpeg-9.1-win64.zip und veyra-ffmpeg-9.1-sources.zip im
GitHub-Release ffmpeg-9.1-veyra1 und zusätzlich im Release des Programms
veröffentlicht.

Verwendeter Bau: GitHub-Actions-Lauf 49892491694 aus Commit e360c97 auf
Ubuntu 24.04 (Runner-Image 20261129.29.1).

| Datei | SHA256 |
|---|---|
| veyra-ffmpeg-9.1-win64.zip | 7fbe5eb45c4d0509a46c0bee4e504a1726215ffdf5cdcbb71e61d9f8bddb84d8 |
| veyra-ffmpeg-9.1-sources.zip (120 MB) | 84734454d2e7e9ad778703972d950f3f682b963a8050df8380d21b0d30def8bb |
| ffmpeg.exe | 4922088568a03b64bf799a68b829cbf79eed7d77fab56d686e39a9b826f54c4b |
| ffprobe.exe | 129523202cd4d732dac2c4304f154a7a1ec0e9aa39bb171bca067f4fc3c9452f |

Nach dem Herunterladen wurden alle Prüfsummen in beiden Paketen bestätigt.
Ein früherer Lauf aus denselben Quellen ergab Programme, die sich nur in
6 Bytes (Zeitstempel und PE-Prüfsumme im Dateikopf) unterscheiden.
Mit den Programmen wurden Veyras FFmpeg-Aufgaben auf einem Windows-11-PC
mit AMD Radeon RX 9060 XT geprüft: ffprobe, Vorschaubilder (JPEG), PNG,
Tonspur für Wellenform und Beats, x264, AMD-Proxy mit h264_amf und
AV1-Wiedergabe.

Der Bau ist nachvollziehbar, aber nicht Bit für Bit reproduzierbar geprüft:
Die Ubuntu-Werkzeuge stammen aus dem Image des GitHub-Runners. Ihre genauen
Versionen stehen in BUILDINFO.txt, ihre Quellen im Quellpaket.

Früher war ein FFmpeg-Build eines anderen Anbieters vorgesehen. Für dessen
statisch eingebundene Bibliotheken ließen sich die vollständigen Quellen nicht
zuordnen. Er wird deshalb nicht mehr verwendet. Die Anfrage beim Anbieter
(GyanD/codexffmpeg Issue #267) ist damit für Veyra erledigt.

Quellen für die Anforderungen

- [GPLv3, insbesondere Abschnitt 6](https://www.gnu.org/licenses/gpl-3.0.html)
- [FFmpeg-Lizenzinformationen](https://ffmpeg.org/legal.html)
- [GCC Runtime Library Exception](https://www.gnu.org/licenses/gcc-exception-3.1.html)

## Wiederholbare Prüfung

```powershell
npm.cmd run licenses
```

Der Befehl sammelt die Lizenztexte der derzeit ausgelieferten npm-Pakete neu
und prüft Originaldokumente, Mediabunny-Quellarchiv, Schriftlizenzen und die
FFmpeg-Lizenztexte gegen die Prüfsummen des Builds.
Bei Versionsänderungen müssen die zugehörigen Quellen und Nachweise
aktualisiert werden. Der Befehl bestätigt technische Nachweise und erteilt
keine rechtliche Freigabe.

Beim nächsten npm.cmd run dist werden Sammlung und Prüfung vor dem Packen
ausgeführt. Die Lizenzdateien, Mediabunnys Quellen und Veyras GPL mit
DirectML-Zusatzerlaubnis werden dann mitgeliefert.
Der bereits installierte Build 1.2.3 wurde dadurch nicht nachträglich verändert.

## Maschinenlesbare Unterlagen

- resources/licenses/npm-components.json erfasst ausgelieferte npm-Pakete.
- resources/licenses/original-documents.json erfasst Originaltexte mit Herkunft.
- third-party/npm-lock-inventory.json umfasst auch Entwicklungsabhängigkeiten.
- third-party/verified-files.json hält die Binär- und Quellenvergleiche fest.
- third-party/native-and-font-files.json erfasst Dateien und Prüfsummen.
- third-party/downloads.json erfasst spätere Downloads aus den Programmdefinitionen.
- resources/licenses/ffmpeg/BUILDINFO.txt und SHA256SUMS.txt beschreiben den FFmpeg-Build.

Eine Paketprobe wurde in einem separaten temporären Ausgabeordner gebaut.
53 Lizenz- und Quelldateien wurden im Ergebnis byteweise verglichen.
Alle 17 npm-Pakete in app.asar haben einen passenden Lizenznachweis.
Zusammen mit den sechs gebündelten Renderer-Paketen sind 23 erfasst.

Die Quellcode-Herkunft aller selbst entwickelten Funktionen wurde hier nicht
unabhängig Zeile für Zeile untersucht. Die Angaben aus der früheren
Projektdokumentation ersetzen diese Prüfung nicht.
