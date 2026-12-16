# Veyra

Veyra ist ein Videoschnittprogramm für Windows mit deutscher Oberfläche.
Es ist auf lange Aufnahmen, Gaming-Clips und einen einfachen Schnittablauf ausgelegt.

Veyras Quellcode wird unter GNU GPL Version 3 mit zusätzlicher
DirectML-Erlaubnis veröffentlicht.
Die fertigen Windows-Installer sind noch nicht öffentlich freigegeben.

## Funktionen

- Videos, Audiodateien und Bilder importieren.
- Mehrere Spuren bearbeiten, Clips teilen, trimmen und verschieben.
- Effekte, Übergänge, Texte und Textanimationen verwenden.
- Untertitel mit herunterladbaren Spracherkennungsmodellen erzeugen.
- Lautstärke, Bildausschnitt und Geschwindigkeit bearbeiten.
- Projekte speichern und Videos exportieren.

Mit dem Mausrad scrollst du durch die Timeline-Spuren nach oben und unten.
Strg + Mausrad zoomt um den Mauszeiger. Über die Übersichtsleiste kannst du
den sichtbaren Zeitbereich verschieben.

## Entwicklungsstand

Der aktuelle lokale Stand ist 1.2.3. Er wurde hauptsächlich auf einem
Windows-PC mit AMD-Grafikkarte getestet. Andere Grafikkarten und PCs benötigen
weitere Tests. Eine vollständige Liste unterstützter Systeme ist noch offen.

Für den vorgesehenen Windows-Build wird ein 64-Bit-System benötigt.
Hardware-Encoding hängt von Grafikkarte, Treiber und FFmpeg-Build ab.
Einige KI-Funktionen laden zusätzliche Modelle herunter und benötigen dafür
eine Internetverbindung sowie freien Speicherplatz.

## Aus dem Quellcode starten

Du brauchst Windows, Git sowie eine aktuelle Node.js-LTS-Version mit npm.
Eine frische Installation der Abhängigkeiten und der Neuaufbau wurden in
einem getrennten Ordner auf dem Entwicklungs-PC geprüft.
Ein Test auf einem zweiten PC steht noch aus.

Im Projektordner führst du aus

```powershell
npm.cmd ci
powershell -ExecutionPolicy Bypass -File scripts/get-ffmpeg.ps1
powershell -ExecutionPolicy Bypass -File scripts/get-whisper.ps1
npm.cmd run dev
```

Die Downloadskripte holen zusätzliche Programme. Das FFmpeg-Skript lädt die feste Version 9.1 und prüft das Archiv per
SHA256. Die vollständigen zugehörigen Quellen der statisch eingebundenen
Bibliotheken fehlen für den öffentlichen Binärrelease noch.

## Prüfen und bauen

```powershell
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
```

`npm.cmd run dist` erstellt Setup und portable ZIP-Datei im Ordner `release`.
Vor einer Weitergabe müssen die Lizenzhinweise und die zugehörigen Quellen
der mitgelieferten Komponenten vollständig bereitstehen.

## Updates

Der bisherige Updater sucht lokal nach neu gebauten Installationsdateien.
Öffentliche Updates über GitHub sind noch nicht eingerichtet. Ein öffentlicher
Build muss diesen lokalen Updateweg entsprechend anpassen.

## Fehler melden

Beschreibe, was du gemacht hast, welches Ergebnis du erwartet hast und was
tatsächlich passiert ist. Nenne Veyra-Version, Windows-Version und Grafikkarte.
Bei Exportproblemen helfen Format, Auflösung und Bildrate der Quelldatei.
Teile nur Material, das du veröffentlichen darfst. Entferne persönliche
Informationen aus Screenshots, Projekten und Protokollen.

Hinweise für Beiträge stehen in [CONTRIBUTING.md](CONTRIBUTING.md).

## Lizenz

Copyright (c) 2026 kaufenaiiii und weitere Veyra-Beitragende.

Der eigene Programmcode von Veyra wird unter GNU GPL Version 3 veröffentlicht
(`GPL-3.0-only`) mit einer gezielten
[zusätzlichen Erlaubnis für DirectML](LICENSE-DIRECTML-EXCEPTION.txt).
Den vollständigen GPL-Text findest du in [LICENSE](LICENSE).
Weitergabe und Änderungen sind nach diesen Bedingungen erlaubt, auch
kommerziell. Veyra wird ohne die in der Lizenz ausgeschlossene Gewährleistung
bereitgestellt.

Fremde Komponenten behalten ihre eigenen Lizenzen. Dazu gehören die Schriften,
Bibliotheken, externen Programme und separat heruntergeladenen Modelle.
Siehe [die Lizenzübersicht](docs/LIZENZEN.md) und
[die Drittanbieterhinweise](resources/licenses/DRITTANBIETER.txt).
Die Prüfung der Binärpakete für die erste öffentliche Version läuft noch.
Der aktuelle Stand der Quellenprüfung steht in
[Quellen und Nachweise](docs/QUELLEN-UND-NACHWEISE.md).
