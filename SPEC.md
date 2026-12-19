# Voxel Keycap: Spezifikation

Stand: 19.12.2026. Beschreibt, **was** gebaut wird. Reihenfolge und Status stehen in [PLAN.md](PLAN.md).

Kennzeichnung: **[V]** = Vorgabe, **[A]** = Annahme, noch nicht bestätigt oder erst durch Testdruck zu klären.

## 1. Ziel

Ein Editor für Tastatur-Keycaps mit Voxelfiguren. Auf einem festen Sockel baut man eine Figur aus farbigen Voxeln. Der Editor zerlegt sie in einfarbige Teile, die getrennt gedruckt und zusammengesteckt werden.

### Nicht in Version 1
- Mehrfarbdruck in einem Stück, 3MF-Export
- Andere Cap-Größen als 1u, andere Aufnahmen als MX
- Mehrfarbiger Sockel (Zackenmuster)
- Import fremder Modelle, Benutzerkonten, Cloud, Bedienung per Touch

## 2. Grundregeln

1. **[V]** Alles ist in echten Millimetern, Export immer 100 %. Es gibt keine Skalierfunktion.
2. **[V]** Der Sockel ist fest: nicht löschbar, nicht mit Voxeln veränderbar. Wählbar sind Farbe, Form (konisch oder gerade) und Höhe (normal oder flach), siehe Abschnitt 3. Die Passung am Kreuz ist eine Druckereinstellung.
3. **[V]** Voxelgrößen sind Zweierpotenzen, mindestens 2 mm.
4. **[V]** Zusammenhängende Voxel einer Farbe sind genau ein Teil und eine Datei.
5. **[V]** Die Teile müssen sich zusammenstecken lassen. Der Editor prüft das.
6. **[V]** Zieldrucker: FDM mit 0,4-mm-Düse.
7. **[V]** Sehr kleine Teile ohne Platz für einen Zapfen dürfen geklebt werden.

## 3. Sockel

Koordinaten: Ursprung in der Mitte der Unterseite, Z nach oben. Werte liegen in `src/params.ts`.

### Standardsockel: konisch, normale Höhe

| Maß | Wert |
|---|---|
| Unterseite / Oberseite | 18 × 18 mm / 12 × 12 mm |
| Höhe | 9,5 mm, gerade Oberseite |
| Wandstärke / Hohlraumhöhe | 1,5 mm / 5,5 mm |
| Schaft | Ø 5,6 mm, Kreuztiefe 4,2 mm |
| Kreuz, Nennmaß **[A]** | 4,0 mm lang, Arme 1,27 und 1,17 mm dick |
| Stecklöcher | 2 × Ø 3 mm, 3 mm tief, bei x = ±3 mm |
| Spiel pro Seite **[A]** | Kreuz 0,08 mm, Zapfen 0,15 mm |

Die Kreuzmaße sind noch nicht an einem echten Schalter geprüft.

### Form und Höhe **[V]**, noch nicht umgesetzt

Form und Höhe sind unabhängig wählbar, es gibt also vier Sockel. Grundfläche (1u, 18 × 18 mm) und MX-Kreuz bleiben gleich, andere Aufnahmen wie Kailh Choc sind nicht vorgesehen.

| Einstellung | Werte |
|---|---|
| Form | **konisch** (Oberseite 12 × 12 mm) oder **gerade** (senkrechte Seiten, Oberseite 18 × 18 mm) |
| Höhe | **normal** 9,5 mm oder **flach** 6,5 mm |

Folgen, die beim Umsetzen zu lösen sind:

- **Gerade, Voxelraster:** 18 mm sind neun Basisvoxel, das Raster ist aber mittig mit gerader Anzahl ausgerichtet. Voll auf der Oberseite liegen 8 × 8 Voxel (16 × 16 mm), ringsum bleibt 1 mm Rand **[A]**. Der Arbeitsraum bleibt gleich groß. 4-mm-Blöcke liegen dort nicht bündig zum Rand.
- **Flach, Stecklöcher:** Über dem 4,2 mm tiefen Kreuz bleibt zu wenig Material für 3 mm tiefe Löcher. Lochtiefe, Zapfenlänge und Lage der Löcher müssen deshalb zur Höhe passen. Um jedes Loch, auch zum Kreuz und zum Hohlraum hin, bleiben mindestens 0,8 mm.
- **Wechsel bei vorhandener Figur:** Die Voxel bleiben erhalten und sitzen auf der neuen Oberseite. Teile, Zapfen und Fehler werden neu berechnet.
- **Test:** Jede der vier Varianten ist ein geschlossener Körper mit den Mindestwandstärken.

## 4. Voxelraum

- Basisraster: 2 mm. **4 mm** setzt einen Block aus 2 × 2 × 2 Basisvoxeln. Die Größe ist eine Pinselgröße, Umschalten verändert vorhandene Voxel nie.
- Arbeitsraum **[V]**: 10 × 10 × 16 Basisvoxel = 20 × 20 × 32 mm, mittig auf der Sockeloberseite (beim Standardsockel z = 9,5 mm).
- 4-mm-Blöcke rasten so ein, dass sie bündig zur 12-mm-Oberseite liegen.
- Voxel beginnen oberhalb des Sockels. Überhang über die Oberseite ist erlaubt.
- Der Tastenabstand beträgt 19,05 mm. Voxel in der äußersten Reihe ragen darüber hinaus und lösen eine **Warnung** aus.
- Ein Voxel hat genau eine Farbe aus der Palette.

## 5. Editor

| Funktion | Verhalten |
|---|---|
| Zeichnen | Klick auf eine Fläche von Sockel oder Voxel setzt dort einen Block an. Belegte Zellen bleiben unverändert. |
| Löschen | Entfernt den Block unter dem Zeiger in Pinselgröße. Der Sockel bleibt. |
| Einfärben | Färbt den Block unter dem Zeiger in Pinselgröße um. |
| Pipette | Übernimmt die Farbe unter dem Zeiger. |
| Vorschau | Zeigt vor dem Klick, welche Zellen betroffen sind. |
| Ziehen | Wendet das Werkzeug entlang der Bewegung an; ein Zug ist ein Undo-Schritt. Zeichnen bleibt dabei in der Ebene des ersten Klicks, Löschen trägt pro Zug nur die anfangs sichtbare Lage ab. |
| Undo / Redo | Mindestens 100 Schritte. |
| Spiegeln | Optional links/rechts an der Mittelebene. |
| Schichten | Blendet alles oberhalb einer wählbaren Höhe aus. Ausgeblendete Voxel sind vor Änderungen geschützt. |
| Palette | Farben anlegen, benennen, ändern. Löschen nur, wenn unbenutzt. |
| Kamera | Rechte Maustaste oder Ziehen im leeren Bereich dreht, Mausrad zoomt, mittlere Taste verschiebt. |

Tastatur: `B` Zeichnen, `E` Löschen, `C` Einfärben, `I` Pipette, `1`/`2` Voxelgröße, `Cmd/Ctrl+Z` Undo, `Shift+Cmd/Ctrl+Z` Redo, `Cmd/Ctrl+S` Speichern, `Cmd/Ctrl+O` Laden.

## 6. Teile

- Zwei Voxel gehören zusammen, wenn sie dieselbe Farbe haben und sich eine **Fläche** teilen.
- Berührung nur an Kante oder Ecke verbindet nicht.
- Treffen sich Voxel **eines** Teils irgendwo nur an einer Kante oder Ecke, ist das Netz dort nicht sauber druckbar: **Fehler** mit Markierung.
- Jedes Teil muss über Kontaktflächen, direkt oder über andere Teile, mit dem Sockel verbunden sein. Sonst **Fehler** „schwebt“.
- Der Sockel bleibt immer ein eigenes Teil, auch wenn Voxel darüber dieselbe Farbe haben.
- Das betrifft auch Farbwechsel: Liegen zwei eingesetzte Teile diagonal zueinander, hängt das umgebende Teil dort nur an einer Kante.
- Die Teileliste zeigt Name, Farbe, Maße und Status. Auswahl hebt das Teil hervor.

## 7. Steckverbindungen

### Montage
- Der Editor sucht eine Reihenfolge, in der jedes Teil geradlinig von oben oder von einer der vier Seiten eingesetzt werden kann. Von unten ist der Sockel im Weg.
- Verfahren: rückwärts zerlegen. Ein Teil ist lösbar, wenn sein Weg nach außen frei ist. Wiederholen, bis nur der Sockel übrig ist.
- Bevorzugt werden Teile, die den Rest nicht vom Sockel trennen, dann Richtungen mit Zapfen, dann Taschen, dann von oben.
- Ein Teil, das beim Einsetzen noch keine Verbindung zum Sockel hat, wird in der Anleitung vermerkt.
- Die Montage wird erst berechnet, wenn Abschnitt 6 keine Fehler meldet.
- Bleiben Teile übrig, sind sie verhakt: **Fehler** mit Markierung.
- Grenze: Baugruppen, die nur gemeinsam bewegt werden können, erkennt Version 1 nicht und meldet sie als verhakt.

### Zapfen **[A]**
- Zapfen zeigen immer in Steckrichtung. Das zuletzt eingesetzte Teil trägt den Zapfen, das Gegenstück das Loch.
- **Figur auf Sockel:** Zapfen Ø 3 mm für die vorhandenen Löcher, 2,8 mm lang. Ein Zapfen entsteht nur, wenn das Voxelteil seinen Querschnitt vollständig bedeckt.
- **Teil an Teil:** ab 4 × 4 mm Auflage ein runder Zapfen, 1,8 mm lang, in einem Loch Ø 2,1 mm, 2 mm tief. Der Zapfen ist um das Spiel dünner, mit Standardwert Ø 1,8 mm. Das Gegenstück muss dort 4 mm dick sein. Ist Platz, bekommt ein Teil zwei Zapfen gegen Verdrehen, möglichst weit auseinander. Sockelzapfen zählen mit.
- Um jedes Loch und an seinem Boden bleiben mit Standardspiel mindestens 0,8 mm Material. Passt das nicht, entsteht kein Zapfen. Löcher teilen sich nie einen Voxel.
- Kein Zapfen möglich, aber das Teil sitzt in einer Tasche, ist also quer zur Steckrichtung von allen vier Seiten gehalten: zulässig. Die Anleitung empfiehlt bei Bedarf Kleber.
- Weder Zapfen noch Tasche: **Warnung** „muss geklebt werden“.

### Spiel
- Abgezogen wird beim später eingesetzten Teil, und zwar überall dort, wo es auf seinem Weg seitlich an anderen Teilen oder der Sockeloberseite vorbeigleitet. Alle übrigen Außenflächen behalten ihr Maß.
- Seitliche Kontaktflächen und Zapfen erhalten Spiel. Auflageflächen quer zur Steckrichtung bleiben bündig.

### Anzeige
Ein Regler zieht die fertigen Teile mit Zapfen und Löchern entlang ihrer Steckrichtung auseinander (Explosionsansicht). Solange er nicht auf „aus“ steht, lässt sich nichts zeichnen. Jede Änderung an der Figur oder am Zapfenspiel setzt ihn zurück.

## 8. Dateien

### Projekt
Datei `<name>.keycap.json`. Speichern per Download, Laden per Dateiauswahl. Zusätzlich automatische Sicherung im Browser.

```json
{
  "format": "voxel-keycap",
  "version": 1,
  "name": "Hund",
  "voxelSize": 2,
  "base": { "type": "1u-mx", "color": "black" },
  "fit": { "stem": 0.08, "peg": 0.15 },
  "palette": [
    { "id": "black", "name": "Schwarz", "hex": "#2b2b2d" },
    { "id": "white", "name": "Weiß", "hex": "#f2f2ef" }
  ],
  "voxels": [[4, 4, 0, "white"]]
}
```

- Voxel sind `[x, y, z, Farb-ID]`, Indizes ab 0, gezählt von der Ecke mit den kleinsten Koordinaten.
- `voxelSize` ist die Größe des Basisvoxels, nicht die Pinselgröße. Version 1 kennt nur 2.
- Ungültige oder neuere Dateien werden mit verständlicher Meldung abgelehnt. Das offene Projekt bleibt dabei erhalten.
- Vor dem Laden oder Neuanlegen wird bei ungespeicherten Änderungen gefragt.
- Die automatische Sicherung läuft nach jeder Änderung und wird beim Start wiederhergestellt. Sie ersetzt keine Datei. Es gibt eine pro Browser; bei mehreren offenen Tabs gilt die letzte Änderung.
- Laden leert den Undo-Verlauf.
- Geplant mit Form und Höhe des Sockels: zwei neue Felder in `base` und Version 2. Dateien der Version 1 laden dann als konisch und normal hoch.

### Export
- ZIP mit einer binären STL pro Teil, 1 Einheit = 1 mm. Namen: `00_sockel_schwarz.stl`, `01_weiss.stl`, fortlaufend in Montagereihenfolge.
- `montage.txt` nennt Reihenfolge, Farbe, Steckrichtung und zu klebende Teile.
- Jedes Teil liegt auf z = 0. Gewählt wird die Seite mit dem kleinsten Überhang, bei Gleichstand die mit der größten Auflage. Zapfen zeigen möglichst nicht nach unten **[A]**.
- Jede STL ist genau ein geschlossener Körper.
- **Fehler** blockieren den Export, **Warnungen** nicht.

## 9. Technik

- TypeScript, Vite, Three.js, manifold-3d (WASM), fflate (ZIP), Vitest, Oxlint. Kein Server, alle Daten bleiben lokal.
- Voxel-, Teile- und Stecklogik ist reines TypeScript ohne Three.js und damit einzeln testbar.
- CI mit GitHub Actions: Lint, Tests und Build. Nach Erfolg auf `main` automatische Veröffentlichung auf GitHub Pages.
- Zielbrowser: aktuelles Chrome, Safari und Firefox am Desktop.

### Commits

**[V]** Commit-Nachrichten folgen [Conventional Commits](https://www.conventionalcommits.org/): `<typ>(<bereich>): <beschreibung>`

- Typen: `feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `style`, `build`, `ci`, `chore`
- Der Bereich ist optional, z. B. `editor`, `voxels`, `base`, `export`
- Beschreibung auf Deutsch, kurz, ohne Punkt am Ende
- Inkompatible Änderungen, etwa am Projektformat: `!` nach Typ/Bereich und `BREAKING CHANGE:` im Fußteil
- Ein Commit enthält eine zusammengehörige Änderung

Beispiel: `feat(editor): Spiegeln links/rechts ergänzen`

## 10. Abnahme von Version 1

Der Hund aus der Vorlage lässt sich, vereinfacht auf 2-mm-Voxel, bauen, speichern, wieder laden und exportieren. Alle Teile lassen sich in 100 % drucken und in der angegebenen Reihenfolge zusammenstecken. Die Figur hält auf dem Sockel, der Sockel auf einem MX-Schalter.

## 11. Offene Punkte

1. Passungswerte für Kreuz und Zapfen aus dem Testdruck.
