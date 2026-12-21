# Fortschritt – Willy Pally

| Phase | Status | Datum | Notizen |
|---|---|---|---|
| 0 – Integration erkunden | offen | | braucht Jonas am Board |
| 1 – Repo-Gerüst und Engine X01 | fertig | 04.12.2026 | 172 Tests, Branch-Coverage 98,8 %, Details in `docs/engine.md` |
| 2 – Server-Kern | teilweise | 04.12.2026 | Schlank: Fastify, WebSocket, Simulator, GameService, Spieler im Speicher. Offen: SQLite/Backups, darts-caller-Adapter, Einstellungen, Statistik-Projektion (`docs/server.md`) |
| 3 – Web-Grundgerüst und Spielbildschirm | fertig (Simulator) | 04.12.2026 | Start- und Spielbildschirm, Scheibe, Checkout-Leiste, Korrekturen, Simulator-Panel, 3 E2E-Szenarien grün, Details in `docs/web.md`. Noch nicht am echten Board geprüft |
| 4 – Korrekturen und Robustheit | offen | | |
| 5 – Ton und Sprecher | teilweise | 04.12.2026 | Effekte und Sprecher mit Browser-Stimme fertig (Ansagen, Vorlagen, Ducking, Einstellungen, `docs/web.md`). Offen: Piper/Thorsten mit Cache auf dem Server, Aussprachename pro Spieler bearbeiten, Einlaufsound |
| 6 – Statistiken und Historie | teilweise | 04.12.2026 | Spielerstatistik (Kennzahlen, Zeitraumfilter, Average-Verlauf, Trefferverteilung auf der Scheibe) unter `#/statistik`. Offen: Spielervergleich, Historie mit Replay, Erkennungsqualität |
| 7 – Feinschliff und Start | offen | | |

## Offene Punkte / Entscheidungen
- Entwicklung ohne Hardware: Simulator als Wurfquelle (Klick auf die Scheibe, Zufallswurf); darts-caller-Attrappe folgt mit den Fixtures aus Phase 0.
- Der Simulator zählt als „grün“; der echte Adapter braucht zusätzlich Board-Manager-Ping und Zeitüberschreitung (PLAN §3.1).
- Board-Reset setzt nur den Willy-Pally-Zustand zurück (Entscheidung Jonas, 04.12.2026); kein Board-Manager-Endpunkt nötig.
- Gespeichert werden nur Eingangs-Ereignisse; Leg-/Set-/Match-Ereignisse werden von `reduce` abgeleitet (siehe `docs/engine.md`).
- Checkout-Ranking: „Bull nur wenn nötig“ steht vor der Doppel-Präferenz (Abweichung von PLAN §3.5, begründet in `docs/engine.md`).
- TypeScript ist auf 6.x gepinnt, weil typescript-eslint TypeScript 7 noch nicht unterstützt. Später auf 7 wechseln, sobald unterstützt.
- Das Paket `@willy-pally/engine` exportiert direkt `src/index.ts`; für den Server-Build in Phase 2 klären, ob gebündelt oder vorkompiliert wird.
- Der Setup-Vorschlag (`suggestSetup`) erscheint in der Checkout-Leiste, wenn kein Finish mehr möglich ist.
- Undo nimmt das letzte wirksame Ereignis zurück, auch ein wirkungsloses `BoardCleared`; ein Redo gibt es nicht. Prüfen, ob das in Phase 4 in der UI stört.
- Offene Fragen aus PLAN §10 nicht beantwortet, vorläufig so entschieden (leicht änderbar): Legs und Sätze sind schon im Startdialog, die Oberfläche ist für Monitor/TV im Querformat gebaut (Hochformat stapelt nur), eine Handy-Fernbedienung gibt es nicht.
- `pnpm test:e2e` nutzt das installierte Chrome (kein Browser-Download) und startet eigenen Server (Port 4412) und Vite (Port 5174); ein laufendes `pnpm dev` stört dabei nicht, ein zweiter Vite im selben Ordner auf Port 5173 schon (Vite-Sperre).
- Spiel-Lineup und letzte Einstellungen merkt sich die Oberfläche nur im Browser (`localStorage`).
- SQLite ist da (siehe `docs/server.md`, „Speicherung“): Migrationen mit Prüfsummen, Sicherungen, Schreibschutz bei neuerer Datenbank, Spiel läuft nach Neustart weiter. Phase 2 ist damit fertig bis auf `DartsCallerSource` (wartet auf Phase 0): Einstellungen, Vorlagen, Export/Import, Sicherungen (Oberfläche unter Einstellungen → Daten), Dart-Projektion mit Rebuild und `source_log` sind da (Migration 0002).
- `pnpm test:e2e` nutzt einen eigenen temporären Datenordner und berührt die echte Datenbank nicht.

- Optik aufgewertet: Arena-Look (tiefes Blau, Dartscheiben-Ringe im Hintergrund, Glühen in der Spielerfarbe beim aktiven Spieler, Dart-Felder mit Einschlag-Animation, Zahl „tickt“ bei Änderung). Siegerbildschirm (`components/Victory.tsx`): Scheinwerferstrahlen, Pokal, Konfetti auf Canvas (`Confetti.tsx`, ohne Abhängigkeit, aus bei „weniger Bewegung“), Bilanz des Siegers mit Hochzählen, Platzierungen mit Medaillen. Beim Leg-Gewinn gibt es einen kurzen Konfetti-Schub.
- Entscheidung: darts-caller entfällt. Die Wurfquelle `AutodartsCloudSource` (Login, Reconnect, Parser) ist gebaut und getestet, aber noch nicht am echten Board geprüft (Phase 0 bleibt: Mitschnitt in `source_log`, dann Parser abgleichen). Alle Hinweise auf darts-caller in `docs/PLAN.md` sind damit überholt.
- Portables Windows-Paket (`pnpm package`) gebaut und aus einem sauberen Ordner getestet; Standardquelle ist jetzt Autodarts mit eigener `willy.db`.
- Neues Erscheinungsbild (21.12.2026): Farbwelt von der Scheibe, Spieler direkt auf der Startseite bearbeiten (Stift am Spieler, `PlayerEditor`), Einstellungen als faltbare Gruppen (`Group`), Spielart-Seite mit Punktetafeln, Segmenten und fester Startleiste.
- Selbst-Update (21.12.2026, Version 0.2.0): `apps/server/src/updater.ts` fragt beim Start (und alle 6 Stunden) `releases/latest` von `jns25/dart_software` ab. Gibt es kein Release (404), ist das kein Fehler. Die Startseite zeigt ein Banner, in den Einstellungen → Updates gibt es "Jetzt aktualisieren": Download, SHA-256 gegen `<zip>.sha256` aus dem Release, Entpacken nach `update/staging`, dann beendet sich der Server mit Code 75 und `Willy Pally starten.bat` tauscht `app` und `node` aus (alter Stand bleibt als `app.old`). Kommt die neue Version nicht hoch (kein `update/healthy`), stellt die .bat den alten Stand wieder her. Nicht während eines Spiels; nur mit `WP_HOME` (Paket), nicht in der Entwicklung; `WP_UPDATE=0` schaltet den Dienst ganz ab (E2E). Die .bat selbst wird nicht ausgetauscht. Die 0.1.0 auf dem Laptop hat das alles noch nicht: einmal von Hand durch 0.2.0 ersetzen.
- Veröffentlichen: `pnpm release` (Probelauf: `--dry-run`) prüft sauberen Stand, `main` gleich `origin/main`, neue höhere Version, führt verify und E2E aus, baut das Paket und legt per `gh release create` ZIP und Prüfsumme an. Getestet: Banner und Update-Ablauf mit gespielter GitHub-Antwort (E2E), der Dateitausch samt Rückfall mit der echten .bat in einem Testordner. Noch nie gegen ein echtes Release gelaufen.
- Oberfläche nach Rückmeldung von Jonas (21.12.2026): der entschlackte Stand war zu langweilig. Zurück sind der Schein in der Spielerfarbe, das markante Logo und die lebendige Bewegung. Neu nach dem Vorbild von Autodarts: tiefes Marineblau als Grundton, Verlauf Türkis zu Blau im Logo. Behalten aus dem Skill-Durchgang: die nummerierte Treffer-Marke in den Dart-Feldern und "Checkout" ohne Ausrufezeichen.
- Sieben Effekte (21.12.2026): Punktzahl zählt herunter (RollingNumber), Name gleitet beim Spielerwechsel, Farbwolke in der Spielerfarbe gleitet mit, Checkout-Felder leuchten grün auf der Scheibe, Einschlag-Ring beim Treffer, Moment-Schriftzug bei 180 und Highfinish ab 100, Bust lässt die Punktzahl wackeln, Form-Kurve in der Spielerzeile (ab 3 Aufnahmen, nicht im Kompaktmodus), langsam drehende Scheibe hinter der Startseite. Tests: lib.test.ts (momentOf, recentTurnScores) und e2e/effects.spec.ts.
