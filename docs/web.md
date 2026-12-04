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

## Entscheidungen

- Querformat (Monitor/TV) ist die Hauptansicht; im Hochformat stapeln sich die Bereiche.
- Gelb (`--mark`) markiert den letzten Treffer und ist als Einstellung angelegt (eine Einstellungsseite folgt); Rot nur für
  Überworfen/Fehler, Grün nur für Checkout und Verbindung.
- Bewegung nur als Antwort auf eine Aktion (Treffer-Puls ≤ 300 ms), `prefers-reduced-motion` wird beachtet.
- Einstellungen (Markierfarbe, Theme, Textgröße, letzte Aufstellung) stehen im `localStorage`; die Oberfläche dafür fehlt noch, nur die letzte Aufstellung und Spielart werden schon gemerkt.
