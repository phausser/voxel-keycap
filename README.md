# Voxel Keycap

[![CI](https://github.com/phausser/voxel-keycap/actions/workflows/ci.yml/badge.svg)](https://github.com/phausser/voxel-keycap/actions/workflows/ci.yml)

Editor für 3D-druckbare Keycaps mit Voxelfiguren. Läuft im Browser, ohne Installation und ohne Server.

**[Editor öffnen](https://phausser.github.io/voxel-keycap/)**

> In Entwicklung: Figuren lassen sich bauen, speichern und als steckbare Teile exportieren. Die Passungen sind noch nicht durch Testdrucke bestätigt. Nächste Schritte stehen in [PLAN.md](PLAN.md).

## Kurzanleitung

1. Sockel, Voxel pro Reihe (5 bis 11) und Farbe wählen.
2. Auf den Sockel oder einen Voxel klicken, um einen Voxel anzusetzen. Ein kurzer Rechtsklick löscht ihn wieder.
3. Für Augen, Ohren und Beine „Links/rechts spiegeln“ einschalten.
4. Mit „Speichern“ das Projekt als Datei sichern. Der Browser merkt sich den letzten Stand zusätzlich, das ersetzt aber keine Datei.
5. Unter „Teile“ prüfen, ob Fehler gemeldet werden, und mit „Auseinanderziehen“ die Zapfen ansehen.
6. „Alle Teile als ZIP“ exportieren. Die Dateien sind in Montagereihenfolge nummeriert, `montage.txt` beschreibt den Zusammenbau.

| Aktion | Bedienung |
|---|---|
| Zeichnen / Einfärben / Pipette | `B` / `C` / `I` |
| Löschen | Beim Zeichnen kurzer Rechtsklick, auf dem Mac auch `Ctrl`+Klick |
| Rückgängig / Wiederholen | `Cmd/Ctrl+Z` / `Shift+Cmd/Ctrl+Z` |
| Speichern / Laden | `Cmd/Ctrl+S` / `Cmd/Ctrl+O` |
| Ansicht drehen | Mit der rechten Maustaste oder im leeren Bereich ziehen |
| Zoomen | Mausrad |

## Drucken

Der Sockel ist 1u groß (18 × 18 mm) und für Schalter mit MX-Kreuz gedacht. Unter „Sockel“ stehen konisch oder gerade sowie normal (9,5 mm) oder flach (6,5 mm) zur Wahl. Die Passung ist noch nicht durch Testdrucke bestätigt. Deshalb zuerst unter „Passung und Testdrucke“:

1. **Kreuz-Test** drucken und vorsichtig an einem losen Schalter probieren, beginnend bei 5 Kerben (lockerste Passung).
2. Den passenden Wert bei „Spiel am Kreuz“ einstellen und den **Sockel** exportieren.
3. Mit dem **Zapfen-Test** prüfen, ob Teile im Sockel halten.

Immer in 100 % und in der exportierten Lage drucken. Die Maße sind für FDM mit 0,4-mm-Düse ausgelegt.

## Entwicklung

Benötigt Node.js 26.

```sh
npm install
npm run dev
```

Weitere Befehle und Projektregeln stehen in [AGENTS.md](AGENTS.md), die Spezifikation in [SPEC.md](SPEC.md).

## Lizenz

[MIT](LICENSE)
