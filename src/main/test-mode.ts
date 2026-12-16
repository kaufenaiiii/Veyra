/**
 * Läuft gerade ein automatischer Test (Technik-Test, Selbsttest, Leistungs-Messung)?
 * Dann benutzt Veyra eigene Dateien im Test-Ordner (Einstellungen, „Zuletzt geöffnet“)
 * und erstellt keine Proxys (schont den PC).
 */
export function automaticTestRun(): boolean {
  return !!(process.env['VEYRA_SELFTEST_MEDIA'] || process.env['VEYRA_TECHTEST_FILE'] || process.env['VEYRA_PERFTEST_MEDIA'])
}
