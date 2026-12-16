# Lizenzen

Veyras eigener Code steht unter GNU GPL Version 3 mit der vom Nutzer
freigegebenen [DirectML-Zusatzerlaubnis](../LICENSE-DIRECTML-EXCEPTION.txt).
Der unveränderte GPL-Text steht in [LICENSE](../LICENSE).
Fremde Komponenten behalten ihre eigenen Lizenzen.

Diese Übersicht unterscheidet den bisherigen Installer von den neu
vorbereiteten Lizenzdateien. Ein neuer öffentlicher Installer ist noch
nicht freigegeben.

## Bibliotheken im Programm

Die tatsächlich ausgelieferten npm-Pakete und ihre konkreten Versionen sind in
[der Komponentenliste](../resources/licenses/npm-components.json) erfasst.
Ihre Originaltexte liegen unter resources/licenses/npm.
Die Liste umfasst sowohl gebündelten Renderer-Code als auch die
Node-Abhängigkeiten im App-Paket.

| Bestandteil | Bedingungen |
|---|---|
| React, React DOM, Scheduler und Zustand | MIT |
| Lucide React | ISC und weitere im Original-Lizenztext enthaltene Hinweise |
| Mediabunny 1.66.5 | MPL-2.0, ursprüngliches Quellarchiv wird mitgeliefert |
| ONNX Runtime Node/Common 1.31.1 | MIT, zusätzliche Hinweise der enthaltenen Komponenten liegen separat bei |
| Native Hilfspakete von ONNX Runtime | Einzelne MIT-, ISC- und BSD-Lizenzen laut Komponentenliste |

Auch unverändert verwendeter MPL-Code muss bei Weitergabe seiner ausführbaren
Form in Quellform verfügbar sein. Mediabunnys TypeScript-Quellen liegen
deshalb im Original-npm-Archiv unter resources/licenses/sources.
Die früheren Angaben, nur eigene Änderungen an der Bibliothek offenzulegen
und alle npm-Quellen bereits vollständig in app.asar mitzuliefern, waren
unzutreffend.

## Externe Programme und native Bibliotheken

| Bestandteil | Lizenznachweis |
|---|---|
| FFmpeg/FFprobe 9.1, eigener Build (mit x264, dav1d, zlib, AMF-Headern) | Lizenztexte, BUILDINFO.txt und Prüfsummen unter resources/licenses/ffmpeg; alle Quellen als veyra-ffmpeg-9.1-sources.zip im GitHub-Release |
| whisper.cpp b5907 mit ggml-CPU-Dateien | Original-MIT-Text unter resources/licenses/whisper-b5907-LICENSE.txt |
| DirectML 1.15.4 | Vollständige proprietäre Microsoft-Bedingungen unter resources/licenses/DirectML-1.15.4-LICENSE.txt |
| DirectX Shader Compiler 1.8.2502 | Vollständige LICENSE.TXT des Tags unter resources/licenses |
| Electron, Chromium und Node.js | LICENSE.electron.txt und LICENSES.chromium.html neben Veyra.exe |

FFmpeg wird als eigenes Programm gestartet. Veyra verwendet einen eigenen,
schlanken FFmpeg-Build, der öffentlich auf GitHub Actions aus festgelegten
Quellen entsteht (scripts/ffmpeg-build, .github/workflows/ffmpeg-build.yml).
Wegen x264 stehen ffmpeg.exe und ffprobe.exe unter der GPL. Alle Quellen
einschließlich der Compiler-Laufzeitteile werden beim Bau mitgesammelt und
neben dem Programm veröffentlicht. Details stehen in
[Quellen und Nachweise](QUELLEN-UND-NACHWEISE.md).

DirectML bleibt proprietär. Die gezielte zusätzliche Erlaubnis gilt für die
Kombination mit Veyras eigenem GPL-Code. Sie ersetzt weder Microsofts
Bedingungen noch die Lizenzen anderer Komponenten.

## Heruntergeladene Modelle

Whisper, Silero VAD, Longpipe und BiRefNet werden erst bei Bedarf
heruntergeladen. Die whisper.cpp-Engine selbst wird dagegen mitgeliefert
und kann bei Fehlen auch heruntergeladen werden.

[Die Downloadliste](third-party/downloads.json) erfasst die im Code
festgelegten Dateien, Revisionen, URLs und Prüfsummen. Die Modellkarten
dieser Revisionen nennen MIT. Unter resources/licenses/models liegen Kopien
der Modellkarten und die verfügbaren Original-Lizenztexte.

Bei den Silero- und BiRefNet-Konvertierungen liegt an der verwendeten
Hugging-Face-Revision kein eigener LICENSE-Text. Ergänzend liegen die
Lizenztexte der Ursprungsprojekte bei. Die Modelle wurden für diese
Lizenzprüfung nicht erneut vollständig heruntergeladen.

## Schriften

Die neun mitgelieferten Schriftfamilien Inter, Montserrat, Oswald,
Bebas Neue, Anton, Bangers, Pacifico, Caveat und Playfair Display werden
mit den jeweiligen SIL-OFL-1.1-Texten unter
src/renderer/src/assets/fonts/<name>/OFL.txt bereitgestellt.
Beim Packen werden diese Texte nach resources/licenses/fonts übernommen.
Die jeweiligen Urheber- und Namenshinweise stehen in den Originaldateien.

## Eigener Code und eigene Grafiken

Die bisherige Projektdokumentation beschreibt die Effekte, Übergänge,
Animationen und das Veyra-Symbol als eigene Arbeiten. Diese Angaben wurden
bei der Komponentenprüfung nicht unabhängig Zeile für Zeile beziehungsweise
Bild für Bild nachvollzogen. Fremde Vorlagen oder später übernommener Code
müssen mit ihrer tatsächlichen Herkunft und Lizenz ergänzt werden.

Die Vorschau-Beispielbilder für Effekte und Übergänge werden im Programm
erzeugt. Private Testvideos werden nicht als öffentliche Beispiele vorbereitet.

## Prüfung und Versionswechsel

npm.cmd run licenses sammelt und prüft die vorbereiteten technischen Nachweise.
Die vollständigen Prüfgrenzen stehen in [Quellen und Nachweise](QUELLEN-UND-NACHWEISE.md).
Der Befehl bestätigt keine pauschale rechtliche Freigabe.
