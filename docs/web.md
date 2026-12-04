# Oberfläche (`apps/web`)

React 19, Vite, Zustand, CSS Modules mit Design-Tokens (`src/styles/tokens.css`). Keine UI-Bibliothek,
Schriften (Barlow Condensed, Inter) liegen lokal im Bundle.

## Starten

```powershell
pnpm dev          # Server (Port 4410) und Vite (http://localhost:5173) zusammen
pnpm build        # baut apps/web/dist
pnpm start        # Server liefert die gebaute Oberfläche unter http://localhost:4410 aus
pnpm test:e2e     # Playwright mit Simulator (nutzt das installierte Chrome)
```

## Bildschirme

- **Start** (`#/`): Spieler anlegen, aufstellen (Reihenfolge, mischen), Spielart (Startpunktzahl, In/Out,
  Legs, Sätze, Startreihenfolge, Plätze ausspielen, Rundenlimit). „Spiel starten“ ist gesperrt, solange
  die Ampel nicht grün ist; der Grund steht daneben.
- **Spiel** (`#/spiel`): links die Spielerliste in Wurfreihenfolge (ab 9 Spielern kompakte Zeilen,
  kein Limit, der aktive Spieler scrollt ins Bild), in der Mitte der aktive Spieler mit großer Restzahl
  und drei Dart-Feldern, rechts die Scheibe. Oben die Checkout-Leiste (geworfen / Vorschlag gestrichelt /
  frei, sonst Setup-Vorschlag) und die Verbindungsampel mit Detailfenster.
- Reload öffnet ein laufendes Spiel wieder.

## Bedienung

| Aktion | Wie |
|---|---|
| Dart korrigieren / entfernen | auf das Dart-Feld klicken (Taste 1, 2, 3) |
| Dart nachtragen | auf das nächste freie Feld klicken |
| Rückgängig | Button oder Taste Z |
| Nächster Spieler | Button oder Taste N |
| Wurf auf die Scheibe | Klick auf die Scheibe (Simulator: Wurf an der Stelle; sonst oder ohne Verbindung: manueller Eintrag) |

Bei einem Leg-Ende wartet ein Dialog auf „Nächstes Leg“ (oder auf „Board geleert“), am Spielende zeigt ein
Dialog die Platzierung mit „Nochmal mit gleichen Einstellungen“.

## Simulator-Panel

Nur sichtbar, wenn der Server mit `WP_SOURCE=simulator` läuft: Dart tippen (`T20`, `D16`, `25`, `Bull`,
`Miss`), Zufallswurf, drei Darts mit Ziehen, „Board geleert“, Darts nach 2,5 s automatisch ziehen (standardmäßig an, wie bei Autodarts), automatisches Spielen, Verbindungsabbruch
vortäuschen, Streuung. Ersetzt die Kameras bei der Entwicklung.

## Ton

Der Browser spielt die Effekte (`src/audio/`). Er darf erst nach dem ersten Klick oder Tastendruck Ton
machen; davor bleibt es still.

| Ereignis | Wann |
|---|---|
| Single, Double, Triple, 25, Bull, Daneben | bei jedem neuen Dart (Rückgängig und Korrekturen bleiben still) |
| 100+, 140+, 180 | am Ende der Aufnahme |
| Überworfen | bei Bust |
| Checkout | beim Ausmachen |
| Leg gewonnen / Spiel gewonnen | kurz nach dem Checkout (bei Spielende nur „Spiel gewonnen“) |
| Spielerwechsel | beim Ziehen der Darts bzw. „Nächster Spieler“ |

Beim ersten Stand eines Spiels (Laden, Reload, neues Spiel) ist es still, damit nichts Altes abgespielt wird.
Die Ableitung steht in `src/audio/cues.ts` und ist unit-getestet.

**Standard-Pack:** alle 14 Klänge werden mit der Web Audio API synthetisiert (`src/audio/synth.ts`), es sind
keine Dateien nötig. Ein E2E-Test rendert jeden Klang offline und prüft Pegel (nicht zu leise, nicht übersteuert)
und Länge.

**Eigene Sound-Packs:** Ordner `<Datenordner>/sounds/<Name>/` mit einer `manifest.json`. Der Datenordner ist
`%APPDATA%\WillyPally` (Windows) bzw. `~/.local/share/willy-pally`, überschreibbar mit `WP_DATA_DIR`.

```json
{
  "name": "Mein Pack",
  "events": {
    "oneEighty": ["180a.mp3", "180b.mp3"],
    "hitTriple": ["triple.wav"]
  }
}
```

Mehrere Dateien pro Ereignis: es wird zufällig eine gewählt. Ereignisse, die das Pack nicht nennt, spielen mit
dem Standard-Klang. Die Namen: `hitSingle`, `hitDouble`, `hitTriple`, `hitOuterBull`, `hitBull`, `miss`, `bust`,
`ton`, `ton40`, `oneEighty`, `oneEightyCheer` (Jubel bei drei Triple 20, dazu Konfetti), `checkout`, `legWon`, `matchWon`, `nextPlayer`. Ausgewählt wird das Pack unter
Einstellungen → Ton; dort lassen sich auch alle Klänge anhören.

## Sprecher

Der Sprecher (`src/audio/announce.ts`, `speech.ts`) nutzt die Sprachausgabe des Browsers (Web Speech API) mit
einer installierten deutschen Stimme. Das läuft ohne Internet, solange die Stimme lokal ist: Windows bringt
„Katja“ und „Hedda“ mit, die „Google“-Stimmen von Chrome brauchen dagegen Internet und stehen deshalb in der
Auswahl mit Hinweis und werden bei „Automatisch“ nur als letzte Wahl genommen.

| Ansage | Beispiel | Standard |
|---|---|---|
| Summe der Aufnahme, sobald der dritte Dart gefallen ist | „Hundertachtzig!“, „Sechsundzwanzig.“ (nur die Summe, nie der Rest) | an |
| Name und Rest, wenn ein Spieler dran kommt (auch beim Spielstart und im nächsten Leg) | „Jonas, du brauchst zweiunddreißig.“ | an |
| Überworfen | „Überworfen!“ | an |
| Leg, Satz, Spiel gewonnen | „Spiel, Jonas!“ / „Leg und Match, Jonas!“ | an |
| Jeder einzelne Dart | „Triple zwanzig“ | aus |

Wortlaut, Stimme, Lautstärke und Tempo stehen unter Einstellungen → Sprecher; Platzhalter sind `{name}` und
`{rest}`, Zahlen werden im Code in Wörter umgewandelt (`zahlZuWort` aus der Engine). Der Name wird so gesprochen,
wie er beim Spieler als Aussprachename steht (`callName`). Während der Sprecher redet, werden die Effekte
leiser (Ducking); Sätze überlappen nie, bei mehr als sechs wartenden werden die ältesten verworfen. Ton stumm
schaltet auch den Sprecher. Beim Laden eines laufenden Spiels, bei Rückgängig und bei Korrekturen wird nichts angesagt; ein frisch angelegtes Spiel ruft den ersten Spieler auf.

**Noch nicht gebaut:** Piper mit der Stimme Thorsten und der Cache auf dem Server (PLAN §3.9, bessere
Qualität und feste Antwortzeit), eine Oberfläche für den Aussprachenamen pro Spieler, Einlaufsound pro Spieler,
Musik als eigene Lautstärke-Kategorie.

## Entscheidungen

- Querformat (Monitor/TV) ist die Hauptansicht; im Hochformat stapeln sich die Bereiche.
- Gelb (`--mark`) markiert den letzten Treffer und ist unter Einstellungen wählbar; Rot nur für
  Überworfen/Fehler, Grün nur für Checkout und Verbindung.
- Bewegung nur als Antwort auf eine Aktion (Treffer-Puls ≤ 300 ms), `prefers-reduced-motion` wird beachtet.
- Einstellungen (Markierfarbe, Farbschema, Textgröße, Ton, letzte Aufstellung und Spielart) stehen im `localStorage` des Browsers; die Seite dafür ist unter `#/einstellungen` (Link „Einstellungen“ in der Kopfzeile). Nicht dabei: Markierungsstil, Marker an/aus, Spiel- und Verbindungs-Einstellungen, Daten/Backup.
