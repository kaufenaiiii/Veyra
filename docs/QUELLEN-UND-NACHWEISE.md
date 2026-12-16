# Quellen und Lizenznachweise

Geprüfter lokaler Stand vom 16.12.2026, ausgehend von Veyra 1.2.3.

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
| FFmpeg/FFprobe 9.1 | Binärdateien stimmen exakt mit dem offiziellen Windows-Release überein; Download auf feste Version und SHA256 festgelegt |
| Electrons eigene ffmpeg.dll | Datei gegen das offizielle Electron-Archiv 45.6.1 geprüft, Chromium-Quellen und Electron-Patches lokal gesichert |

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
third-party/electron-ffmpeg-source-status.json. Die Quellen wurden nicht erneut
kompiliert. Für den öffentlichen Release müssen diese Quellen, Patches und
Bauanleitung ebenfalls zugänglich sein. Die alleinige Lizenzsammlung im
Programm ersetzt deren Bereitstellung nicht.

Der separate ffmpeg-v45.6.1-win32-x64.zip-Download von Electron enthält eine
andere FFmpeg-Variante. Für den Binärvergleich wurde deshalb das vollständige
Electron-Archiv verwendet, das der tatsächlich verwendeten Laufzeit entspricht.

## Noch offen bei FFmpeg

Das offizielle Release 9.1 verweist auf
[FFmpeg-Commit 74e4393595](https://github.com/FFmpeg/FFmpeg/commit/74e4393595).
Das Quellarchiv dieses FFmpeg-Stands wurde lokal unter
third_party/source-cache/ffmpeg-74e4393595.tar.gz gesichert.
Prüfsumme und Herkunft stehen in third-party/ffmpeg-source-status.json.
Dieser Cache wird wegen seiner Größe nicht in Git aufgenommen.

Der verwendete Build ist statisch und enthält zahlreiche externe Bibliotheken,
unter anderem x264, x265, GnuTLS und Rubber Band. Die README im offiziellen
Binärarchiv nennt für 38 externe Bibliotheken Versionsstände, darunter
x264, x265 und Rubber Band. Diese Angaben wurden unverändert gesichert
und zusätzlich in einer Tabelle erfasst. Für weitere aktivierte Komponenten
wie GnuTLS und libxml2 fehlen dort genaue Versionen. Auch die vollständigen
zugehörigen Quellen, mögliche Patches und Bauinformationen sind noch nicht
zusammengestellt. Ein Archiv nur des FFmpeg-Hauptprojekts genügt dafür nicht.

Die bisherigen allgemeinen Downloadlinks in den Drittanbieterhinweisen haben
das nicht gelöst. Ein Entwurf für eine konkrete Quellenanfrage steht in
QUELLENANFRAGE-FFMPEG.txt. Die Anfrage wurde mit ausdrücklicher Nutzerfreigabe über kaufenaiiii
[als Issue #267 veröffentlicht](https://github.com/GyanD/codexffmpeg/issues/267).
Eine Antwort steht noch aus. Eine ältere ähnliche Anfrage zu 9.0.2
(Issue #260) enthält keine Bezugsadresse für ein vollständiges Quellpaket.

Für einen öffentlichen Download des bisherigen Installers bleibt dieser Punkt
offen. Alternativ könnte eine gesondert beauftragte öffentliche Version FFmpeg
vom Nutzer direkt beim Anbieter beziehen. Das würde Änderungen am Startablauf
und erneute Tests erfordern. Es wurde hierfür noch keine Funktion geändert.

Quellen für die Anforderungen und den Anbieterstand

- [GPLv3, insbesondere Abschnitt 6](https://choosealicense.com/licenses/gpl-3.0/)
- [FFmpeg-Lizenzinformationen](https://ffmpeg.org/legal.html)
- [Offizieller Windows-Build 9.1](https://github.com/GyanD/codexffmpeg/releases/tag/9.1)

## Wiederholbare Prüfung

```powershell
npm.cmd run licenses
```

Der Befehl sammelt die Lizenztexte der derzeit ausgelieferten npm-Pakete neu
und prüft Originaldokumente, Mediabunny-Quellarchiv und Schriftlizenzen.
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
- third-party/ffmpeg-9.1-build.txt und ffmpeg-9.1-buildconf.txt halten die Build-Angaben fest.
- third-party/ffmpeg-9.1-provider-README.txt enthält die Original-Build-README.
- third-party/ffmpeg-provider-library-versions.json erfasst die dort genannten Bibliotheksversionen.

Eine Paketprobe wurde in einem separaten temporären Ausgabeordner gebaut.
53 Lizenz- und Quelldateien wurden im Ergebnis byteweise verglichen.
Alle 17 npm-Pakete in app.asar haben einen passenden Lizenznachweis.
Zusammen mit den sechs gebündelten Renderer-Paketen sind 23 erfasst.

Die Quellcode-Herkunft aller selbst entwickelten Funktionen wurde hier nicht
unabhängig Zeile für Zeile untersucht. Die Angaben aus der früheren
Projektdokumentation ersetzen diese Prüfung nicht.
