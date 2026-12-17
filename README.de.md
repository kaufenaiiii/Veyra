![Veyra – Einfach schneiden. Videoschnitt für Windows.](docs/assets/veyra-banner.png)

<p align="center">
  <a href="README.md">English</a> · <strong>Deutsch</strong> · <a href="README.es.md">Español</a>
</p>

<p align="center">
  <a href="#herunterladen"><strong>Herunterladen</strong></a>
  &nbsp;·&nbsp;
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

## Herunterladen

### **[⬇ Veyra herunterladen](https://github.com/kaufenaiiii/Veyra/releases/download/v1.3.0/Veyra-Setup-1.3.0.exe)**

Version 1.3.0 für Windows 10/11 (64 Bit), 166 MB. Datei öffnen und den
Schritten folgen – Veyra erscheint danach im Startmenü.

Windows warnt beim ersten Start, weil Veyra nicht digital signiert ist:
**„Weitere Informationen“ → „Trotzdem ausführen“**. Das ist eine frühe
Testversion – rechne mit Fehlern und sichere wichtige Projekte.
[Alle Dateien, Prüfsummen und Quellen](https://github.com/kaufenaiiii/Veyra/releases/tag/v1.3.0)

Veyra ist ein Videoschnittprogramm für Windows. Schneide lange Aufnahmen,
baue Gaming-Highlights zusammen und gestalte deine Clips mit Effekten,
Übergängen und Texten.

Die Oberfläche gibt es auf **Deutsch, Englisch und Spanisch**. Veyra richtet
sich automatisch nach der Windows-Sprache; umstellen lässt sie sich jederzeit
unter **Einstellungen → Sprache**.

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

Die Angaben beziehen sich auf Veyra **1.3.0**.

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

Die beiden Skripte laden FFmpeg und die Spracherkennungs-Engine und prüfen
dabei feste Prüfsummen. FFmpeg ist ein eigener schlanker Build, der aus
[`scripts/ffmpeg-build`](scripts/ffmpeg-build) auf GitHub Actions entsteht.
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

Für 1.3.0 liefen die TypeScript-Prüfung und alle 399 Tests auf dem
Entwicklungs-PC. Für 1.2.4 wurde zusätzlich eine frische Installation der
Abhängigkeiten in einem getrennten Ordner geprüft. Ein Test auf einem
zweiten PC steht noch aus.

Die bisherigen Praxistests fanden mit einer AMD-Grafikkarte statt
(Radeon RX 9060 XT). Hardware-Encoding hängt von Grafikkarte und Treiber ab.
Mit NVIDIA- oder Intel-Grafik ist Veyra noch nicht getestet.

### Übersetzungen

Der deutsche Text ist der Schlüssel jeder Übersetzung. Die englischen und
spanischen Texte liegen in [`src/shared/i18n`](src/shared/i18n).
`node scripts/i18n-check.cjs` zeigt fehlende oder nicht mehr benutzte Texte,
und die Tests schlagen fehl, wenn eine Übersetzung fehlt.

### Setup und Version ohne Installation

`npm.cmd run dist:public` erstellt Setup und ZIP-Datei ohne Installation im Ordner
`release`, so wie sie auf GitHub veröffentlicht werden. Der Bau bricht ab,
wenn ein lokaler Projektpfad im Programm landen würde oder FFmpeg nicht dem
dokumentierten Build entspricht.

Die vollständigen Quellen des mitgelieferten FFmpeg und der `ffmpeg.dll`
von Electron liegen im jeweiligen Release. Details stehen in
[Quellen und Nachweise](docs/QUELLEN-UND-NACHWEISE.md).

Setup und Programm sind nicht digital signiert. Windows SmartScreen zeigt
deshalb beim ersten Start eine Warnung („Weitere Informationen“ →
„Trotzdem ausführen“). Die SHA256-Prüfsummen stehen im Release.

### Updates

Ab 1.2.5 fragt Veyra kurz nach dem Start bei GitHub, ob es ein neueres
Release gibt. Dabei sieht GitHub die IP-Adresse, sonst wird nichts
übertragen. Ist eine neue Version da, erscheint oben rechts der Knopf
„Update“. Ein Klick lädt das Setup, prüft es gegen die SHA-256-Prüfsumme,
die GitHub für die Datei angibt, und installiert es nach dem Schließen.
In der Version ohne Installation öffnet der Knopf stattdessen die
Download-Seite. Die automatische Suche lässt sich unter Einstellungen → Mehr
ausschalten; „Nach Updates suchen“ im Menü fragt dann nur auf Wunsch.
`npm.cmd run dist` baut weiterhin eine Version mit lokalem Update-Ordner
für die eigene Entwicklung.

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
mit denen sich das Problem wiederholen lässt. Meldungen auf Deutsch,
Englisch oder Spanisch sind willkommen.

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
