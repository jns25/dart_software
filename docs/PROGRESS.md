# Fortschritt – Willy Pally

| Phase | Status | Datum | Notizen |
|---|---|---|---|
| 0 – Integration erkunden | offen | | braucht Jonas am Board |
| 1 – Repo-Gerüst und Engine X01 | fertig | 04.12.2026 | 172 Tests, Branch-Coverage 98,8 %, Details in `docs/engine.md` |
| 2 – Server-Kern | teilweise | 04.12.2026 | Schlank: Fastify, WebSocket, Simulator, GameService, Spieler im Speicher. Offen: SQLite/Backups, darts-caller-Adapter, Einstellungen, Statistik-Projektion (`docs/server.md`) |
| 3 – Web-Grundgerüst und Spielbildschirm | offen | | |
| 4 – Korrekturen und Robustheit | offen | | |
| 5 – Ton und Sprecher | offen | | |
| 6 – Statistiken und Historie | offen | | |
| 7 – Feinschliff und Start | offen | | |

## Offene Punkte / Entscheidungen
- Entwicklung ohne Hardware: Simulator als Wurfquelle (Klick auf die Scheibe, Zufallswurf); darts-caller-Attrappe folgt mit den Fixtures aus Phase 0.
- Der Simulator zählt als „grün“; der echte Adapter braucht zusätzlich Board-Manager-Ping und Zeitüberschreitung (PLAN §3.1).
- Board-Reset setzt nur den Willy-Pally-Zustand zurück (Entscheidung Jonas, 04.12.2026); kein Board-Manager-Endpunkt nötig.
- Gespeichert werden nur Eingangs-Ereignisse; Leg-/Set-/Match-Ereignisse werden von `reduce` abgeleitet (siehe `docs/engine.md`).
- Checkout-Ranking: „Bull nur wenn nötig“ steht vor der Doppel-Präferenz (Abweichung von PLAN §3.5, begründet in `docs/engine.md`).
- TypeScript ist auf 6.x gepinnt, weil typescript-eslint TypeScript 7 noch nicht unterstützt. Später auf 7 wechseln, sobald unterstützt.
- Das Paket `@willy-pally/engine` exportiert direkt `src/index.ts`; für den Server-Build in Phase 2 klären, ob gebündelt oder vorkompiliert wird.
- `suggestSetup`/`checkoutDisplay` (Setup-Vorschlag, Prio S) sind schon in der Engine, Anzeige folgt in Phase 3.
- Undo nimmt das letzte wirksame Ereignis zurück, auch ein wirkungsloses `BoardCleared`; ein Redo gibt es nicht. Prüfen, ob das in Phase 4 in der UI stört.
- Offene Fragen aus PLAN §10 (Legs/Sets in v1, Monitor/Tablet, Handy-Fernbedienung) bis Phase 3 klären.
