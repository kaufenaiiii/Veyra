# An Veyra mitarbeiten

[English](CONTRIBUTING.md) · **Deutsch**

Fehlermeldungen, kleine Verbesserungen und verständliche Vorschläge helfen
dem Projekt. Beschreibe bei einem Fehler die verwendete Version und die
Schritte, mit denen er erneut auftritt.

Für größere Änderungen eröffne zuerst eine Diskussion im zugehörigen Issue.
So können Ziel und Umfang vor der Umsetzung abgestimmt werden.

## Änderungen prüfen

Installiere die Abhängigkeiten mit npm.cmd ci. Für Änderungen am Code sind
npm.cmd run typecheck, npm.cmd test und npm.cmd run build die vorhandenen
Prüfbefehle. Mit npm.cmd run licenses lassen sich die vorbereiteten
Lizenznachweise prüfen.

Vorschau und Export verwenden dieselbe Render-Pipeline. Änderungen daran
sollten beide Wege berücksichtigen. Schnittaktionen müssen Rückgängig
und Wiederholen unterstützen.

Neue oder geänderte Texte in der Oberfläche brauchen eine englische und eine
spanische Übersetzung in src/shared/i18n. node scripts/i18n-check.cjs zeigt,
was fehlt.

Neue Abhängigkeiten benötigen einen Herkunfts- und Lizenznachweis.
Die konkreten Paketversionen werden in package-lock.json festgehalten.
Die offenen Punkte für öffentliche Binärpakete stehen in
[Quellen und Nachweise](docs/QUELLEN-UND-NACHWEISE.md).

## Rechte an Beiträgen

Reiche nur Beiträge ein, zu deren Weitergabe du berechtigt bist.
Beiträge zu Veyras eigenem Code sollen unter der GNU GPL Version 3 mit
der zusätzlichen DirectML-Erlaubnis aus diesem Repository stehen.
Fremde Komponenten behalten ihre eigenen Lizenzen und Urheberhinweise.

## Material für Fehlermeldungen

Kurze selbst erzeugte Testdateien eignen sich gut, um Fehler nachzustellen.
Entferne persönliche Angaben aus Screenshots und Protokollen. Teile keine
Passwörter oder Zugriffsschlüssel.
