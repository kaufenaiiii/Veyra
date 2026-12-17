![Veyra – Simply edit. Video editing for Windows.](docs/assets/veyra-banner-en.png)

<p align="center">
  <strong>English</strong> · <a href="README.de.md">Deutsch</a> · <a href="README.es.md">Español</a>
</p>

<p align="center">
  <a href="#download"><strong>Download</strong></a>
  &nbsp;·&nbsp;
  <a href="#what-veyra-can-do">Features</a>
  &nbsp;·&nbsp;
  <a href="#what-veyra-looks-like">Screenshots</a>
  &nbsp;·&nbsp;
  <a href="#run-from-source">Get started</a>
  &nbsp;·&nbsp;
  <a href="https://github.com/kaufenaiiii/Veyra/issues/new/choose">Report a bug</a>
  &nbsp;·&nbsp;
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

## Download

### **[⬇ Download Veyra](https://github.com/kaufenaiiii/Veyra/releases/download/v1.3.0/Veyra-Setup-1.3.0.exe)**

Version 1.3.0 for Windows 10/11 (64-bit), 166 MB. Open the file and follow
the steps – Veyra then appears in the Start menu.

Windows shows a warning on first launch because Veyra is not digitally signed:
**“More info” → “Run anyway”**. This is an early test version – expect bugs
and back up important projects.
[All files, checksums and sources](https://github.com/kaufenaiiii/Veyra/releases/tag/v1.3.0)

Veyra is a video editor for Windows. Cut long recordings, put together gaming
highlights and style your clips with effects, transitions and text.

The interface is available in **English, German and Spanish**. Veyra follows
the Windows language automatically; you can change it any time under
**Settings → Language**.

## What Veyra looks like

![Veyra's editor with media library, video preview, project settings and timeline.](docs/assets/screenshots/veyra-editor-en.png)

*The editor with an empty test project – ready for your videos, music and pictures.*

<table>
  <tr>
    <th>Start screen</th>
    <th>New project</th>
  </tr>
  <tr>
    <td width="56%" valign="top">
      <img src="docs/assets/screenshots/veyra-start-en.png" alt="Veyra's start screen with format choice and recently opened projects." width="100%">
    </td>
    <td width="44%" valign="top">
      <img src="docs/assets/screenshots/veyra-new-project-en.png" alt="Creating a new project with name, location, aspect ratio, resolution and frame rate." width="100%">
    </td>
  </tr>
</table>

Real captures from Veyra **1.3.0**.
[Notes on the screenshots](docs/assets/screenshots/README.md)

## What Veyra can do

| Area | Features |
| --- | --- |
| **Editing** | Multiple video and audio tracks, split, trim, move, snapping and undo |
| **Picture** | 28 effects, crop, position, opacity and animated keyframes |
| **Transitions** | 28 transitions with a preview right in the library |
| **Text & subtitles** | Text presets, 10 text animations and automatically generated subtitles |
| **Audio** | Waveforms, stereo meter, volume, fade in and fade out |
| **Speed & output** | Speed changes and speed ramps, portrait and landscape, video export |

These details refer to Veyra **1.3.0**.

## Run from source

You need **Windows x64**, **Git** and **Node.js with npm**.

```powershell
git clone https://github.com/kaufenaiiii/Veyra.git
Set-Location Veyra
npm.cmd ci
powershell -ExecutionPolicy Bypass -File scripts/get-ffmpeg.ps1
powershell -ExecutionPolicy Bypass -File scripts/get-whisper.ps1
npm.cmd run dev
```

The two scripts download FFmpeg and the speech recognition engine and verify
fixed checksums. FFmpeg is a separate slim build produced from
[`scripts/ffmpeg-build`](scripts/ffmpeg-build) on GitHub Actions.
Additional models for subtitles and background removal are downloaded inside
Veyra when needed.

<details>
<summary><strong>Build, tests and technical notes</strong></summary>

### Check and build

```powershell
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
npm.cmd run licenses
```

For 1.3.0 the TypeScript check and all 399 tests were run on the development
PC. For 1.2.4 a fresh install of the dependencies was also checked in a
separate folder. A test on a second PC is still pending.

Practical tests so far used an AMD graphics card (Radeon RX 9060 XT).
Hardware encoding depends on the graphics card and driver. Veyra has not yet
been tested with NVIDIA or Intel graphics.

### Translations

German text is the key for every translation. The English and Spanish texts
are in [`src/shared/i18n`](src/shared/i18n). `node scripts/i18n-check.cjs`
lists missing or unused texts, and the tests fail if a translation is missing.

### Setup and version without installation

`npm.cmd run dist:public` creates the setup and the ZIP file without
installation in the `release` folder, exactly as they are published on GitHub.
The build stops if a local project path would end up in the program or if
FFmpeg does not match the documented build.

The complete sources of the bundled FFmpeg and Electron's `ffmpeg.dll` are
attached to each release. Details are in
[Sources and evidence](docs/QUELLEN-UND-NACHWEISE.md) (German).

Setup and program are not digitally signed. Windows SmartScreen therefore
shows a warning on first launch (“More info” → “Run anyway”). The SHA-256
checksums are listed in the release.

### Updates

Since 1.2.5, Veyra asks GitHub shortly after starting whether there is a
newer release. GitHub sees the IP address; nothing else is sent. If a new
version is available, an “Update” button appears at the top right. One click
downloads the setup, checks it against the SHA-256 checksum that GitHub lists
for the file, and installs it after closing. In the version without
installation the button opens the download page instead. The automatic check
can be turned off under Settings → More; “Check for updates” in the menu then
only asks when you want it to. `npm.cmd run dist` still builds a version with
a local update folder for your own development.

</details>

## Find your way quickly

| Action | How |
| --- | --- |
| Split clip | **S** |
| Undo | **Ctrl + Z** |
| Scroll through the timeline tracks | **Mouse wheel** |
| Zoom at the mouse pointer | **Ctrl + mouse wheel** |
| Show a different time range | Drag the visible area in the overview bar |

## Making it better together

**Found a bug?** Use the
[bug report template](https://github.com/kaufenaiiii/Veyra/issues/new/choose).
The Veyra version, your Windows version and the steps that reproduce the
problem are helpful. Reports in English, German or Spanish are welcome.

**Want to contribute?** [CONTRIBUTING.md](CONTRIBUTING.md) has notes on
developing, testing and submitting changes.

Only share material you are allowed to publish. Remove personal details from
screenshots and logs.

## License

Veyra's own code is licensed under the **GNU GPL version 3** with a specific
**additional permission for DirectML**.

[GPLv3](LICENSE) · [DirectML additional permission](LICENSE-DIRECTML-EXCEPTION.txt) ·
[Third parties and fonts](docs/LIZENZEN.md) (German)

Third-party components keep their own licenses.

Copyright © 2026 kaufenaiiii and other Veyra contributors.
