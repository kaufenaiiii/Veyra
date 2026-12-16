![Veyra – Einfach schneiden. Videoschnitt für Windows.](docs/assets/veyra-banner.png)

<p align="center">
  <a href="#was-veyra-kann">Funktionen</a>
  &nbsp;·&nbsp;
  <a href="#so-sieht-veyra-aus">Screenshots</a>
  &nbsp;·&nbsp;
  <a href="#aus-dem-quellcode-starten">Loslegen</a>
  &nbsp;·&nbsp;
  <a href="https://github.com/kaufenaiiii/Veyra/issues/new/choose">Fehler melden</a>
  &nbsp;·&nbsp;
  <a href="CONTRIBUTING.md">Mitmachen</a>
</p>

Veyra ist ein Videoschnittprogramm für Windows mit deutscher Oberfläche.
Schneide lange Aufnahmen, baue Gaming-Highlights zusammen und gestalte deine
Clips mit Effekten, Übergängen und Texten.

> **Quellcode verfügbar · Windows-Installer in Vorbereitung**
>
> Du kannst Veyra bereits selbst bauen. Ein fertiges Setup zum direkten
> Installieren ist noch nicht veröffentlicht.

## So sieht Veyra aus

![Veyras Editor mit Medienbibliothek, Videovorschau, Projekteinstellungen und Timeline.](docs/assets/screenshots/veyra-editor.png)

*Der Editor mit einem leeren Testprojekt – bereit für deine Videos, Musik und Bilder.*

<table>
  <tr>
    <th>Startbildschirm</th>
    <th>Neues Projekt</th>
  </tr>
  <tr>
    <td width="56%" valign="top">
      <img src="docs/assets/screenshots/veyra-start.png" alt="Veyras Startbildschirm mit Formatauswahl und zuletzt geöffneten Projekten." width="100%">
    </td>
    <td width="44%" valign="top">
      <img src="docs/assets/screenshots/veyra-neues-projekt.png" alt="Neues Projekt mit Name, Speicherort, Bildformat, Auflösung und Bildrate anlegen." width="100%">
    </td>
  </tr>
</table>

Echte Aufnahmen aus Veyra **1.2.3**.
[Hinweise zu den Screenshots](docs/assets/screenshots/README.md)

## Was Veyra kann

| Bereich | Möglichkeiten |
| --- | --- |
| **Schneiden** | Mehrere Video- und Audiospuren, Teilen, Trimmen, Verschieben, Einrasten und Rückgängig |
| **Bild gestalten** | 28 Effekte, Bildausschnitt, Position, Deckkraft und animierte Keyframes |
| **Übergänge** | 28 Übergänge mit Vorschau direkt in der Bibliothek |
| **Text & Untertitel** | Textvorlagen, 10 Textanimationen und automatisch erzeugte Untertitel |
| **Ton bearbeiten** | Wellenformen, Stereo-Pegel, Lautstärke sowie Ein- und Ausblenden |
| **Tempo & Ausgabe** | Geschwindigkeit und Speed-Ramps, Hochkant- und Querformat, Videoexport |

Die Angaben beziehen sich auf den Quellcode-Stand **1.2.3**.

## Aus dem Quellcode starten

Du brauchst **Windows x64**, **Git** und **Node.js mit npm**.

```powershell
git clone https://github.com/kaufenaiiii/Veyra.git
Set-Location Veyra
npm.cmd ci
powershell -ExecutionPolicy Bypass -File scripts/get-ffmpeg.ps1
powershell -ExecutionPolicy Bypass -File scripts/get-whisper.ps1
npm.cmd run dev
```

Die beiden Skripte laden FFmpeg und die Spracherkennungs-Engine.
Zusätzliche Modelle für Untertitel und Freistellen werden bei Bedarf
in Veyra heruntergeladen.

<details>
<summary><strong>Build, Tests und technische Hinweise</strong></summary>

### Prüfen und bauen

```powershell
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
npm.cmd run licenses
```

Eine frische Installation der Abhängigkeiten, der Build und alle 391 Tests
wurden für Stand 1.2.3 in einem getrennten Ordner auf dem Entwicklungs-PC
geprüft. Ein Test auf einem zweiten PC steht noch aus.

Die bisherigen Praxistests fanden hauptsächlich mit einer AMD-Grafikkarte
statt. Hardware-Encoding hängt von Grafikkarte, Treiber und FFmpeg-Build ab.

### Setup und portable Version

`npm.cmd run dist` erstellt Setup und portable ZIP-Datei im Ordner
`release`. Vor einer öffentlichen Weitergabe sind die vollständigen
zugehörigen Quellen der mitgelieferten Komponenten bereitzustellen.
Beim verwendeten FFmpeg-9.1-Build ist dieser Punkt noch offen.
Der Stand ist in [Quellen und Nachweise](docs/QUELLEN-UND-NACHWEISE.md)
dokumentiert.

Der vorhandene Updater sucht lokal nach neu gebauten Installationsdateien.
Öffentliche Updates über GitHub sind noch nicht eingerichtet.

</details>

## Schnell zurechtfinden

| Aktion | Bedienung |
| --- | --- |
| Clip teilen | **S** |
| Rückgängig | **Strg + Z** |
| Durch die Timeline-Spuren scrollen | **Mausrad** |
| Am Mauszeiger zoomen | **Strg + Mausrad** |
| Anderen Zeitbereich zeigen | Den Ausschnitt in der Übersichtsleiste verschieben |

## Gemeinsam besser machen

**Ein Fehler ist dir aufgefallen?** Nutze die
[Fehlermeldevorlage](https://github.com/kaufenaiiii/Veyra/issues/new/choose).
Hilfreich sind die Veyra-Version, deine Windows-Version und die Schritte,
mit denen sich das Problem wiederholen lässt.

**Du möchtest etwas beitragen?** In [CONTRIBUTING.md](CONTRIBUTING.md)
findest du Hinweise zum Entwickeln, Testen und Einreichen von Änderungen.

Teile nur Material, das du veröffentlichen darfst. Entferne persönliche
Angaben aus Screenshots und Protokollen.

## Lizenz

Veyras eigener Code steht unter **GNU GPL Version 3** mit einer gezielten
**zusätzlichen Erlaubnis für DirectML**.

[GPLv3](LICENSE) · [DirectML-Zusatzerlaubnis](LICENSE-DIRECTML-EXCEPTION.txt) ·
[Drittanbieter und Schriften](docs/LIZENZEN.md)

Fremde Komponenten behalten ihre eigenen Lizenzen.

Copyright © 2026 kaufenaiiii und weitere Veyra-Beitragende.
