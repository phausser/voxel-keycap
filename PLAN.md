# Voxel Keycap: Plan

Was gebaut wird, steht in [SPEC.md](SPEC.md). Jeder Schritt endet mit etwas Benutzbarem und grünen Prüfungen (`npm run lint`, `npm test`, `npm run build`).

## Schritt 1: Sockel und Testdrucke

- [x] Projektgerüst mit 3D-Ansicht
- [x] Sockel mit Kreuz und Stecklöchern
- [x] STL-Ausgabe, Tests auf Maße und geschlossene Körper
- [x] Testteile für Kreuz und Zapfen
- [x] CI, Veröffentlichung auf GitHub Pages, Dependabot
- [x] Export-Knöpfe im Browser prüfen
- [ ] **Pat:** Testteile drucken, an Schalter und Sockel probieren
- [ ] Ermittelte Werte als Standard in `src/params.ts` eintragen

**Fertig, wenn:** der gedruckte Sockel fest auf dem Schalter sitzt und die Zapfenplatte ohne Kleber hält.

## Schritt 2: Voxel-Editor

- [x] Voxelmodell: setzen, löschen, färben, 4-mm-Blöcke, Grenzen (`src/voxels.ts`)
- [x] Undo/Redo auf Basis ganzer Züge
- [x] Voxel darstellen, Fläche unter dem Zeiger finden, Vorschau
- [x] Werkzeuge, Voxelgröße, Palette, Tastenkürzel
- [x] Spiegeln und Schichtansicht
- [x] Warnung bei Überschreiten des Tastenabstands
- [ ] **Pat:** Bedienung ausprobieren, eine Figur bauen

**Tests:** Blockausrichtung, Grenzen, Sockelschutz, Undo/Redo.
**Fertig, wenn:** sich der Hund vollständig bauen lässt.

## Schritt 3: Laden und Speichern

- [x] Projektformat mit Prüfung beim Laden (`src/project.ts`)
- [x] Speichern, Laden, Neu, Nachfrage bei ungespeicherten Änderungen
- [x] Automatische Sicherung im Browser

**Tests:** Speichern und Laden ergibt dasselbe Projekt; defekte und neuere Dateien werden abgelehnt.
**Fertig, wenn:** ein Projekt Neustart und Dateiaustausch übersteht.

## Schritt 4: Teile und STL-Export

- [x] Teile erkennen (`src/parts.ts`)
- [x] Fehler: Kanten-/Eckberührung, schwebende Teile
- [x] Teileliste mit Hervorhebung
- [x] Voxelteile in saubere Netze umwandeln
- [x] ZIP-Export mit einer STL pro Teil
- [ ] **Pat:** ZIP im Slicer öffnen und auf Reparaturhinweise achten

**Tests:** gleiche Farbe getrennt/verbunden, Diagonalen, schwebende Teile, Maße und geschlossene Netze.
**Fertig, wenn:** der Slicer alle Teile ohne Reparaturhinweis öffnet.

## Schritt 5: Zusammenstecken

- [x] Steckrichtung und Montagereihenfolge (`src/assembly.ts`)
- [x] Spiel an Kontaktflächen
- [x] Zapfen zum Sockel, danach Zapfen zwischen Teilen
- [x] Meldungen „verhakt“ und „muss geklebt werden“
- [x] Explosionsansicht, `montage.txt`, Druckausrichtung
- [ ] **Pat:** kleine Testfigur mit zwei Farben drucken

**Tests:** einfache Stapel, eingeschlossene Teile, Taschen, Mindestwandstärken. Zusammengesetzte Teile dürfen sich nicht überschneiden.
**Fertig, wenn:** die gedruckte Testfigur zusammenpasst.

## Schritt 6: Flache und gerade Sockel

- [x] **Pat:** flache Caps haben ein MX-Kreuz und sind 6,5 mm hoch
- [x] Nullpunkt auf die Sockeloberseite legen, damit Figur und Montage nicht von der Höhe abhängen
- [x] Maße aus Form und Höhe ableiten (`baseDims` in `src/params.ts`)
- [x] Vier Sockel bauen, Wandstärken prüfen
- [x] Auflage, Zapfenlänge und Spiel an den Sockel anpassen
- [x] Projektformat Version 2, Version 1 bleibt ladbar
- [x] Auswahl in der Seitenleiste, Variante in `montage.txt`
- [x] 5 bis 11 Voxel pro Reihe statt 2- und 4-mm-Pinsel, Projektformat Version 3
- [x] Figur verschieben mit Umlauf an den Rändern
- [x] Löschen mit Rechtsklick, ein Klick ändert einen Voxel
- [ ] **Pat:** flachen und geraden Sockel drucken und auf dem Schalter probieren

**Tests:** vier Varianten geschlossen und mit Mindestwandstärken; dieselbe Figur passt auf jede Variante; auf der geraden Oberseite liegen auch die äußeren Voxel auf, nach dem Wechsel auf konisch meldet der Editor sie gegebenenfalls als schwebend; Version 1 bleibt ladbar.
**Fertig, wenn:** sich eine Figur ohne Neuzeichnen auf jeden der vier Sockel setzen und exportieren lässt und die Testdrucke passen.

## Schritt 7: Abnahme

- [ ] Hund als Beispielprojekt beilegen
- [ ] **Pat:** Hund drucken und zusammenbauen
- [ ] Passungen und Zapfenregeln nachziehen
- [x] Kurze README mit Start und Druckhinweisen, MIT-Lizenz
- [ ] README an die fertige Version anpassen

**Fertig, wenn:** die Abnahme aus SPEC.md, Abschnitt 10, erfüllt ist.

## Abhängigkeiten

Die Schritte 2 bis 4 können vor dem Testdruck beginnen. Schritt 5 braucht die gemessenen Passungswerte, bevor er abgeschlossen werden kann. Schritt 6 hängt nur beim Druck davon ab.

## Risiken

| Risiko | Umgang |
|---|---|
| Kreuz passt nicht oder der Schaft reißt | Teststreifen zuerst, Wert einstellbar |
| Zapfen Ø 1,8 mm brechen beim FDM-Druck | Früh mit kleiner Figur testen; Alternative: eckige Zapfen oder Kleben |
| Zapfen von 1,3 mm halten im flachen Sockel nicht | Beim Testdruck prüfen, sonst kleben |
| Kleine Teile bieten keinen Platz für Zapfen | Taschen nutzen, sonst Klebehinweis |
| Überhänge der Figur brauchen Stützen | Druckausrichtung pro Teil, Hinweis in der README |
| Hohe Figuren machen die Taste kopflastig | Beim Abnahmedruck prüfen, Arbeitsraum notfalls begrenzen |

## Später möglich

- 3MF mit Farben, Mehrfarbdruck, zweifarbiger Sockel, weitere Cap-Größen
- **Google Drive:** Projekte zusätzlich in Drive speichern und von dort öffnen. Ohne eigenen Server, mit der Berechtigung `drive.file` (nur Dateien, die der Editor angelegt hat oder die ausdrücklich freigegeben werden). Lokale Dateien bleiben der Standard. Voraussetzungen: OAuth-Client in der Google Cloud Console (Pat), Datenschutzerklärung klären, Spec anpassen (bisher keine Cloud).
