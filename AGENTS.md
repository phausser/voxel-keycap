# AGENTS.md

Web-Editor für 3D-druckbare Keycaps mit Voxelfiguren. Läuft vollständig im Browser, ohne Server.

- [SPEC.md](SPEC.md): was gebaut wird. Maßgeblich bei Widersprüchen.
- [PLAN.md](PLAN.md): Reihenfolge und Status.

Vor der Arbeit beide lesen. Ändert sich das Verhalten, die Spec im selben Commit anpassen; erledigte Punkte im Plan abhaken. Mit **Pat** markierte Punkte hakt nur Pat ab.

## Befehle

```sh
npm install
npm run dev      # Entwicklungsserver
npm run lint     # Oxlint, Warnungen zählen als Fehler
npm test         # Vitest, einmaliger Lauf
npm run build    # Typprüfung und Produktions-Build
```

Vor jedem Commit müssen `npm run lint`, `npm test` und `npm run build` fehlerfrei sein. `npm test` allein prüft keine Typen.

## Aufbau

| Datei | Inhalt |
|---|---|
| `src/params.ts` | Alle Maße: Sockelvarianten (`baseDims`), Voxelanzahl, Zapfen, Passungen |
| `src/geometry.ts` | Sockel, Testteile und fertige Teile mit manifold-3d |
| `src/stl.ts` | Binärer STL-Export |
| `src/voxels.ts` | Voxelmodell, Undo, Verschieben, Rasterwechsel (`refit`), Strahlberechnung |
| `src/parts.ts` | Teile erkennen, Fehlerprüfung, Voxelnetze, Ablegen auf dem Druckbett |
| `src/assembly.ts` | Montagereihenfolge, Steckrichtung, Zapfen, Drucklage |
| `src/fixes.ts` | Lösungsvorschläge für verhakte Teile |
| `src/export.ts` | ZIP mit einer STL pro Teil und `montage.txt` |
| `src/project.ts` | Projektformat: Schreiben, Lesen, Prüfen, ältere Versionen umrechnen |
| `src/autosave.ts` | Automatische Sicherung im Browser |
| `src/editor.ts` | Three.js-Ansicht und Mausbedienung |
| `src/main.ts` | Seitenleiste, Sockel- und Rasterwahl, Palette, Tastenkürzel, Laden/Speichern |
| `test/` | Tests für Geometrie, Voxellogik, Teile, Montage und Projektformat |

## Regeln

- **Einheiten:** Millimeter, Z nach oben, z = 0 ist die Mitte der Sockeloberseite. Nur `buildBase` und exportierte Teile stehen mit der Unterseite auf z = 0. Nie skalieren, exportiert wird immer 100 %.
- **Sockel:** Für Benutzer unveränderlich bis auf Farbe, Form, Höhe und Passung. Maße nur in `src/params.ts` ändern; was von Form oder Höhe abhängt, über `baseDims` beziehen.
- **Raster:** 5 bis 11 Voxel pro Reihe über die Breite der Sockeloberseite. Voxelgröße und Höhe kommen immer aus `baseDims`, Positionen in mm aus `edgeAt`; dessen Rundung hält gemeinsame Flächen verschiedener Körper exakt gleich. `inGrid` prüft nur den Index, `inside` das aktuelle Raster. Neue Anzahlen in `COUNTS` und als Knopf in `index.html` ergänzen.
- **Trennung:** Voxel-, Teile- und Stecklogik bleibt frei von Three.js und DOM und bekommt Tests.
- **Montage:** Änderungen an Zapfen, Spiel oder Reihenfolge müssen die Zufallsfiguren in `test/assembly.test.ts` bestehen. Sie schieben die Teile für jede Voxelanzahl und beide Sockelformen überschneidungsfrei ineinander.
- **WASM-Speicher:** Objekte aus manifold-3d werden nicht automatisch freigegeben. In `geometry.ts` jedes neue Objekt mit `t(...)` erfassen, auch Zwischenergebnisse.
- **Netze:** Jedes exportierte Teil ist genau ein geschlossener Körper. Neue Geometrie mit `inspect` aus `test/inspect.ts` prüfen. Kanten, an denen sich Voxel nur diagonal berühren, trennt `voxelBody` mit einer Fuge; sie sind kein Fehler für den Benutzer.
- **Undo:** Änderungen an Voxeln laufen über `begin`, `apply`, `commit` oder `shift` des Modells. `load` leert den Verlauf.
- **Projektformat:** Neue Felder in `parseProject` prüfen. Inkompatible Änderungen erhöhen `VERSION`; alte Dateien müssen ladbar bleiben.
- **Änderungen melden:** In `main.ts` nach jeder Änderung an Voxeln `voxelsChanged()` aufrufen, bei allem anderen am Projekt `changed()`. Sonst fehlt die Änderung in der Sicherung. Sockelform, -höhe und Voxelanzahl nur über `changeBase()` ändern.
- **Sprache:** Oberfläche, Kommentare und Dokumentation auf Deutsch, Bezeichner im Code auf Englisch.

Änderungen an der Bedienung zusätzlich im Browser ausprobieren, die Tests decken sie nicht ab. Dafür nach dem Build `npx vite preview --port 5199` nutzen: Die automatische Sicherung gilt pro Adresse, auf dem Entwicklungsserver würden Testfiguren die Figur von Pat überschreiben.

## CI und Deployment

`.github/workflows/ci.yml` prüft jeden Pull Request und jeden Push auf `main` mit Lint, Tests und Build. Ist auf `main` alles grün, wird der Build auf <https://phausser.github.io/voxel-keycap/> veröffentlicht. Actions sind auf Commit-Hashes festgelegt; Dependabot aktualisiert sie und die npm-Pakete wöchentlich.

## Commits

[Conventional Commits](https://www.conventionalcommits.org/), Beschreibung auf Deutsch, Einzelheiten in SPEC.md, Abschnitt 9:

```
feat(editor): Spiegeln links/rechts ergänzen
fix(export): Teile auf z = 0 ablegen
docs: Plan aktualisieren
```
